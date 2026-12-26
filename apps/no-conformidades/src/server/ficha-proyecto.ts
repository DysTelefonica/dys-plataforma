import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { FichaNc, Historial } from "../shared/ficha-proyecto.js";
import { idSchema } from "../shared/nc-proyecto.js";
import type { Database } from "./db.js";
import { calculoProyecto } from "./estado.js";
import { hoyEnMadrid } from "./fechas.js";
import { dia, TEXTO_EXPEDIENTE } from "./nc-proyecto.js";

/*
 * La ficha de una NC de proyecto, de solo lectura. Lo que el Access recalcula y guarda al abrirla, aquí se calcula al
 * leer. Las citas `fichero:línea` son del código del Access; «FG» es Form_FormNCProyectoGeneral.cls.
 */

const RUTA = "/api/nc-proyecto";
const SIN_BASE = "La ficha no está disponible: esta instalación no tiene base de datos.";
const ID_NO_VALIDO = "Identificador no válido.";
const NO_EXISTE = "No existe o ya no está.";
const SOLO_CALIDAD =
  "El histórico de una no conformidad solo lo ven Calidad y los administradores.";

const texto = (columna: RawBuilder<unknown>) => sql<string>`coalesce(${columna}, '')`;

/** El nombre de quien tiene ese usuario de red; vacío si no hay nadie (constructor.bas:119). */
const nombreDe = (usuarioRed: RawBuilder<unknown>) =>
  texto(sql`(SELECT u.nombre FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.usuariored <> '' AND lower(u.usuariored) = lower(${usuarioRed}) ORDER BY u.id LIMIT 1)`);

/** Del fichero, solo el nombre, como `GetFileName` (Form_FormNCProyectoDocumentos.cls:154). */
const DOCUMENTO = sql`d.iddocumento AS id, d.documento AS titulo,
  regexp_replace(coalesce(d.nombreanexo, ''), '^.*[\\\\/]', '') AS archivo`;

type Cabecera = Omit<FichaNc["general"], "riesgos"> &
  Pick<FichaNc, "id" | "codigo" | "estado" | "eficacia" | "notas" | "motivoBorrado"> & {
    /** La NC de la que salen los datos que una vinculada toma de la original; si no lo es, ella misma. */
    fuente: number;
    codigoFuente: string;
    estadoFuente: FichaNc["estado"];
  };

/** «n» es la NC y «f», la fuente. Si la original ya no existe, es como si no estuviera vinculada (NCProyecto.cls:278). */
async function leerCabecera(db: Kysely<Database>, id: number, hoy: string) {
  const { rows } = await sql<Cabecera>`
    SELECT n.idnoconformidad AS id, n.codigonoconformidad AS codigo, cn.estado,
      f.idnoconformidad AS fuente, f.codigonoconformidad AS "codigoFuente",
      cf.estado AS "estadoFuente",
      ${texto(TEXTO_EXPEDIENTE)} AS expediente,
      -- Expediente.cls:204-228, en el orden en que se dieron de alta.
      ${texto(sql`(SELECT string_agg(j.juridica, '|' ORDER BY ej.orden) FROM (
        SELECT idjuridica, min(idexpedientejuridica) AS orden
        FROM expedientes_legacy.tbexpedientesjuridicas
        WHERE idexpediente = n.idexpediente GROUP BY idjuridica) ej
        JOIN expedientes_legacy.tbjuridicas j USING (idjuridica))`)} AS juridica,
      ${texto(sql`n.descripcion`)} AS descripcion,
      ${texto(sql`f.causayanalisraiz`)} AS causa,
      ${texto(sql`t.tipologia`)} AS tipo,
      ${texto(sql`f.entidadresponsable`)} AS "entidadResponsable",
      -- La lista del Access lo guarda con esa errata (FG, form.txt:1656).
      CASE lower(n.detectadopor) WHEN 'provedor' THEN 'Proveedor'
        ELSE ${texto(sql`n.detectadopor`)} END AS "detectadoPor",
      -- FG:551-557.
      ${texto(sql`nullif(n.responsablecalidad, ''), (SELECT u.nombre
        FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.id = e.idresponsablecalidad)`)}
        AS "responsableCalidad",
      -- FG:574 y, si no, el del expediente (FG:980).
      ${texto(sql`nullif(${nombreDe(sql`n.responsabletelefonica`)}, ''), (SELECT u.nombre
        FROM expedientes_legacy.tbexpedientesresponsables r
        JOIN lanzadera_legacy.tbusuariosaplicaciones u ON u.id = r.idusuario
        WHERE r.idexpediente = n.idexpediente AND lower(r.esjefeproyecto) = 'sí'
        ORDER BY r.idexpedienteresponsable LIMIT 1)`)} AS "jefeProyecto",
      ${texto(sql`f.vehiculo`)} AS vehiculo,
      ${texto(sql`n.codconcesionasociada`)} AS concesion,
      ${dia(sql`n.fechaapertura`)} AS apertura,
      -- FG:691 y 694: el previsto, el suyo; el de cierre, el de la original.
      ${dia(sql`cn.fprevcierre`)} AS "cierrePrevisto",
      ${dia(sql`cf.fechacierre`)} AS cierre,
      ${texto(sql`f.requierecontroleficacia`)} AS "requiereControl",
      -- FG:670-678.
      CASE WHEN lower(f.requierecontroleficacia) = 'no'
        THEN ${texto(sql`n.motivonorequierecontroleficacia`)} ELSE '' END AS "motivoNoRequiere",
      -- Sin control de eficacia, la pestaña no se abre (FuncionesGenerales.bas:2091).
      CASE WHEN lower(f.requierecontroleficacia) IS DISTINCT FROM 'no' THEN json_build_object(
        'prevista', ${dia(sql`f.fechaprevistacontroleficacia`)},
        'control', ${texto(sql`f.controleficacia`)},
        'fecha', ${dia(sql`f.fechacontroleficacia`)},
        'resultado', ${texto(sql`f.resultadocontroleficacia`)},
        'conforme', ${texto(sql`f.conformecontroleficacia`)}) END AS eficacia,
      ${texto(sql`f.notas`)} AS notas,
      CASE WHEN n.borrado <> 0 THEN ${texto(sql`n.motivoborrado`)} END AS "motivoBorrado"
    FROM noconformidades_legacy.tbnoconformidades n
    LEFT JOIN noconformidades_legacy.tbnoconformidades o ON o.idnoconformidad = n.idncasociada
    JOIN noconformidades_legacy.tbnoconformidades f
      ON f.idnoconformidad = coalesce(o.idnoconformidad, n.idnoconformidad)
    JOIN (SELECT * FROM ${calculoProyecto(hoy)}) cn ON cn.id = n.idnoconformidad
    JOIN (SELECT * FROM ${calculoProyecto(hoy)}) cf ON cf.id = f.idnoconformidad
    LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = n.idexpediente
    LEFT JOIN noconformidades_legacy.tbtiposncproyectos t ON t.idtipo = f.idtipo
    WHERE n.idnoconformidad = ${id}`.execute(db);
  return rows[0];
}

