import type { FastifyInstance } from "fastify";
import { type Kysely, type QueryExecutorProvider, type RawBuilder, sql } from "kysely";
import {
  type Campo,
  type Ficha,
  idExpedienteSchema,
  type NodoSuministrador,
} from "../shared/ficha.js";
import type { Database } from "./db.js";
import { TIPO } from "./expedientes.js";
import { CADENA_CALIDAD, CADENA_SEGURIDAD, nombreVisible, PERSONAS } from "./nombres-personas.js";
import { CODIGO } from "./tareas.js";

type Definicion = {
  clave: string;
  etiqueta: string;
  tipo: Campo["tipo"];
  /** Si no es la columna de `tbexpedientes` que se llama como la clave. */
  expr?: RawBuilder<unknown>;
};

/**
 * Pestaña General: Form_FormExpedienteGeneral, en el orden en que el formulario las dispone
 * (de arriba abajo y de izquierda a derecha). Las etiquetas son las del legacy, en castellano.
 */
const GENERAL: Definicion[] = [
  { clave: "ambito", etiqueta: "Ámbito", tipo: "texto" },
  { clave: "aplicaestado", etiqueta: "Aplica estado", tipo: "texto" },
  {
    clave: "agedys",
    etiqueta: "AGEDYS",
    tipo: "texto",
    // Las tres opciones del desplegable: No / Sí expediente normal / Sí expediente genérico.
    expr: sql`CASE WHEN lower(e.agedysgenerico) = 'sí' THEN 'Sí, genérico (OTROS_COMERCIALES)'
      WHEN lower(e.agedysaplica) = 'sí' THEN 'Sí, expediente normal'
      WHEN e.agedysaplica IS NOT NULL THEN 'No' END`,
  },
  { clave: "hpsaplica", etiqueta: "Aplica HPS", tipo: "texto" },
  { clave: "codexp", etiqueta: "Código", tipo: "texto" },
  { clave: "codexplargo", etiqueta: "Código largo", tipo: "texto" },
  { clave: "importelicitacion", etiqueta: "Importe de licitación", tipo: "euros" },
  { clave: "importecontratacion", etiqueta: "Importe de contratación", tipo: "euros" },
  { clave: "titulo", etiqueta: "Título", tipo: "largo" },
  {
    clave: "clasificacion",
    etiqueta: "Clasificación",
    tipo: "texto",
    expr: sql`g.gradoclasificacion`,
  },
  { clave: "ordinal", etiqueta: "N.º de lote", tipo: "texto" },
  { clave: "aplicatareas4h", etiqueta: "Tarea S4H", tipo: "texto" },
  { clave: "nemotecnico", etiqueta: "Nemotécnico", tipo: "texto" },
  {
    clave: "organo",
    etiqueta: "Órgano de contratación",
    tipo: "texto",
    expr: sql`o.organocontratacion`,
  },
  { clave: "ejercito", etiqueta: "Ejército", tipo: "texto", expr: sql`j.ejercito` },
  {
    clave: "oficina",
    etiqueta: "Oficina de programa",
    tipo: "texto",
    expr: sql`f.oficinaprograma`,
  },
  {
    clave: "responsablecalidad",
    etiqueta: "Responsable de calidad",
    tipo: "texto",
    expr: CADENA_CALIDAD,
  },
  { clave: "cods4h", etiqueta: "Código S4H", tipo: "texto" },
  { clave: "npedido", etiqueta: "N.º de pedido", tipo: "texto" },
  {
    clave: "responsableseguridad",
    etiqueta: "Responsable de seguridad",
    tipo: "texto",
    expr: CADENA_SEGURIDAD,
  },
  { clave: "codproyecto", etiqueta: "Código de proyecto", tipo: "texto" },
  { clave: "tipo", etiqueta: "Tipo", tipo: "texto" },
  { clave: "codigoactividad", etiqueta: "Código de actividad", tipo: "texto" },
  { clave: "accesosharepoint", etiqueta: "Acceso a SharePoint", tipo: "largo" },
  { clave: "objetocontrato", etiqueta: "Objeto del contrato", tipo: "largo" },
  { clave: "observaciones", etiqueta: "Observaciones", tipo: "largo" },
];

