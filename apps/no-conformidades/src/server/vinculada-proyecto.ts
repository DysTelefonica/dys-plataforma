import { ahoraEnMadrid } from "@dys/correos";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import type {
  AltaCreada,
  ExpedienteElegible,
  OpcionesAlta,
  RechazoAlta,
} from "../shared/alta-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import {
  avisoOriginalBorrada,
  CAMPOS_ALTA_VINCULADA,
  descripcionVinculada,
  type InicioVinculada,
} from "../shared/vinculada-proyecto.js";
import { NUMERACION, SIN_BASE, SOLO_CALIDAD, siguienteCodigo } from "./alta-proyecto.js";
import { confirmadoEn, sinConfirmar } from "./confirmar.js";
import {
  type ColumnasNc,
  columnasPropias,
  comprobar,
  DATOS_NO_VALIDOS,
  elegido,
  leerExpedienteElegido,
  TABLA,
} from "./datos-proyecto.js";
import type { Database } from "./db.js";
import { type Respuesta, rechazo } from "./edicion-proyecto.js";
import { enTransaccion, guardarEstado } from "./escritura.js";
import { hoyEnMadrid } from "./fechas.js";
import { estadoTarea, ID_NO_VALIDO, NO_EXISTE, texto } from "./ficha-comun.js";
import {
  anotarHistorial,
  type FilaAccion,
  type FilaNc,
  type FilaTarea,
  leerNcBloqueada,
  textoHistorialAccion,
  textoHistorialNc,
  textoHistorialTarea,
} from "./historial.js";
import { esDeCalidad, firmante } from "./identidad.js";
import { dia } from "./nc-proyecto.js";

/*
 * El alta de una no conformidad de proyecto vinculada a otra, la original. Las citas `fichero:línea` son del código del
 * Access; «OP» es NCProyectoOperaciones.cls y «FG», FuncionesGenerales.bas.
 */

const RUTA = "/api/nc-proyecto/:id/vinculada";

/** Las personas y el tipo no se eligen: lo que `comprobar` diga de ellos no cuenta. */
const SIN_LISTAS: OpcionesAlta = { tipos: [], calidad: [], jefes: [] };

/**
 * NCProyecto.cls:1784-1803, menos `borrado` y `motivoborrado` (:1792 y 1795): a propósito, y a diferencia del Access, la
 * vinculada a una borrada nace sin borrar. Son las de su fila, también si ella está vinculada a otra. El Access no copia
 * `motivonorequierecontroleficacia`.
 */
const COPIADAS = [
  "esnoconformidad",
  "vehiculo",
  "causa",
  "causayanalisraiz",
  "entidadresponsable",
  "fechacierre",
  "fprevcierre",
  "notas",
  "requiereacr",
  "acr",
  "requierecontroleficacia",
  "controleficacia",
  "fechacontroleficacia",
  "fechaprevistacontroleficacia",
  "resultadocontroleficacia",
  "conformecontroleficacia",
  "idtipo",
  "estado",
  "cerrada",
];

/** Form_FormNCProyectoGeneralConVinculoNC.cls:281-325. */
async function leerInicio(
  db: Kysely<Database>,
  id: number,
): Promise<Omit<InicioVinculada, "expediente"> | undefined> {
  const { rows } = await sql<Omit<InicioVinculada, "expediente">>`
    SELECT json_build_object('id', n.idnoconformidad, 'codigo', n.codigonoconformidad,
        'fechaApertura', ${dia(sql`n.fechaapertura`)}, 'borrada', n.borrado <> 0) AS original,
      json_build_object('idExpediente', n.idexpediente,
        'descripcion', ${texto(sql`n.descripcion`)},
        'fechaApertura', ${hoyEnMadrid()}::text,
        'detectadoPor', ${texto(sql`n.detectadopor`)}) AS valores,
      json_build_object(
        'causa', ${texto(sql`n.causayanalisraiz`)},
        'tipo', ${texto(sql`(SELECT t.tipologia
          FROM noconformidades_legacy.tbtiposncproyectos t WHERE t.idtipo = n.idtipo)`)},
        'entidadResponsable', ${texto(sql`n.entidadresponsable`)},
        'requiereControlEficacia', ${texto(sql`n.requierecontroleficacia`)},
        'fechaPrevistaControlEficacia', ${dia(sql`n.fechaprevistacontroleficacia`)},
        'vehiculo', ${texto(sql`n.vehiculo`)},
        'acciones', (SELECT count(*) FROM noconformidades_legacy.tbncaccioncorrectivas a
          WHERE a.idnoconformidad = n.idnoconformidad),
        'tareas', (SELECT count(*) FROM noconformidades_legacy.tbncaccioncorrectivas a
          JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccioncorrectiva)
          WHERE a.idnoconformidad = n.idnoconformidad),
        'conNota', coalesce(n.notas, '') <> '') AS copiado
    FROM noconformidades_legacy.tbnoconformidades n
    WHERE n.idnoconformidad = ${id}`.execute(db);
  return rows[0];
}