/** Las suyas, también en una vinculada, por su número (Form_FormNCProyectoAcciones.cls:588-640). */
async function leerAcciones(db: Kysely<Database>, id: number, hoy: string) {
  const { rows } = await sql<FichaNc["acciones"][number]>`
    SELECT a.idaccioncorrectiva AS id, a.naccion AS numero,
      ${texto(sql`a.accioncorrectiva`)} AS texto,
      ${nombreDe(sql`a.responsable`)} AS responsable,
      ${dia(sql`h.inicio`)} AS inicio, ${dia(sql`h.previsto`)} AS "finPrevisto",
      -- Vacía mientras quede alguna tarea sin terminar (ACProyecto.cls:483).
      ${dia(sql`CASE WHEN NOT h.pendiente THEN h.fin END`)} AS "finReal",
      ${texto(sql`a.notas`)} AS notas,
      (SELECT count(*)::int FROM noconformidades_legacy.tblog l
        WHERE l.idac = a.idaccioncorrectiva) AS cambios,
      -- ACProyecto.cls:152-193, en su orden.
      CASE WHEN h.tareas IS NULL THEN 'SINACCIONES'
        WHEN h.irregular THEN 'PTEREREGULARIZAR'
        WHEN h.vencida THEN 'PTEREPLANIFICAR'
        WHEN NOT h.pendiente THEN 'FINALIZADA'
        WHEN h.activa THEN 'ACTIVA'
        ELSE 'REGISTRADA' END AS estado,
      coalesce(h.tareas, '[]') AS tareas
    FROM noconformidades_legacy.tbncaccioncorrectivas a
    CROSS JOIN LATERAL (
      SELECT min(t.fechainicio) AS inicio, max(t.fechafinprevista) AS previsto,
        max(t.fechafinreal) AS fin,
        bool_or(t.fechafinreal IS NULL) AS pendiente,
        bool_or(t.fechainicio IS NOT NULL AND t.fechafinprevista IS NULL) AS irregular,
        bool_or(t.fechafinreal IS NULL AND t.fechafinprevista < ${hoy}::date) AS vencida,
        bool_or(t.fechafinreal IS NULL AND t.fechafinprevista IS NOT NULL) AS activa,
        json_agg(json_build_object(
          'id', t.idaccionrealizada, 'numero', t.naccion,
          'texto', ${texto(sql`t.accionrealizada`)},
          'responsable', ${nombreDe(sql`t.responsable`)},
          'inicio', ${dia(sql`t.fechainicio`)},
          'finPrevisto', ${dia(sql`t.fechafinprevista`)},
          'finReal', ${dia(sql`t.fechafinreal`)},
          'notas', ${texto(sql`t.notas`)},
          'cambios', (SELECT count(*) FROM noconformidades_legacy.tblog l
            WHERE l.idar = t.idaccionrealizada),
          -- ARProyecto.cls:95-156.
          'estado', CASE
            WHEN (t.fechainicio IS NULL) <> (t.fechafinprevista IS NULL) THEN 'IRREGULAR'
            WHEN t.fechainicio IS NULL AND t.fechafinreal IS NOT NULL THEN 'IRREGULAR'
            WHEN t.fechainicio IS NULL THEN 'REGISTRADA'
            WHEN t.fechafinreal IS NOT NULL THEN 'FINALIZADA'
            WHEN t.fechafinprevista < ${hoy}::date THEN 'PTEREPLANIFICAR'
            ELSE 'ACTIVA' END,
          'documentos', (SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM (
            SELECT ${DOCUMENTO} FROM noconformidades_legacy.tbncdocumentos d
            WHERE d.idaccionrealizada = t.idaccionrealizada) x)
        ) ORDER BY t.naccion NULLS FIRST, t.idaccionrealizada) AS tareas
      FROM noconformidades_legacy.tbncaccionesrealizadas t
      WHERE t.idaccioncorrectiva = a.idaccioncorrectiva
    ) h
    WHERE a.idnoconformidad = ${id}
    ORDER BY a.naccion NULLS FIRST, a.idaccioncorrectiva`.execute(db);
  return rows;
}