/** Pestaña Fechas: Form_FormExpedienteFechas, por filas del formulario. */
const FECHAS: Definicion[] = [
  { clave: "fechainiciolicitacion", etiqueta: "Inicio de licitación", tipo: "fecha" },
  { clave: "fechapreoferta", etiqueta: "Preoferta", tipo: "fecha" },
  { clave: "fechaperdida", etiqueta: "Pérdida", tipo: "fecha" },
  { clave: "fechaoferta", etiqueta: "Oferta", tipo: "fecha" },
  { clave: "fechadesestimada", etiqueta: "Desestimación", tipo: "fecha" },
  { clave: "garantiameses", etiqueta: "Meses de garantía", tipo: "texto" },
  { clave: "fechainiciocontrato", etiqueta: "Inicio de contrato", tipo: "fecha" },
  { clave: "fechafincontrato", etiqueta: "Fin de contrato", tipo: "fecha" },
  { clave: "fechafingarantia", etiqueta: "Fin de garantía", tipo: "fecha" },
  { clave: "fechaadjudicacion", etiqueta: "Adjudicación", tipo: "fecha" },
  { clave: "fechafirmacontrato", etiqueta: "Firma del contrato", tipo: "fecha" },
  { clave: "fechacertificacion", etiqueta: "Recepción", tipo: "fecha" },
];

const dia = (columna: string) => sql`to_char(${sql.ref(columna)}, 'YYYY-MM-DD')`;
const columna = (d: Definicion) =>
  d.expr ?? (d.tipo === "fecha" ? dia(`e.${d.clave}`) : sql.ref(`e.${d.clave}`));

const campos = (defs: Definicion[], fila: Record<string, string | number | null>): Campo[] =>
  defs.map((d) => ({
    clave: d.clave,
    etiqueta: d.etiqueta,
    tipo: d.tipo,
    valor: fila[d.clave] ?? null,
  }));

/** Las columnas crudas de `tbexpedientes` que la ficha ofrece al modo de edición (`Ficha.edicion`). */
const EDICION = [
  "idgradoclasificacion",
  "idorganocontratacion",
  "idejercito",
  "idoficinaprograma",
  "idresponsablecalidad",
  "idresponsableseguridad",
  "agedysaplica",
  "agedysgenerico",
  "postagedo",
  "aplicaestado",
  "garantiameses",
  "ordinal",
] as const;

const esSi = (valor: string | null) => valor?.toLowerCase() === "sí";

export type FilaSuministrador = {
  id: number;
  suministradorId: number;
  nombre: string;
  nemotecnico: string | null;
  cif: string;
  principal: string | null;
  idpadre: number | null;
  descripcion: string | null;
  consorciopropio: string | null;
};

/** Las relaciones de un expediente con su empresa, para pintar el árbol (también dentro de una transacción). */
export async function filasSuministradores(
  db: QueryExecutorProvider,
  id: number,
): Promise<FilaSuministrador[]> {
  const { rows } = await sql<FilaSuministrador>`
    SELECT x.idexpedientesuministrador AS id, x.idsuministrador AS "suministradorId",
           coalesce(s.nombre, s.nemotecnico, '') AS nombre, s.nemotecnico, s.cif,
           x.contratistaprincipal AS principal, x.idpadre,
           nullif(x.descripcon, '') AS descripcion, s.consorciopropio
    FROM expedientes_legacy.tbexpedientessuministradores x
    JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
    WHERE x.idexpediente = ${id} ORDER BY x.idexpedientesuministrador`.execute(db);
  return rows;
}

/**
 * Árbol por `idpadre`; las raíces son contratistas principales (varios = UTE) o participaciones.
 * Una fila con un padre inexistente es una raíz; un ciclo en `idpadre` se corta en la fila que lo
 * cierra (que pasa a raíz) y se avisa por `aviso`: cada fila sale una sola vez.
 */