/** Lo que la vinculada tiene propio, o todo lo que falta o no vale. */
function preparar(
  peticion: Record<string, unknown>,
  original: FilaNc,
  expediente: ExpedienteElegible | undefined,
): { fila: ColumnasNc } | { campos: RechazoAlta["campos"] } {
  const { campos: todos } = comprobar(peticion, SIN_LISTAS, expediente);
  const { detectadoPor } = peticion;
  const descripcion = descripcionVinculada.safeParse(peticion.descripcion).data;
  if (descripcion) delete todos.descripcion;
  if (detectadoPor && detectadoPor === original.detectadopor) delete todos.detectadoPor;
  // OP:46-73.
  const apertura = elegido(peticion, "fechaApertura");
  const minima = original.fechaapertura && String(original.fechaapertura);
  if (apertura && minima && String(apertura) < minima) {
    todos.fechaApertura = `No puede ser anterior a la de la original, ${minima.split("-").reverse().join("/")}`;
  }
  const campos: RechazoAlta["campos"] = {};
  for (const campo of CAMPOS_ALTA_VINCULADA) if (todos[campo]) campos[campo] = todos[campo];
  if (!expediente || Object.keys(campos).length > 0) return { campos };
  // OP:614-668.
  return {
    fila: {
      borrado: 0,
      idncasociada: original.idnoconformidad,
      ...columnasPropias(
        {
          descripcion,
          fechaApertura: apertura,
          detectadoPor: String(detectadoPor),
          // Si el expediente no los tiene, se quedan sin valor.
          responsableCalidad: expediente.responsableCalidad?.valor,
          jefeProyecto: expediente.jefeProyecto?.valor,
        },
        expediente,
      ),
    },
  };
}

/**
 * Las acciones, renumeradas desde el 1 en su orden, y sus tareas, con su número (FG:2700-2748). La fecha de unas y otras
 * es la de la copia y sus textos cambian como en un alta (ACProyectoOperaciones.cls:135-195 y
 * ARProyectoOperaciones.cls:148-215).
 */
async function copiarAcciones(
  trx: Transaction<Database>,
  original: number,
  nueva: number,
  persona: number,
): Promise<void> {
  const ahora = ahoraEnMadrid();
  const { rows: acciones } = await sql<{ id: number }>`
    SELECT idaccioncorrectiva AS id FROM noconformidades_legacy.tbncaccioncorrectivas
    WHERE idnoconformidad = ${original} ORDER BY naccion NULLS FIRST, idaccioncorrectiva`.execute(
    trx,
  );
  for (const [i, { id }] of acciones.entries()) {
    const copia = await sql<{ fila: FilaAccion }>`
      INSERT INTO noconformidades_legacy.tbncaccioncorrectivas AS n
        (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva, estado,
          fechainicialminima, fechafinalultima, fechafinprevistaultima, notas, responsable)
      SELECT ${nueva}::integer, ${i + 1}::integer,
        replace(replace(a.accioncorrectiva, '''', ''), ';', ':'), ${ahora}::timestamp, a.estado,
        a.fechainicialminima, a.fechafinalultima, a.fechafinprevistaultima, a.notas, a.responsable
      FROM noconformidades_legacy.tbncaccioncorrectivas a WHERE a.idaccioncorrectiva = ${id}
      RETURNING to_jsonb(n) AS fila`.execute(trx);
    const accion = copia.rows[0]?.fila;
    if (!accion) throw new Error("Falta la acción correctiva recién copiada");
    await anotarHistorial(trx, {
      persona,
      de: "idac",
      id: Number(accion.idaccioncorrectiva),
      titulo: "Alta de Acción Correctiva de NC Vinculada",
      linea: textoHistorialAccion(null, accion),
    });
    // Lo que le falte a una tarea se completa: el número, el siguiente; el estado, el suyo, y el responsable, el de la
    // acción.
    const tareas = await sql<{ fila: FilaTarea }>`
      INSERT INTO noconformidades_legacy.tbncaccionesrealizadas AS n
        (idaccioncorrectiva, naccion, accionrealizada, fechaaccionrealizada, fechainicio,
          fechafinprevista, fechafinreal, estado, notas, responsable)
      SELECT ${accion.idaccioncorrectiva}::integer,
        coalesce(t.naccion, coalesce(max(t.naccion) OVER (), 0)
          + row_number() OVER (PARTITION BY t.naccion ORDER BY t.idaccionrealizada)),
        replace(replace(t.accionrealizada, '''', ''), ';', ':'), ${ahora}::timestamp, t.fechainicio,
        t.fechafinprevista, t.fechafinreal, coalesce(nullif(t.estado, ''), ${estadoTarea(hoyEnMadrid())}),
        t.notas, coalesce(nullif(t.responsable, ''), ${accion.responsable}::text)
      FROM noconformidades_legacy.tbncaccionesrealizadas t WHERE t.idaccioncorrectiva = ${id}
      ORDER BY t.idaccionrealizada
      RETURNING to_jsonb(n) AS fila`.execute(trx);
    for (const { fila } of tareas.rows) {
      await anotarHistorial(trx, {
        persona,
        de: "idar",
        id: Number(fila.idaccionrealizada),
        titulo: "Alta de Acción Realizada de una NC Vinculada",
        linea: textoHistorialTarea(null, fila),
      });
    }
  }
}

