import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { idSchema } from "../shared/nc-proyecto.js";
import { textoEscrito } from "../shared/texto.js";
import {
  baseTipoSchema,
  MENSAJES_TIPO,
  type RechazoTipo,
  type TipoCambiado,
  type TipoEliminado,
  type TipoNc,
  tipoSchema,
} from "../shared/tipos-proyecto.js";
import { DATOS_NO_VALIDOS } from "./datos-proyecto.js";
import type { Database } from "./db.js";
import {
  conflictoSegun,
  PETICION_NO_VALIDA,
  type Respuesta,
  rechazo,
  SIN_BASE,
  SIN_CAMBIOS,
} from "./edicion-proyecto.js";
import { enTransaccion } from "./escritura.js";
import { ID_NO_VALIDO, NO_EXISTE } from "./ficha-comun.js";
import { anotarHistorial } from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";

/*
 * Los tipos de las no conformidades de proyecto. Las citas `fichero:línea` son del código del Access y «T» es
 * TipologiaNCProyectos.cls. A diferencia de él, la lista no la ve un técnico, el nombre se compara siempre con los de los
 * demás tipos y eliminar uno también queda en el histórico.
 */

const RUTA = "/api/tipos";
const RUTA_TIPO = "/api/tipos/:id";
const SOLO_CALIDAD = "Los tipos solo los ven y los cambian Calidad y los administradores.";

/** Por nombre (constructor.bas:1425). Los usos cuentan también las NC borradas (constructor.bas:1598). */
async function leerTipos(db: Kysely<Database>, id?: number): Promise<TipoNc[]> {
  const { rows } = await sql<TipoNc>`
    SELECT t.idtipo AS id, coalesce(t.tipologia, '') AS nombre,
      (SELECT count(*)::int FROM noconformidades_legacy.tbnoconformidades n
        WHERE n.idtipo = t.idtipo) AS usos
    FROM noconformidades_legacy.tbtiposncproyectos t
    WHERE ${id === undefined ? sql`true` : sql`t.idtipo = ${id}`}
    ORDER BY nombre, id`.execute(db);
  return rows;
}

const noVale = (nombre: string): Respuesta => {
  const cuerpo: RechazoTipo = { error: DATOS_NO_VALIDOS, campos: { nombre } };
  return { estado: 400, cuerpo };
};

/** T:32-61. Sin distinguir mayúsculas, como compara el Access. */
async function repetido(trx: Transaction<Database>, nombre: string, propio = 0): Promise<boolean> {
  const { rows } = await sql`SELECT 1 FROM noconformidades_legacy.tbtiposncproyectos
    WHERE lower(tipologia) = lower(${nombre}) AND idtipo <> ${propio}`.execute(trx);
  return rows.length > 0;
}

/** T:102-171. El cambio y su línea del histórico, que no lleva identificador: todo o nada. */
const escribir = (
  db: Kysely<Database>,
  persona: number,
  cambio: (
    trx: Transaction<Database>,
  ) => Promise<Respuesta | { titulo: string; estado: number; cuerpo: TipoNc | TipoEliminado }>,
): Promise<Respuesta> =>
  enTransaccion(db, [], async (trx) => {
    // No hay un índice único: así, dos a la vez, también del Access, van una detrás de otra. No impide leer.
    await sql`LOCK TABLE noconformidades_legacy.tbtiposncproyectos
      IN SHARE ROW EXCLUSIVE MODE`.execute(trx);
    const hecho = await cambio(trx);
    if ("titulo" in hecho) {
      await anotarHistorial(trx, { persona, titulo: hecho.titulo, linea: null });
    }
    return { estado: hecho.estado, cuerpo: hecho.cuerpo };
  });

const crear = (db: Kysely<Database>, persona: number, nombre: string): Promise<Respuesta> =>
  escribir(db, persona, async (trx) => {
    if (await repetido(trx, nombre)) return noVale(MENSAJES_TIPO.repetido);
    const { rows } = await sql<{ id: number }>`
      INSERT INTO noconformidades_legacy.tbtiposncproyectos (tipologia) VALUES (${nombre})
      RETURNING idtipo AS id`.execute(trx);
    const id = rows[0]?.id;
    if (!id) throw new Error("No se ha creado el tipo");
    return { titulo: `Alta de Tipo: ${nombre}`, estado: 201, cuerpo: { id, nombre, usos: 0 } };
  });

