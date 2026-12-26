import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import { TITULOS_ESTADO } from "../shared/estado.js";
import {
  ABIERTAS,
  type ColumnaNc,
  type ConsultaNc,
  consultaNcSchema,
  type OpcionesNc,
  type PaginaNc,
} from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";

/*
 * «Buscar no conformidad» de proyecto, de solo lectura. Lee cualquiera con acceso, que ya se ha comprobado antes de
 * llegar a la ruta. Las citas `fichero:línea` son del código del Access; «G» es Form_FormNCProyectoGestion.cls.
 */

/** `IDAplicacion` de No Conformidades en la Lanzadera. */
export const ID_APLICACION = 8;

const RUTA = "/api/nc-proyecto";
const RUTA_OPCIONES = "/api/nc-proyecto/opciones";
const SIN_BASE = "La búsqueda no está disponible: esta instalación no tiene base de datos.";

/** Expediente.cls:123-132. */
export const TEXTO_EXPEDIENTE = sql`CASE
  WHEN coalesce(e.nemotecnico, '') = '' THEN coalesce(e.codexp, '')
  WHEN coalesce(e.codexp, '') = '' THEN e.nemotecnico
  ELSE e.nemotecnico || ' (' || e.codexp || ')' END`;

/** Las personas de Calidad (constructor.bas:399-403). */
const CORREOS_CALIDAD = sql`SELECT p.correousuario
  FROM lanzadera_legacy.tbusuariosaplicacionespermisos p
  WHERE p.idaplicacion = ${ID_APLICACION} AND lower(p.esusuariocalidad) = 'sí'`;

/** Minúsculas y sin tildes (la ñ se conserva), como en Expedientes. */
const plegar = (texto: RawBuilder<unknown>) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;

/**
 * El `InStr` del Access, pero sin distinguir tildes. Un nulo no contiene nada. `strpos` no tiene comodines:
 * «%», «_» y «\» son lo que se ha escrito.
 */
const contiene = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`strpos(${plegar(columna)}, ${plegar(sql`${texto}::text`)}) > 0`;

/** Todos los filtros menos el estado, que además se cuenta aparte. Un texto vacío no filtra. */
function condiciones(c: ConsultaNc): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [sql`true`];
  if (c.codigo) cond.push(sql`lower(n.codigonoconformidad) = lower(${c.codigo}::text)`);
  if (c.expediente) cond.push(sql`n.idexpediente = ${c.expediente}`);
  // G:1012: en el texto que Expedientes mantiene en la NC, no en sus tablas.
  if (c.juridica) cond.push(contiene(sql`n.juridicaexp`, c.juridica));
  if (c.tipo) cond.push(sql`n.idtipo = ${c.tipo}`);
  if (c.descripcion) cond.push(contiene(sql`n.descripcion`, c.descripcion));
  if (c.notas) cond.push(contiene(sql`n.notas`, c.notas));
  // G:1034: sin valor no es ni «Sí» ni «No».
  if (c.requiereControl) {
    const valor = c.requiereControl === "si" ? "sí" : "no";
    cond.push(sql`lower(n.requierecontroleficacia) = ${valor}`);
  }
  // G:1039-1047: aquí, en cambio, lo vacío es «No».
  if (c.controlDescrito) {
    cond.push(sql`(coalesce(n.controleficacia, '') <> '') = ${c.controlDescrito === "si"}`);
  }
  if (c.cerrada) cond.push(sql`(calculo.fechacierre IS NOT NULL) = ${c.cerrada === "si"}`);
  // Calidad se guarda por su nombre, y el jefe de proyecto, por su usuario de red (G:1057-1072).
  if (c.calidad) {
    cond.push(sql`lower(n.responsablecalidad) IN (SELECT lower(nullif(u.nombre, ''))
      FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${c.calidad})`);
  }
  if (c.jefe) {
    cond.push(sql`lower(n.responsabletelefonica) IN (SELECT lower(nullif(u.usuariored, ''))
      FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = ${c.jefe})`);
  }
  // constructor.bas:3393-3401.
  if (c.q) {
    cond.push(sql`(${contiene(sql`n.descripcion`, c.q)}
      OR ${contiene(sql`n.causayanalisraiz`, c.q)}
      OR EXISTS (SELECT 1 FROM noconformidades_legacy.tbncaccioncorrectivas a
        LEFT JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccioncorrectiva)
        WHERE a.idnoconformidad = n.idnoconformidad
          AND (${contiene(sql`a.accioncorrectiva`, c.q)} OR ${contiene(sql`t.accionrealizada`, c.q)})))`);
  }
  return sql`${sql.join(cond, sql` AND `)}`;
}

function condicionEstado({ estado }: ConsultaNc): RawBuilder<SqlBool> {
  if (!estado) return sql`true`;
  return estado === ABIERTAS ? sql`calculo.abierta` : sql`calculo.estado = ${estado}`;
}

/** Solo se ordena por lo que hay aquí. El estado, por el título que se lee. */
const ORDEN: Record<ColumnaNc, RawBuilder<unknown>> = {
  codigo: sql`n.codigonoconformidad`,
  descripcion: sql`n.descripcion`,
  expediente: TEXTO_EXPEDIENTE,
  estado: sql`${JSON.stringify(TITULOS_ESTADO)}::jsonb ->> calculo.estado`,
  apertura: sql`n.fechaapertura`,
  cierre: sql`calculo.fechacierre`,
};

export const dia = (columna: RawBuilder<unknown>) => sql`to_char(${columna}, 'YYYY-MM-DD')`;