/** Los de la NC y los de sus tareas (constructor.bas:738-772). El Access no los ordena. */
async function leerDocumentos(db: Kysely<Database>, id: number) {
  const { rows } = await sql<FichaNc["documentos"][number]>`
    SELECT ${DOCUMENTO} FROM noconformidades_legacy.tbncdocumentos d
    WHERE d.idnoconformidad = ${id} OR d.idaccionrealizada IN (
      SELECT t.idaccionrealizada FROM noconformidades_legacy.tbncaccionesrealizadas t
      JOIN noconformidades_legacy.tbncaccioncorrectivas a USING (idaccioncorrectiva)
      WHERE a.idnoconformidad = ${id})
    ORDER BY d.iddocumento`.execute(db);
  return rows;
}

/** constructor.bas:3220. El Access no las ordena; aquí, de la más antigua a la más reciente. */
async function leerReplanificaciones(db: Kysely<Database>, id: number) {
  const { rows } = await sql<FichaNc["replanificaciones"][number]>`
    SELECT r.idreplanificacion AS id, a.naccion AS "numeroAccion", t.naccion AS "numeroTarea",
      ${texto(sql`a.accioncorrectiva`)} AS accion, ${texto(sql`t.accionrealizada`)} AS tarea,
      ${dia(sql`r.fechareprogramacion`)} AS fecha, ${dia(sql`r.fechaprevistaalinicio`)} AS antes,
      ${dia(sql`r.fechaprevistareplanificada`)} AS despues,
      ${texto(sql`r.observaciones`)} AS observaciones
    FROM noconformidades_legacy.tbreplanificacionesproyecto r
    JOIN noconformidades_legacy.tbncaccionesrealizadas t USING (idaccionrealizada)
    LEFT JOIN noconformidades_legacy.tbncaccioncorrectivas a USING (idaccioncorrectiva)
    WHERE r.idnoconformidad = ${id}
    ORDER BY r.fechareprogramacion, r.idreplanificacion`.execute(db);
  return rows;
}

/** De la tabla de Riesgos, no de la columna `codigoriesgo` (constructor.bas:5816). */
async function leerRiesgos(db: Kysely<Database>, id: number) {
  const { rows } = await sql<FichaNc["general"]["riesgos"][number]>`
    SELECT r.codigoriesgo AS codigo, ${texto(sql`r.descripcion`)} AS descripcion
    FROM gestion_riesgos_legacy.tbriesgos r
    WHERE r.codigoriesgo <> '' AND r.idriesgo IN (
      SELECT l.idriesgo FROM gestion_riesgos_legacy.tbriesgosnc l WHERE l.idnc = ${id})
    ORDER BY r.codigoriesgo, r.idriesgo`.execute(db);
  return rows;
}