export function arbol(
  filas: FilaSuministrador[],
  aviso: (mensaje: string) => void,
): NodoSuministrador[] {
  const nodos = new Map<number, NodoSuministrador>();
  for (const f of filas) {
    nodos.set(f.id, {
      id: f.id,
      suministradorId: f.suministradorId,
      nombre: f.nombre,
      nemotecnico: f.nemotecnico,
      cif: f.cif,
      principal: esSi(f.principal),
      empresaPropia: esSi(f.consorciopropio),
      descripcion: f.descripcion,
      socios: [],
      hijos: [],
    });
  }
  const padres = new Map<number, number>();
  const raices: NodoSuministrador[] = [];
  for (const f of filas) {
    const nodo = nodos.get(f.id) as NodoSuministrador;
    const padre = f.idpadre === null ? undefined : nodos.get(f.idpadre);
    if (padre) {
      // ¿El padre ya cuelga, directa o indirectamente, de esta fila? Entonces la relación cierra un ciclo.
      let ancestro: number | undefined = padre.id;
      while (ancestro !== undefined && ancestro !== f.id) ancestro = padres.get(ancestro);
      if (ancestro === undefined) {
        padres.set(f.id, padre.id);
        padre.hijos.push(nodo);
        continue;
      }
      aviso(`idpadre en ciclo: la fila ${f.id} se muestra como raíz (padre ${f.idpadre}).`);
    }
    raices.push(nodo);
  }
  // La UTE la forman los contratistas principales; una participación (raíz sin ese rol) no cuenta.
  const principales = raices.filter((r) => r.principal);
  if (principales.length > 1) {
    for (const r of principales) r.socios = principales.filter((x) => x !== r).map((x) => x.nombre);
  }
  return raices;
}