async function buscar(db: Kysely<Database>, c: ConsultaNc): Promise<PaginaNc> {
  const desde = sql`noconformidades_legacy.tbnoconformidades n
    JOIN ${calculoProyecto(hoyEnMadrid())} ON calculo.id = n.idnoconformidad`;
  const donde = condiciones(c);
  const enEstado = condicionEstado(c);
  const [recuento, filas] = await Promise.all([
    sql<{ total: number; todas: number }>`
      SELECT (count(*) FILTER (WHERE ${enEstado}))::int AS total, count(*)::int AS todas
      FROM ${desde} WHERE ${donde}`.execute(db),
    // La original de una vinculada: modListaNCProyecto.bas:138-153.
    sql<PaginaNc["items"][number]>`
      SELECT n.idnoconformidad AS id, n.codigonoconformidad AS codigo,
        coalesce(n.descripcion, '') AS descripcion, ${TEXTO_EXPEDIENTE} AS expediente,
        calculo.estado, ${dia(sql`n.fechaapertura`)} AS apertura,
        ${dia(sql`calculo.fechacierre`)} AS cierre,
        CASE WHEN n.idncasociada IS NOT NULL THEN
          coalesce(nullif(n.codigonoconformidadasociada, ''), o.codigonoconformidad)
        END AS "vinculadaCon"
      FROM ${desde}
      LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente
      LEFT JOIN noconformidades_legacy.tbnoconformidades o ON o.idnoconformidad = n.idncasociada
      WHERE ${donde} AND ${enEstado}
      ORDER BY ${ORDEN[c.sort]} ${c.dir === "desc" ? sql`DESC` : sql`ASC`} NULLS LAST,
        n.idnoconformidad
      LIMIT ${c.size} OFFSET ${(c.page - 1) * c.size}`.execute(db),
  ]);
  const { total, todas } = recuento.rows[0] ?? { total: 0, todas: 0 };
  return {
    total,
    page: c.page,
    size: c.size,
    paginas: Math.ceil(total / c.size),
    enOtrosEstados: c.estado ? todas - total : null,
    items: filas.rows,
  };
}

/** Los valores de las listas del Access, de las mismas tablas. */
async function leerOpciones(db: Kysely<Database>): Promise<Omit<OpcionesNc, "inicial">> {
  type Opcion = { id: number; nombre: string };
  const [codigos, expedientes, juridicas, tipos, calidad, jefes] = await Promise.all([
    // constructor.bas:1675-1678.
    sql<{ v: string }>`SELECT codigonoconformidad AS v FROM noconformidades_legacy.tbnoconformidades
      WHERE borrado = 0 ORDER BY fechaapertura DESC NULLS LAST, idnoconformidad`.execute(db),
    // Los del selector de expedientes (constructor.bas:2595-2620).
    sql<Opcion & { titulo: string }>`
      SELECT e.idexpediente AS id, ${TEXTO_EXPEDIENTE} AS nombre, coalesce(e.titulo, '') AS titulo
      FROM expedientes_legacy.tbexpedientes e ORDER BY nombre, id`.execute(db),
    // constructor.bas:3336-3356: sin repetir por mayúsculas.
    sql<{ v: string }>`SELECT min(juridica) AS v FROM noconformidades_legacy.tbnoconformidades
      WHERE juridica <> '' GROUP BY lower(juridica) ORDER BY v`.execute(db),
    // constructor.bas:1439-1441.
    sql<Opcion>`SELECT idtipo AS id, coalesce(tipologia, '') AS nombre
      FROM noconformidades_legacy.tbtiposncproyectos ORDER BY nombre, id`.execute(db),
    sql<Opcion>`SELECT u.id, u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.correousuario IN (${CORREOS_CALIDAD})
      ORDER BY u.nombre, u.id`.execute(db),
    // Los responsables de expedientes, los que ya lo son en alguna NC (constructor.bas:5015-5052) y los de Calidad
    // (Entorno.cls:1501-1512).
    sql<Opcion>`SELECT u.id, u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.usuariored <> '' AND (
        u.id IN (SELECT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r)
        OR lower(u.usuariored) IN (SELECT lower(n.responsabletelefonica)
          FROM noconformidades_legacy.tbnoconformidades n)
        OR u.correousuario IN (${CORREOS_CALIDAD}))
      ORDER BY u.nombre, u.id`.execute(db),
  ]);
  return {
    codigos: codigos.rows.map((r) => r.v),
    expedientes: expedientes.rows,
    juridicas: juridicas.rows.map((r) => r.v),
    tipos: tipos.rows,
    calidad: calidad.rows,
    jefes: jefes.rows,
  };
}

export function registrarNcProyecto(app: FastifyInstance, db: Kysely<Database> | undefined): void {
  if (!db) {
    for (const url of [RUTA, RUTA_OPCIONES]) {
      app.get(url, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    }
    return;
  }

  app.get(RUTA, async (request, reply): Promise<PaginaNc> => {
    const consulta = consultaNcSchema.safeParse(request.query);
    if (!consulta.success) {
      // Qué parámetro no vale, nunca lo que se ha escrito en él.
      const cuales = new Set(consulta.error.issues.map((i) => i.path.join(".") || "consulta"));
      return reply.code(400).send({ error: `Parámetros no válidos: ${[...cuales].join(", ")}.` });
    }
    return buscar(db, consulta.data);
  });

  app.get(RUTA_OPCIONES, async ({ identidad }): Promise<OpcionesNc> => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return {
      ...(await leerOpciones(db)),
      // Form_Form0BDOpcionesParteProyectos.cls:131-134.
      inicial: {
        estado: ABIERTAS,
        ...(identidad.rol === "tecnico" && { jefe: Number(identidad.usuarioId) }),
      },
    };
  });
}