async function leerFicha(
  db: Kysely<Database>,
  id: number,
  veMotivoBorrado: boolean,
): Promise<FichaNc | undefined> {
  const hoy = hoyEnMadrid();
  const cabecera = await leerCabecera(db, id, hoy);
  if (!cabecera) return undefined;
  const { codigo, estado, fuente, codigoFuente, estadoFuente, eficacia, notas, motivoBorrado } =
    cabecera;
  const [acciones, documentos, replanificaciones, riesgos] = await Promise.all([
    leerAcciones(db, id, hoy),
    leerDocumentos(db, fuente),
    leerReplanificaciones(db, fuente),
    leerRiesgos(db, id),
  ]);
  return {
    id,
    codigo,
    estado,
    original: fuente === id ? null : { id: fuente, codigo: codigoFuente, estado: estadoFuente },
    general: {
      expediente: cabecera.expediente,
      juridica: cabecera.juridica,
      descripcion: cabecera.descripcion,
      causa: cabecera.causa,
      tipo: cabecera.tipo,
      entidadResponsable: cabecera.entidadResponsable,
      detectadoPor: cabecera.detectadoPor,
      responsableCalidad: cabecera.responsableCalidad,
      jefeProyecto: cabecera.jefeProyecto,
      vehiculo: cabecera.vehiculo,
      concesion: cabecera.concesion,
      riesgos,
      apertura: cabecera.apertura,
      cierrePrevisto: cabecera.cierrePrevisto,
      cierre: cabecera.cierre,
      requiereControl: cabecera.requiereControl,
      motivoNoRequiere: cabecera.motivoNoRequiere,
    },
    acciones,
    eficacia,
    replanificaciones,
    notas,
    documentos,
    motivoBorrado: veMotivoBorrado ? motivoBorrado : null,
  };
}

/** De qué es el histórico: su tabla, su clave y la columna de `tblog` (constructor.bas:1240-1253). */
const HISTORIALES = [
  {
    ruta: `${RUTA}/:id/historial`,
    tabla: "tbnoconformidades",
    clave: "idnoconformidad",
    log: "idnc",
  },
  {
    ruta: `${RUTA}/acciones/:id/historial`,
    tabla: "tbncaccioncorrectivas",
    clave: "idaccioncorrectiva",
    log: "idac",
  },
  {
    ruta: `${RUTA}/tareas/:id/historial`,
    tabla: "tbncaccionesrealizadas",
    clave: "idaccionrealizada",
    log: "idar",
  },
] as const;

async function leerHistorial(
  db: Kysely<Database>,
  { tabla, clave, log }: (typeof HISTORIALES)[number],
  id: number,
): Promise<Historial | undefined> {
  const existe = await sql`SELECT 1 FROM ${sql.table(`noconformidades_legacy.${tabla}`)}
    WHERE ${sql.ref(clave)} = ${id}`.execute(db);
  if (existe.rows.length === 0) return undefined;
  const { rows } = await sql<Omit<Historial[number], "lineas"> & { linea: string }>`
    SELECT l.idlog AS id, ${texto(sql`l.titulo`)} AS titulo,
      to_char(l.fecha, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha,
      ${nombreDe(sql`l.usuario`)} AS usuario, ${texto(sql`l.linea`)} AS linea
    FROM noconformidades_legacy.tblog l WHERE ${sql.ref(`l.${log}`)} = ${id}
    ORDER BY l.fecha NULLS FIRST, l.idlog`.execute(db);
  // Sin las líneas en blanco (modHtmlNC.bas:261).
  return rows.map(({ linea, ...entrada }) => ({
    ...entrada,
    lineas: linea.split(/\r?\n/).filter((l) => l.trim() !== ""),
  }));
}

export function registrarFichaProyecto(
  app: FastifyInstance,
  db: Kysely<Database> | undefined,
): void {
  if (!db) {
    for (const url of [`${RUTA}/:id`, ...HISTORIALES.map((h) => h.ruta)]) {
      app.get(url, async (_request, reply) => reply.code(503).send({ error: SIN_BASE }));
    }
    return;
  }

  app.get(`${RUTA}/:id`, async ({ identidad, params }, reply) => {
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    const id = idSchema.safeParse((params as { id: string }).id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    // La pestaña «Motivo borrado» no se abre a un técnico (Form_FormNCProyecto.cls:384).
    const ficha = await leerFicha(db, id.data, identidad.rol !== "tecnico");
    return ficha ?? reply.code(404).send({ error: NO_EXISTE });
  });

  for (const historial of HISTORIALES) {
    app.get(historial.ruta, async ({ identidad, params }, reply) => {
      if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
      // Solo el de la NC (Form_FormNCProyectoGestion.cls:924 y 1275); los otros dos los ven todos.
      if (historial.log === "idnc" && identidad.rol === "tecnico") {
        return reply.code(403).send({ error: SOLO_CALIDAD });
      }
      const id = idSchema.safeParse((params as { id: string }).id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const entradas = await leerHistorial(db, historial, id.data);
      return entradas ?? reply.code(404).send({ error: NO_EXISTE });
    });
  }
}
