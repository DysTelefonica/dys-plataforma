import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import type { NcGuardada } from "../shared/edicion-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import {
  baseNotaSchema,
  borradoSchema,
  type NcVinculadas,
  type NotaCambiada,
  notaSchema,
  type RechazoTexto,
} from "../shared/notas-borrado-proyecto.js";
import { textoEscrito } from "../shared/texto.js";
import { type ColumnasNc, DATOS_NO_VALIDOS, TABLA } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import {
  BORRADA,
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SIN_CAMBIOS,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import { hoyEnMadrid } from "./fechas.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import { anotarHistorial, type FilaNc, leerNcBloqueada, textoHistorialNc } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * La nota de una no conformidad de proyecto, marcarla como borrada y habilitarla. Las citas `fichero:línea` son del
 * código del Access y «OP» es NCProyectoOperaciones.cls. Su borrado físico no se alcanza desde ninguna pantalla.
 */

const RUTA_NOTA = "/api/nc-proyecto/:id/nota";
const RUTA_BORRADO = "/api/nc-proyecto/:id/borrado";
const RUTA_VINCULADAS = "/api/nc-proyecto/:id/vinculadas";

type Cambio = {
  fila: ColumnasNc;
  /** El Access no recalcula el estado al cambiar la nota. */
  recalcula: boolean;
  titulo: string;
  linea: (despues: FilaNc) => string;
};
/** Con la NC ya bloqueada: lo que se guarda o por qué no. */
type Decidir = (nc: FilaNc, trx: Transaction<Database>) => Promise<Cambio | Respuesta>;

const escribir = (
  db: Kysely<Database>,
  id: number,
  persona: number,
  decidir: Decidir,
): Promise<Respuesta> =>
  enTransaccion(db, [], async (trx) => {
    const antes = await leerNcBloqueada(trx, id);
    if (!antes) return rechazo(404, NO_EXISTE);
    const cambio = await decidir(antes, trx);
    if ("cuerpo" in cambio) return cambio;
    await trx
      .withTables<{ [TABLA]: ColumnasNc }>()
      .updateTable(TABLA)
      .set(cambio.fila)
      .where("idnoconformidad", "=", id)
      .execute();
    if (cambio.recalcula) await guardarEstado(trx, id, hoyEnMadrid());
    const despues = await leerNcBloqueada(trx, id);
    if (!despues) throw new Error("Falta la no conformidad recién cambiada");
    const { titulo, linea } = cambio;
    await anotarHistorial(trx, { persona, de: "idnc", id, titulo, linea: linea(despues) });
    const cuerpo: NcGuardada = {
      codigo: String(despues.codigonoconformidad),
      estadoAntes: antes.estado as string | null,
      estado: despues.estado as string | null,
    };
    return { estado: 200, cuerpo };
  });

const falta = (campos: RechazoTexto["campos"]): Respuesta => {
  const cuerpo: RechazoTexto = { error: DATOS_NO_VALIDOS, campos };
  return { estado: 400, cuerpo };
};

const SIN_LA_BASE: Respuesta = { estado: 400, cuerpo: { error: PETICION_NO_VALIDA, campos: {} } };

/** Poner la nota o, con `nueva` nula, quitarla. */
const cambiarNota =
  (base: string, nueva: string | null): Decidir =>
  async (nc, trx) => {
    if (nc.borrado !== 0) return rechazo(409, BORRADA);
    // Form_FormNCProyectoNota.cls:107-127. Si la original ya no existe, es como si no estuviera vinculada.
    const original = nc.codigonoconformidadasociada;
    if (original !== null) {
      return rechazo(
        409,
        `Está vinculada a ${original}: la nota es la de la original y se cambia allí.`,
      );
    }
    const nota = String(nc.notas ?? "");
    if (textoEscrito.parse(nota) !== textoEscrito.parse(base)) {
      const cuerpo: NotaCambiada = await conflicto(trx, Number(nc.idnoconformidad), { nota });
      return { estado: 409, cuerpo };
    }
    if (nueva === null) {
      if (nota.trim() === "") return rechazo(409, "No tiene ninguna nota.");
      return {
        fila: { notas: null },
        recalcula: false,
        titulo: "Registrar Eliminar Notas",
        // OP:1414 anota la fila ya sin nota, así que el texto se pierde. Aquí queda.
        linea: (despues) => textoHistorialNc(nc, despues),
      };
    }
    if (nueva === textoEscrito.parse(nota)) return rechazo(409, SIN_CAMBIOS);
    return {
      fila: { notas: nueva },
      recalcula: false,
      titulo: "Registrar Notas",
      // OP:1374: el Access lo anota con el texto de un alta.
      linea: (despues) => textoHistorialNc(null, despues),
    };
  };

const referencia = (nc: FilaNc) =>
  `${nc.codigonoconformidad}\r\nIDNoConformidad: ${nc.idnoconformidad}`;

/** OP:847-885. */
const borrar =
  (motivo: string): Decidir =>
  async (nc) =>
    nc.borrado !== 0
      ? rechazo(409, "Ya está borrada.")
      : {
          fila: { borrado: -1, motivoborrado: motivo },
          recalcula: true,
          titulo: "Borrado de No Conformidad",
          linea: () => `Borrado de NoConformidad; ${referencia(nc)}\r\nMotivo: ${motivo}`,
        };

/** OP:991-1027. */
const habilitar: Decidir = async (nc) =>
  nc.borrado === 0
    ? rechazo(409, "No está borrada.")
    : {
        fila: { borrado: 0, motivoborrado: null },
        recalcula: true,
        titulo: "Habilitación de No Conformidad",
        linea: () => `Habilitación de NoConformidad; ${referencia(nc)}`,
      };

/** Cada escritura: lo que hay que hacer con lo que ha llegado o, si no vale, su respuesta. */
const ESCRITURAS: {
  method: "PUT" | "POST" | "DELETE";
  url: string;
  leer: (cuerpo: unknown) => Decidir | Respuesta;
}[] = [
  {
    method: "PUT",
    url: RUTA_NOTA,
    leer: (cuerpo) => {
      const base = baseNotaSchema.safeParse(cuerpo);
      if (!base.success) return SIN_LA_BASE;
      const { data } = notaSchema.safeParse(cuerpo);
      return data ? cambiarNota(base.data.base, data.nota) : falta({ nota: "Escriba la nota" });
    },
  },
  {
    method: "DELETE",
    url: RUTA_NOTA,
    leer: (cuerpo) => {
      const { data } = baseNotaSchema.safeParse(cuerpo);
      return data ? cambiarNota(data.base, null) : SIN_LA_BASE;
    },
  },
  {
    method: "POST",
    url: RUTA_BORRADO,
    leer: (cuerpo) => {
      const { data } = borradoSchema.safeParse(cuerpo);
      return data ? borrar(data.motivo) : falta({ motivo: "Escriba el motivo" });
    },
  },
  { method: "DELETE", url: RUTA_BORRADO, leer: () => habilitar },
];

/** `undefined` si la NC no existe. */
async function leerVinculadas(db: Kysely<Database>, id: number): Promise<NcVinculadas | undefined> {
  const { rows } = await sql<NcVinculadas>`
    SELECT (SELECT coalesce(json_agg(json_build_object(
        'id', v.idnoconformidad, 'codigo', v.codigonoconformidad)
        ORDER BY v.codigonoconformidad), '[]')
      FROM noconformidades_legacy.tbnoconformidades v
      WHERE v.idncasociada = n.idnoconformidad AND v.borrado = 0) AS items
    FROM noconformidades_legacy.tbnoconformidades n
    WHERE n.idnoconformidad = ${id}`.execute(db);
  return rows[0];
}

export function registrarNotasBorradoProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const { method, url } of [
        ...ESCRITURAS,
        { method: "GET", url: RUTA_VINCULADAS } as const,
      ]) {
        rutas.route({
          method,
          url,
          handler: async (_request, reply) => reply.code(503).send({ error: SIN_BASE }),
        });
      }
      return;
    }

    rutas.get(RUTA_VINCULADAS, async ({ params }, reply) => {
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      return (await leerVinculadas(db, id.data)) ?? reply.code(404).send({ error: NO_EXISTE });
    });

    for (const { method, url, leer } of ESCRITURAS) {
      rutas.route({
        method,
        url,
        handler: async ({ identidad, params, body }, reply) => {
          if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
          const id = idSchema.safeParse((params as { id: string }).id);
          if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
          const leido = leer(body);
          const { estado, cuerpo } =
            typeof leido === "function"
              ? await escribir(db, id.data, firmante(identidad), leido)
              : leido;
          return reply.code(estado).send(cuerpo);
        },
      });
    }
  });
}