export function registrarFicha(app: FastifyInstance, db: Kysely<Database>): void {
  app.get("/api/expedientes/:id", async (request, reply): Promise<Ficha | undefined> => {
    const parsed = idExpedienteSchema.safeParse((request.params as { id: string }).id);
    if (!parsed.success) {
      return reply.code(400).send({ error: "El identificador del expediente no es válido." });
    }
    const id = parsed.data;

    const defs = [...GENERAL, ...FECHAS];
    const principal = await sql<Record<string, string | number | null>>`
      SELECT ${CODIGO} AS "_codigo", coalesce(e.titulo, '') AS "_titulo", e.estado AS "_estado",
             ${TIPO} AS "_tipo",
             ${sql.join(EDICION.map((k) => sql`e.${sql.ref(k)} AS ${sql.id(`_${k}`)}`))},
             ${sql.join(defs.map((d) => sql`${columna(d)} AS ${sql.id(d.clave)}`))}
      FROM expedientes_legacy.tbexpedientes e
      LEFT JOIN expedientes_legacy.tbgradosclasificacion g
        ON g.idgradoclasificacion = e.idgradoclasificacion
      LEFT JOIN expedientes_legacy.tborganoscontratacion o
        ON o.idorganocontratacion = e.idorganocontratacion
      LEFT JOIN expedientes_legacy.tboficinasprograma f ON f.idoficinaprograma = e.idoficinaprograma
      LEFT JOIN expedientes_legacy.tbejercitos j ON j.idejercito = e.idejercito
      LEFT JOIN ${PERSONAS} uc ON uc.id = e.idresponsablecalidad
      LEFT JOIN ${PERSONAS} us ON us.id = e.idresponsableseguridad
      WHERE e.idexpediente = ${id}`.execute(db);
    const fila = principal.rows[0];
    if (!fila) return reply.code(404).send({ error: "Expediente no encontrado." });

    type Vinculo = { id: number; catalogoId: number; nombre: string };
    const [
      pecal,
      cpvs,
      lugares,
      comerciales,
      racs,
      responsables,
      responsablesCalidad,
      responsablesSeguridad,
      anualidades,
      sums,
      hitos,
      mods,
    ] = await Promise.all([
      sql<Vinculo>`
          SELECT x.idpecalexpediente AS id, x.idpecal AS "catalogoId", p.pecal AS nombre
          FROM expedientes_legacy.tbexpedientespecal x
          JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal
          WHERE x.idexpediente = ${id} ORDER BY p.pecal, x.idpecalexpediente`.execute(db),
      sql<Vinculo>`
          SELECT x.idcpvexpediente AS id, x.idcpv AS "catalogoId", p.cpv AS nombre
          FROM expedientes_legacy.tbexpedientescpvs x
          JOIN expedientes_legacy.tbcpv p ON p.idcpv = x.idcpv
          WHERE x.idexpediente = ${id} ORDER BY p.cpv, x.idcpvexpediente`.execute(db),
      sql<Vinculo>`
          SELECT x.idexpedientelugarejecucion AS id, x.idlugarejecucion AS "catalogoId",
                 coalesce(p.lugarejecucion, '') AS nombre
          FROM expedientes_legacy.tbexpedienteslugaresejecucion x
          JOIN expedientes_legacy.tblugaresejecucion p ON p.idlugarejecucion = x.idlugarejecucion
          WHERE x.idexpediente = ${id} ORDER BY p.lugarejecucion, x.idexpedientelugarejecucion`.execute(
        db,
      ),
      sql<Vinculo>`
          SELECT x.idcomercialexpediente AS id, x.idcomercial AS "catalogoId", p.comercial AS nombre
          FROM expedientes_legacy.tbexpedientescomerciales x
          JOIN expedientes_legacy.tbcomerciales p ON p.idcomercial = x.idcomercial
          WHERE x.idexpediente = ${id} ORDER BY p.comercial, x.idcomercialexpediente`.execute(db),
      sql<Vinculo & { correo: string | null }>`
          SELECT x.idracexpediente AS id, x.idrac AS "catalogoId", p.rac AS nombre, p.correo
          FROM expedientes_legacy.tbexpedientesracs x
          JOIN expedientes_legacy.tbracs p ON p.idrac = x.idrac
          WHERE x.idexpediente = ${id} ORDER BY p.rac, x.idracexpediente`.execute(db),
      sql<{
        relId: number;
        id: number;
        nombre: string;
        preventa: string | null;
        jp: string | null;
        avisos: string | null;
      }>`
          SELECT r.idexpedienteresponsable AS "relId", r.idusuario AS id,
                 ${nombreVisible("r.idusuario", "u")} AS nombre,
                 r.espreventa AS preventa, r.esjefeproyecto AS jp, r.correosiempre AS avisos
          FROM expedientes_legacy.tbexpedientesresponsables r
          LEFT JOIN ${PERSONAS} u ON u.id = r.idusuario
          WHERE r.idexpediente = ${id} ORDER BY r.idexpedienteresponsable`.execute(db),
      sql<{ id: number; idUsuario: number; nombre: string; esPrincipal: number }>`
          SELECT r.idexpedienterespcalidad AS id, r.idusuario AS "idUsuario",
                 ${nombreVisible("r.idusuario", "u")} AS nombre,
                 r.esprincipal AS "esPrincipal"
          FROM expedientes_legacy.tbexpedientesrespcalidad r
          LEFT JOIN ${PERSONAS} u ON u.id = r.idusuario
          WHERE r.idexpediente = ${id} ORDER BY r.idexpedienterespcalidad`.execute(db),
      sql<{ id: number; idUsuario: number; nombre: string; esPrincipal: number }>`
          SELECT r.idexpedienterespseguridad AS id, r.idusuario AS "idUsuario",
                 ${nombreVisible("r.idusuario", "u")} AS nombre,
                 r.esprincipal AS "esPrincipal"
          FROM expedientes_legacy.tbexpedientesrespseguridad r
          LEFT JOIN ${PERSONAS} u ON u.id = r.idusuario
          WHERE r.idexpediente = ${id} ORDER BY r.idexpedienterespseguridad`.execute(db),
      sql<Ficha["entidades"]["anualidades"][number]>`
          SELECT "año" AS anio, biiva, biipsi, biigic, biexenta,
                 round((coalesce(biiva, 0) + coalesce(biipsi, 0) + coalesce(biigic, 0)
                        + coalesce(biexenta, 0))::numeric, 2)::float8 AS presupuesto
          FROM expedientes_legacy.tbexpedientesanualidades
          WHERE idexpediente = ${id} ORDER BY "año", idanualidad`.execute(db),
      filasSuministradores(db, id),
      sql<Ficha["hitos"][number]>`
          SELECT idhitoexpediente AS id, descripcion, ${dia("fechahito")} AS fecha,
                 to_char(fechahito, 'YYYY-MM-DD"T"HH24:MI:SS') AS instante,
                 ${dia("fechagarantiahito")} AS "finGarantia", importe
          FROM expedientes_legacy.tbexpedienteshitos
          WHERE idexpediente = ${id} ORDER BY fechahito, idhitoexpediente`.execute(db),
      sql<Ficha["modificados"][number]>`
          SELECT idexpedientemodificado AS id, nmodificado AS numero,
                 ${dia("fechafirmamodificado")} AS firma, ${dia("fechafinmodificado")} AS fin,
                 descripcion
          FROM expedientes_legacy.tbexpedientesmodificados
          WHERE idexpediente = ${id} ORDER BY fechafirmamodificado, idexpedientemodificado`.execute(
        db,
      ),
    ]);

    const general = campos(GENERAL, fila);
    return {
      id,
      codigo: String(fila._codigo),
      titulo: String(fila._titulo),
      estado: (fila._estado as string | null) ?? null,
      tipo: (fila._tipo as Ficha["tipo"]) ?? null,
      general,
      fechas: campos(FECHAS, fila),
      entidades: {
        pecal: pecal.rows.map((r) => r.nombre),
        cpvs: cpvs.rows.map((r) => r.nombre),
        lugares: lugares.rows.map((r) => r.nombre),
        comerciales: comerciales.rows.map((r) => r.nombre),
        racs: racs.rows.map((r) => ({ nombre: r.nombre, correo: r.correo })),
        responsables: responsables.rows.map((r) => ({
          id: r.id,
          nombre: r.nombre,
          jefeProyecto: esSi(r.jp),
          avisos: esSi(r.avisos),
        })),
        responsablesCalidad: responsablesCalidad.rows.map((r) => ({
          id: r.id,
          idUsuario: r.idUsuario,
          nombre: r.nombre,
          esPrincipal: r.esPrincipal === -1,
        })),
        responsablesSeguridad: responsablesSeguridad.rows.map((r) => ({
          id: r.id,
          idUsuario: r.idUsuario,
          nombre: r.nombre,
          esPrincipal: r.esPrincipal === -1,
        })),
        anualidades: anualidades.rows,
        detalle: {
          pecal: pecal.rows,
          cpvs: cpvs.rows,
          lugares: lugares.rows,
          comerciales: comerciales.rows,
          racs: racs.rows,
          responsables: responsables.rows.map((r) => ({
            id: r.relId,
            usuarioId: r.id,
            nombre: r.nombre,
            esPreventa: esSi(r.preventa),
            jefeProyecto: esSi(r.jp),
            avisos: esSi(r.avisos),
          })),
        },
      },
      suministradores: {
        organo: (general.find((c) => c.clave === "organo")?.valor as string | null) ?? null,
        nodos: arbol(sums, (m) => request.log.warn({ expediente: id }, m)),
      },
      hitos: hitos.rows,
      modificados: mods.rows,
      edicion: Object.fromEntries(
        EDICION.map((k) => [k, fila[`_${k}`] ?? null]),
      ) as Ficha["edicion"],
    };
  });
}
