import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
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
import { type ClaseNc, cambiarNc, type FilaComun, guardada, NC_PROYECTO } from "./clase-nc.js";
import { confirmadoEn, impedida } from "./confirmar.js";
import { type ColumnasNc, DATOS_NO_VALIDOS } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import {
  conflicto,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SIN_CAMBIOS,
  SOLO_CALIDAD,
} from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import { anotarHistorial } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * La nota de una no conformidad, marcarla como borrada y habilitarla. Las citas `fichero:línea` son del código del
 * Access: «OP» es NCProyectoOperaciones.cls, y NCaUDITORIAOperaciones.cls hace lo mismo con las de auditoría. El borrado
 * físico no se alcanza desde ninguna pantalla.
 */

const RUTA = "/api/nc-proyecto";
const RUTA_VINCULADAS = `${RUTA}/:id/vinculadas`;

type Cambio = {
  fila: ColumnasNc;
  /** El Access no recalcula el estado al cambiar la nota. */
  recalcula: boolean;
  titulo: string;
  linea: (despues: FilaComun) => string;
};
/** Con la NC ya bloqueada: lo que se guarda o por qué no. */
type Decidir = (
  nc: FilaComun,
  clase: ClaseNc,
  trx: Transaction<Database>,
  id: number,
) => Promise<Cambio | Respuesta>;

const escribir = (
  db: Kysely<Database>,
  clase: ClaseNc,
  id: number,
  persona: number,
  decidir: Decidir,
  /** Si lo que se cambia es la nota. */
  confirmado?: string,
): Promise<Respuesta> =>
  enTransaccion(db, [], async (trx) => {
    const antes = await clase.leer(trx, id);
    if (!antes) return rechazo(404, NO_EXISTE);
    const rechazada =
      confirmado !== undefined && impedida(clase, antes, "nota", clase.sinNota(antes), confirmado);
    if (rechazada) return rechazada;
    const cambio = await decidir(antes, clase, trx, id);
    if ("cuerpo" in cambio) return cambio;
    const { fila, recalcula, titulo, linea } = cambio;
    const despues = await cambiarNc(trx, clase, id, fila, recalcula);
    const { log } = clase.origen;
    await anotarHistorial(trx, { persona, de: "idnc", id, titulo, linea: linea(despues), log });
    return guardada(clase, antes, despues);
  });

const falta = (campos: RechazoTexto["campos"]): Respuesta => {
  const cuerpo: RechazoTexto = { error: DATOS_NO_VALIDOS, campos };
  return { estado: 400, cuerpo };
};

const SIN_LA_BASE: Respuesta = { estado: 400, cuerpo: { error: PETICION_NO_VALIDA, campos: {} } };

/** Poner la nota o, con `nueva` nula, quitarla. */
const cambiarNota =
  (base: string, nueva: string | null): Decidir =>
  async (nc, { origen, textoHistorial }, trx, id) => {
    const nota = String(nc.notas ?? "");
    if (textoEscrito.parse(nota) !== textoEscrito.parse(base)) {
      const { log } = origen;
      const cuerpo: NotaCambiada = await conflicto(trx, id, { nota }, "idnc", undefined, log);
      return { estado: 409, cuerpo };
    }
    if (nueva === null) {
      if (nota.trim() === "") return rechazo(409, "No tiene ninguna nota.");
      return {
        fila: { notas: null },
        recalcula: false,
        titulo: "Registrar Eliminar Notas",
        // OP:1414 anota la fila ya sin nota, así que el texto se pierde. Aquí queda.
        linea: (despues) => textoHistorial(nc, despues),
      };
    }
    if (nueva === textoEscrito.parse(nota)) return rechazo(409, SIN_CAMBIOS);
    return {
      fila: { notas: nueva },
      recalcula: false,
      titulo: "Registrar Notas",
      // OP:1374: el Access lo anota con el texto de un alta.
      linea: (despues) => textoHistorial(null, despues),
    };
  };

/** OP:847-885. */
const borrar =
  (motivo: string): Decidir =>
  async (nc, { referencia, deQue }) =>
    nc.borrado !== 0
      ? rechazo(409, "Ya está borrada.")
      : {
          fila: { borrado: -1, motivoborrado: motivo },
          recalcula: true,
          titulo: `Borrado de ${deQue}`,
          linea: () => `Borrado de NoConformidad; ${referencia(nc)}\r\nMotivo: ${motivo}`,
        };

/** OP:991-1027. */
const habilitar: Decidir = async (nc, { referencia, deQue }) =>
  nc.borrado === 0
    ? rechazo(409, "No está borrada.")
    : {
        fila: { borrado: 0, motivoborrado: null },
        recalcula: true,
        titulo: `Habilitación de ${deQue}`,
        linea: () => `Habilitación de NoConformidad; ${referencia(nc)}`,
      };

/** Cada escritura de `/:id/<que>`: lo que hay que hacer con lo que ha llegado o, si no vale, su respuesta. */
const ESCRITURAS: {
  method: "PUT" | "POST" | "DELETE";
  que: "nota" | "borrado";
  leer: (cuerpo: unknown) => Decidir | Respuesta;
}[] = [
  {
    method: "PUT",
    que: "nota",
    leer: (cuerpo) => {
      const base = baseNotaSchema.safeParse(cuerpo);
      if (!base.success) return SIN_LA_BASE;
      const { data } = notaSchema.safeParse(cuerpo);
      return data ? cambiarNota(base.data.base, data.nota) : falta({ nota: "Escriba la nota" });
    },
  },
  {
    method: "DELETE",
    que: "nota",
    leer: (cuerpo) => {
      const { data } = baseNotaSchema.safeParse(cuerpo);
      return data ? cambiarNota(data.base, null) : SIN_LA_BASE;
    },
  },
  {
    method: "POST",
    que: "borrado",
    leer: (cuerpo) => {
      const { data } = borradoSchema.safeParse(cuerpo);
      return data ? borrar(data.motivo) : falta({ motivo: "Escriba el motivo" });
    },
  },
  { method: "DELETE", que: "borrado", leer: () => habilitar },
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

/** `rutas`: un contexto donde ya se comprueba el permiso. `raiz`: de dónde cuelgan, `/api/nc-<clase>`. */
export function rutasNotaBorrado(
  rutas: FastifyInstance,
  db: Kysely<Database> | undefined,
  raiz: string,
  clase: ClaseNc,
): void {
  for (const { method, que, leer } of ESCRITURAS) {
    rutas.route({
      method,
      url: `${raiz}/:id/${que}`,
      handler: async ({ identidad, params, body, headers }, reply) => {
        if (!db) return reply.code(503).send({ error: SIN_BASE });
        if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
        const id = idSchema.safeParse((params as { id: string }).id);
        if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
        const leido = leer(body);
        const si = que === "nota" ? confirmadoEn(headers) : undefined;
        const { estado, cuerpo } =
          typeof leido === "function"
            ? await escribir(db, clase, id.data, firmante(identidad), leido, si)
            : leido;
        return reply.code(estado).send(cuerpo);
      },
    });
  }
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

    rutasNotaBorrado(rutas, db, RUTA, NC_PROYECTO);
    rutas.get(RUTA_VINCULADAS, async ({ params }, reply) => {
      if (!db) return reply.code(503).send({ error: SIN_BASE });
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      return (await leerVinculadas(db, id.data)) ?? reply.code(404).send({ error: NO_EXISTE });
    });
  });
}