async function guardar(
  db: Kysely<Database>,
  idOriginal: number,
  peticion: Record<string, unknown>,
  persona: number,
  confirmado: string,
): Promise<Respuesta> {
  const expediente = await leerExpedienteElegido(db, peticion);
  return enTransaccion(db, NUMERACION, async (trx) => {
    const original = await leerNcBloqueada(trx, idOriginal);
    if (!original) return rechazo(404, NO_EXISTE);
    const deBorrada = original.borrado !== 0;
    // Form_FormNCProyectoGestion.cls:1275: el Access lo permite sin decir nada. Se pide confirmar porque la pueden borrar
    // con el formulario ya abierto.
    const falta =
      deBorrada &&
      sinConfirmar("borrada", avisoOriginalBorrada(original.codigonoconformidad), confirmado);
    if (falta) return falta;
    const preparada = preparar(peticion, original, expediente);
    if ("campos" in preparada) {
      return { estado: 400, cuerpo: { error: DATOS_NO_VALIDOS, campos: preparada.campos } };
    }
    const codigo = await siguienteCodigo(trx);
    const nueva = await trx
      .withTables<{ [TABLA]: ColumnasNc }>()
      .insertInto(TABLA)
      .values({ ...preparada.fila, codigonoconformidad: codigo })
      .returning("idnoconformidad")
      .executeTakeFirstOrThrow();
    const id = Number(nueva.idnoconformidad);
    // El estado también es el guardado en la original: el Access no lo recalcula después (FG:2660-2690).
    await sql`UPDATE noconformidades_legacy.tbnoconformidades n
      SET ${sql.join(COPIADAS.map((c) => sql`${sql.ref(c)} = ${sql.ref(`o.${c}`)}`))}
      FROM noconformidades_legacy.tbnoconformidades o
      WHERE n.idnoconformidad = ${id} AND o.idnoconformidad = ${idOriginal}`.execute(trx);
    await copiarAcciones(trx, idOriginal, id, persona);
    // El guardado en una borrada es «BORRADA»: aquí, el que le toca con lo copiado, como al habilitar la original.
    if (deBorrada) await guardarEstado(trx, id, hoyEnMadrid());
    const nc = await leerNcBloqueada(trx, id);
    if (!nc) throw new Error("Falta la no conformidad recién creada");
    // OP:687.
    await anotarHistorial(trx, {
      persona,
      de: "idnc",
      id,
      titulo: `Alta de NC de Proyecto Vinculada a ${original.codigonoconformidad}`,
      linea: textoHistorialNc(null, nc),
    });
    const cuerpo: AltaCreada = { id, codigo };
    return { estado: 201, cuerpo };
  });
}

export function registrarVinculadaProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  // En su propio contexto: el permiso vale para estas rutas y ninguna otra.
  app.register(async (rutas) => {
    rutas.addHook("onRequest", async ({ identidad }, reply) => {
      if (!esDeCalidad(identidad)) return reply.code(403).send({ error: SOLO_CALIDAD });
    });

    if (!db) {
      rutas.get(RUTA, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      rutas.post(RUTA, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
      return;
    }

    rutas.get(RUTA, async ({ params }, reply): Promise<InicioVinculada> => {
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const inicio = await leerInicio(db, id.data);
      if (!inicio) return reply.code(404).send({ error: NO_EXISTE });
      const { original, valores, copiado } = inicio;
      const expediente = (await leerExpedienteElegido(db, valores)) ?? null;
      return { original, valores, expediente, copiado };
    });

    rutas.post(RUTA, async ({ identidad, params, body, headers }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      // Lo que no es un objeto es un alta vacía.
      const peticion = z.looseObject({}).catch({}).parse(body);
      const si = confirmadoEn(headers);
      const { estado, cuerpo } = await guardar(db, id.data, peticion, firmante(identidad), si);
      return reply.code(estado).send(cuerpo);
    });
  });
}
