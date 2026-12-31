import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type AltaCreada,
  altaProyectoSchema,
  consultaExpedientesSchema,
  type RechazoAlta,
} from "../shared/alta-proyecto.js";
import {
  type ColumnasNc,
  columnasDeLaOriginal,
  columnasPropias,
  comprobar,
  DATOS_NO_VALIDOS,
  leerExpedienteElegido,
  leerOpciones,
  TABLA,
} from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import { buscarExpedientes } from "./expedientes.js";
import { hoyEnMadrid } from "./fechas.js";
import { anotarHistorial, leerNcBloqueada, textoHistorialNc } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { noValidos } from "./nc-proyecto.js";

/*
 * El alta de una no conformidad de proyecto, con lo que necesita su formulario. Escribe lo mismo que el Access; las citas
 * `fichero:línea` son de su código y «OP» es NCProyectoOperaciones.cls.
 */

const RUTA = "/api/nc-proyecto";
const RUTA_OPCIONES = "/api/nc-proyecto/alta/opciones";
const RUTA_EXPEDIENTES = "/api/expedientes";
export const SIN_BASE = "El alta no está disponible: esta instalación no tiene base de datos.";
export const SOLO_CALIDAD = "Solo Calidad y los administradores dan de alta no conformidades.";

/** Otra alta a la vez ha usado el mismo código: se calcula de nuevo. */
export const NUMERACION = ["tbnoconformidades_codigonoconformidad"];

/** La fila que se guarda, sin su código, o todo lo que falta o no vale en lo que ha llegado. */
async function preparar(
  db: Kysely<Database>,
  cuerpo: unknown,
): Promise<{ fila: ColumnasNc } | { campos: RechazoAlta["campos"] }> {
  // Lo que no es un objeto es un alta vacía.
  const peticion = z.looseObject({}).catch({}).parse(cuerpo);
  const [opciones, expediente] = await Promise.all([
    leerOpciones(db),
    leerExpedienteElegido(db, peticion),
  ]);
  const { campos, calidad, jefe } = comprobar(peticion, opciones, expediente);
  const { data } = altaProyectoSchema.safeParse(peticion);
  if (!data || !expediente || Object.keys(campos).length > 0) return { campos };
  const valores = { ...data, responsableCalidad: calidad?.valor, jefeProyecto: jefe?.valor };
  // OP:351-409 y, el control de eficacia, OP:1080-1091.
  return {
    fila: {
      esnoconformidad: -1,
      borrado: 0,
      ...columnasPropias(valores, expediente),
      ...columnasDeLaOriginal(valores),
    },
  };
}

/** El siguiente al mayor de los que son «NC» y cuatro cifras (NCProyecto.cls:1632-1662). */
export async function siguienteCodigo(trx: Transaction<Database>): Promise<string> {
  const { rows } = await sql<{ ultimo: number | null }>`
    SELECT max(substr(codigonoconformidad, 3)::int) AS ultimo
    FROM noconformidades_legacy.tbnoconformidades
    WHERE codigonoconformidad ~ '^NC[0-9]{4}$'`.execute(trx);
  return `NC${String((rows[0]?.ultimo ?? 0) + 1).padStart(4, "0")}`;
}

const guardar = (db: Kysely<Database>, fila: ColumnasNc, persona: number): Promise<AltaCreada> =>
  enTransaccion(db, NUMERACION, async (trx) => {
    const codigo = await siguienteCodigo(trx);
    const nueva = await trx
      .withTables<{ [TABLA]: ColumnasNc }>()
      .insertInto(TABLA)
      .values({ ...fila, codigonoconformidad: codigo })
      .returning("idnoconformidad")
      .executeTakeFirstOrThrow();
    const id = Number(nueva.idnoconformidad);
    await guardarEstado(trx, id, hoyEnMadrid());
    const nc = await leerNcBloqueada(trx, id);
    if (!nc) throw new Error("Falta la no conformidad recién creada");
    const entrada = { persona, de: "idnc", id, linea: textoHistorialNc(null, nc) } as const;
    await anotarHistorial(trx, { ...entrada, titulo: "Alta de NC" });
    // Con «Sí», el Access guarda aparte el control, aunque esté vacío, y repite el texto del alta (OP:555-557 y 1101).
    if (nc.requierecontroleficacia === "Sí") {
      await anotarHistorial(trx, { ...entrada, titulo: "Registrar Control de Eficacia" });
    }
    return { id, codigo };
  });

export function registrarAltaProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // Fuera del permiso del alta: un técnico también los busca, para filtrar (Form_Form0BDTecnicos.cls:43 y 71). Ya recibe
  // todos en las opciones de los filtros; las personas y las jurídicas solo hacen falta en el alta.
  if (db) {
    app.get(RUTA_EXPEDIENTES, async ({ identidad, query }, reply) => {
      const paraElAlta = esDeCalidad(identidad);
      const consulta = consultaExpedientesSchema.safeParse(query);
      if (!consulta.success) return reply.code(400).send({ error: noValidos(consulta.error) });
      const pagina = await buscarExpedientes(db, consulta.data);
      if (paraElAlta) return pagina;
      const sinPersonas = { juridicas: "", responsableCalidad: null, jefeProyecto: null };
      return { ...pagina, items: pagina.items.map((e) => ({ ...e, ...sinPersonas })) };
    });
  }

  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const [method, url] of [
        ["GET", RUTA_OPCIONES],
        ["GET", RUTA_EXPEDIENTES],
        ["POST", RUTA],
      ] as const) {
        rutas.route({
          method,
          url,
          handler: async (_request, reply) => reply.code(503).send({ error: SIN_BASE }),
        });
      }
      return;
    }

    rutas.get(RUTA_OPCIONES, async () => leerOpciones(db));

    rutas.post(RUTA, async ({ identidad, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const preparada = await preparar(db, body);
      if ("campos" in preparada) {
        const rechazo: RechazoAlta = { error: DATOS_NO_VALIDOS, campos: preparada.campos };
        return reply.code(400).send(rechazo);
      }
      return reply.code(201).send(await guardar(db, preparada.fila, firmante(identidad)));
    });
  });
}