/** El tipo, si sigue llamándose como en `base`; si no, su respuesta. */
async function leerMirado(
  trx: Transaction<Database>,
  id: number,
  base: string,
): Promise<TipoNc | Respuesta> {
  const [tipo] = await leerTipos(trx, id);
  if (!tipo) return rechazo(404, NO_EXISTE);
  const { nombre } = tipo;
  if (textoEscrito.parse(nombre) === textoEscrito.parse(base)) return tipo;
  // El histórico no dice de qué tipo es cada línea: es la que le puso el nombre de ahora.
  const suya = sql<boolean>`l.titulo = ${`Edición de Tipo: ${nombre}`}`;
  const cuerpo: TipoCambiado = await conflictoSegun(trx, suya, { nombre }, "este tipo");
  return { estado: 409, cuerpo };
}

const cambiar = (
  db: Kysely<Database>,
  persona: number,
  id: number,
  base: string,
  nombre: string,
): Promise<Respuesta> =>
  escribir(db, persona, async (trx) => {
    const tipo = await leerMirado(trx, id, base);
    if ("cuerpo" in tipo) return tipo;
    if (nombre === textoEscrito.parse(tipo.nombre)) return rechazo(409, SIN_CAMBIOS);
    if (await repetido(trx, nombre, id)) return noVale(MENSAJES_TIPO.repetido);
    await sql`UPDATE noconformidades_legacy.tbtiposncproyectos SET tipologia = ${nombre}
      WHERE idtipo = ${id}`.execute(trx);
    return { titulo: `Edición de Tipo: ${nombre}`, estado: 200, cuerpo: { ...tipo, nombre } };
  });

/** T:75-101 y 172-207. */
const eliminar = (
  db: Kysely<Database>,
  persona: number,
  id: number,
  base: string,
): Promise<Respuesta> =>
  escribir(db, persona, async (trx) => {
    const tipo = await leerMirado(trx, id, base);
    if ("cuerpo" in tipo) return tipo;
    const { nombre, usos } = tipo;
    if (usos > 0) {
      const quien = usos === 1 ? "Lo usa 1 no conformidad" : `Lo usan ${usos} no conformidades`;
      return rechazo(409, `${quien}. No se puede eliminar.`);
    }
    await sql`DELETE FROM noconformidades_legacy.tbtiposncproyectos
      WHERE idtipo = ${id}`.execute(trx);
    return { titulo: `Eliminación de Tipo: ${nombre}`, estado: 200, cuerpo: { id, nombre } };
  });

export function registrarTiposProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    // El Access deja a un técnico abrir la lista; el menú de la web, no.
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      for (const [method, url] of [
        ["GET", RUTA],
        ["POST", RUTA],
        ["PUT", RUTA_TIPO],
        ["DELETE", RUTA_TIPO],
      ] as const) {
        rutas.route({
          method,
          url,
          handler: async (_request, reply) => reply.code(503).send({ error: SIN_BASE }),
        });
      }
      return;
    }

    rutas.get(RUTA, async () => leerTipos(db));

    /** El nombre que ha llegado o, si no vale, su respuesta. */
    const leerNombre = (cuerpo: unknown): string | Respuesta => {
      // Lo que no es un objeto es un nombre vacío.
      const { data, error } = tipoSchema.safeParse(z.looseObject({}).catch({}).parse(cuerpo));
      return data?.nombre ?? noVale(error?.issues[0]?.message ?? MENSAJES_TIPO.vacio);
    };

    rutas.post(RUTA, async ({ identidad, body }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const nombre = leerNombre(body);
      const { estado, cuerpo } =
        typeof nombre === "string" ? await crear(db, firmante(identidad), nombre) : nombre;
      return reply.code(estado).send(cuerpo);
    });

    for (const method of ["PUT", "DELETE"] as const) {
      rutas.route({
        method,
        url: RUTA_TIPO,
        handler: async ({ identidad, params, body }, reply) => {
          if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
          const id = idSchema.safeParse((params as { id: string }).id);
          if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
          const peticion = baseTipoSchema.safeParse(body);
          if (!peticion.success) {
            return reply.code(400).send({ error: PETICION_NO_VALIDA, campos: {} });
          }
          const { base } = peticion.data;
          const persona = firmante(identidad);
          if (method === "DELETE") {
            const { estado, cuerpo } = await eliminar(db, persona, id.data, base);
            return reply.code(estado).send(cuerpo);
          }
          const nombre = leerNombre(body);
          const { estado, cuerpo } =
            typeof nombre === "string" ? await cambiar(db, persona, id.data, base, nombre) : nombre;
          return reply.code(estado).send(cuerpo);
        },
      });
    }
  });
}
