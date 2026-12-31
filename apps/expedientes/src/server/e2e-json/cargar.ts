import { type Kysely, type RawBuilder, sql } from "kysely";
import type { Database } from "../db.js";
import type { MiembroE2E, ValorJsonE2E } from "./serializar.js";

/**
 * Lectura de la familia desde PostgreSQL con la forma de `BuildE2ECanonicalRowDict`
 * (00_EXPEDIENTES, src/modules/ExpedienteJsonExporter.bas:410-478) y de las nueve colecciones
 * `GetE2ECanonical*` (:655-810). El orden de las claves es el de los Dictionary del legacy.
 *
 * Recibe los IDs de los miembros ya expandidos a familia y con su OrdinalE2E asignado: descubrir la
 * familia y asignar los ordinales pendientes (`E2EFamilyExport_*`) escribe y pertenece al adaptador de
 * la cola.
 */

type Fila = Record<string, ValorJsonE2E>;

/** `Format$(CDate(v), "yyyy-mm-dd\Thh:nn:ss") & ".000Z"` (DBDateValueIsoZ, ExpedienteJsonExporter.bas:647-653). */
const fechaIso = (columna: string): RawBuilder<unknown> =>
  sql`to_char(${sql.ref(columna)}, 'YYYY-MM-DD"T"HH24:MI:SS".000Z"')`;

/** [clave del JSON, columna de `tbexpedientes`, ¿es fecha?] en el orden de `BuildE2ECanonicalRowDict`. */
const CABECERA: readonly (readonly [string, string, boolean?])[] = [
  ["idexpediente", "idexpediente"],
  ["idexpedientepadre", "idexpedientepadre"],
  ["OrdinalE2E", "ordinale2e"],
  ["nemotecnico", "nemotecnico"],
  ["titulo", "titulo"],
  ["importelicitacion", "importelicitacion"],
  ["importecontratacion", "importecontratacion"],
  ["codproyecto", "codproyecto"],
  ["codexp", "codexp"],
  ["codexplargo", "codexplargo"],
  ["cods4h", "cods4h"],
  ["fechainiciocontrato", "fechainiciocontrato", true],
  ["fechafincontrato", "fechafincontrato", true],
  ["fechafingarantia", "fechafingarantia", true],
  ["esam", "esam"],
  ["eslote", "eslote"],
  ["esbasado", "esbasado"],
  ["esexpediente", "esexpediente"],
  ["ordinal", "ordinal"],
  ["accesosharepoint", "accesosharepoint"],
  ["observaciones", "observaciones"],
  ["ambito", "ambito"],
  ["npedido", "npedido"],
  ["adjudicado", "adjudicado"],
  ["enperiododeadjudicacion", "enperiododeadjudicacion"],
  ["tipo", "tipo"],
  ["fechapreoferta", "fechapreoferta", true],
  ["fechainiciolicitacion", "fechainiciolicitacion", true],
  ["fechaoferta", "fechaoferta", true],
  ["fechaadjudicacion", "fechaadjudicacion", true],
  ["fechafirmacontrato", "fechafirmacontrato", true],
  ["garantiameses", "garantiameses"],
  ["fechacertificacion", "fechacertificacion", true],
  ["fechaperdida", "fechaperdida", true],
  ["fechadesestimada", "fechadesestimada", true],
  ["estado", "estado"],
  ["objetocontrato", "objetocontrato"],
];

/** `Nz(OrdinalE2E, E2E_FAMILY_ORDINAL_MAX_NULL_SORT)`: los miembros sin ordinal van al final. */
const ORDINAL_SIN_ASIGNAR = 2147483647;

/** `SiNoValue` (ExpedienteJsonExporter.bas:907-915): vacío o nulo es «No»; `Trim$` solo quita espacios. */
const siNo = (v: ValorJsonE2E): string => {
  if (v === null) return "No";
  const s = String(v);
  return s.replace(/^ +| +$/g, "") === "" ? "No" : s;
};

/** Un valor de la fila; una columna ausente es `null`, como `SafeDbNullField`. */
const v = (r: Fila, columna: string): ValorJsonE2E => r[columna] ?? null;

const filas = async (consulta: RawBuilder<unknown>, db: Kysely<Database>): Promise<Fila[]> =>
  (await consulta.execute(db)).rows as Fila[];

/** Agrupa por IDExpediente conservando el orden de la consulta. */
function porExpediente(rows: Fila[]): Map<number, Fila[]> {
  const mapa = new Map<number, Fila[]>();
  for (const r of rows) {
    const id = v(r, "idexpediente") as number;
    mapa.set(id, [...(mapa.get(id) ?? []), r]);
  }
  return mapa;
}

type Coleccion = {
  clave: string;
  /** La consulta sobre los IDs; el orden es el del `ORDER BY` del legacy o, si no lo tiene, el de alta. */
  consulta: (ids: RawBuilder<unknown>) => RawBuilder<unknown>;
  fila: (r: Fila) => MiembroE2E;
};

const E = "expedientes_legacy";
const L = "lanzadera_legacy.tbusuariosaplicaciones";

/** Las colecciones, en el orden de `BuildE2ECanonicalRowDict` (:455-473). */
const COLECCIONES: readonly Coleccion[] = [
  {
    clave: "anualidades",
    consulta: (ids) => sql`SELECT idexpediente, "año", biiva, biipsi, biigic, biexenta
      FROM ${sql.table(`${E}.tbexpedientesanualidades`)} WHERE idexpediente IN (${ids})
      ORDER BY "año", idanualidad`,
    fila: (r) => ({
      año: v(r, "año"),
      biiva: v(r, "biiva"),
      biipsi: v(r, "biipsi"),
      biigic: v(r, "biigic"),
      biexenta: v(r, "biexenta"),
    }),
  },
  {
    clave: "comerciales",
    consulta: (ids) => sql`SELECT ec.idexpediente, c.comercial
      FROM ${sql.table(`${E}.tbexpedientescomerciales`)} ec
      LEFT JOIN ${sql.table(`${E}.tbcomerciales`)} c ON ec.idcomercial = c.idcomercial
      WHERE ec.idexpediente IN (${ids}) ORDER BY ec.idcomercialexpediente`,
    fila: (r) => ({ comercial: v(r, "comercial") }),
  },
  {
    clave: "lugaresEjecucion",
    consulta: (ids) => sql`SELECT ele.idexpediente, le.lugarejecucion
      FROM ${sql.table(`${E}.tbexpedienteslugaresejecucion`)} ele
      LEFT JOIN ${sql.table(`${E}.tblugaresejecucion`)} le ON ele.idlugarejecucion = le.idlugarejecucion
      WHERE ele.idexpediente IN (${ids}) ORDER BY ele.idexpedientelugarejecucion`,
    fila: (r) => ({ LugarEjecucion: v(r, "lugarejecucion") }),
  },
  {
    clave: "pecal",
    consulta: (ids) => sql`SELECT ep.idexpediente, p.pecal
      FROM ${sql.table(`${E}.tbexpedientespecal`)} ep
      LEFT JOIN ${sql.table(`${E}.tbpecal`)} p ON ep.idpecal = p.idpecal
      WHERE ep.idexpediente IN (${ids}) ORDER BY ep.idpecalexpediente`,
    fila: (r) => ({ pecal: v(r, "pecal") }),
  },
  {
    clave: "racs",
    consulta: (ids) => sql`SELECT er.idexpediente, r.rac, r.correo
      FROM ${sql.table(`${E}.tbexpedientesracs`)} er
      LEFT JOIN ${sql.table(`${E}.tbracs`)} r ON er.idrac = r.idrac
      WHERE er.idexpediente IN (${ids}) ORDER BY er.idracexpediente`,
    fila: (r) => ({ rac: v(r, "rac"), correo: v(r, "correo") }),
  },
  {
    clave: "responsables",
    consulta: (
      ids,
    ) => sql`SELECT er.idexpediente, er.correosiempre, er.esjefeproyecto, er.espreventa,
        u.correousuario, u.nombre
      FROM ${sql.table(`${E}.tbexpedientesresponsables`)} er
      LEFT JOIN ${sql.table(L)} u ON er.idusuario = u.id
      WHERE er.idexpediente IN (${ids}) ORDER BY er.idexpedienteresponsable`,
    fila: (r) => ({
      correosiempre: siNo(v(r, "correosiempre")),
      esjefeproyecto: siNo(v(r, "esjefeproyecto")),
      esPreventa: siNo(v(r, "espreventa")),
      correousuario: v(r, "correousuario"),
      nombre: v(r, "nombre"),
    }),
  },
  {
    clave: "suministradores",
    consulta: (ids) => sql`SELECT es.idexpediente, es.idsuministrador, es.idpadre, s.nombre
      FROM ${sql.table(`${E}.tbexpedientessuministradores`)} es
      LEFT JOIN ${sql.table(`${E}.tbsuministradores`)} s ON es.idsuministrador = s.idsuministrador
      WHERE es.idexpediente IN (${ids}) ORDER BY es.idexpedientesuministrador`,
    fila: (r) => ({
      idsuministrador: v(r, "idsuministrador"),
      idpadre: v(r, "idpadre"),
      nombre: v(r, "nombre"),
    }),
  },
  {
    clave: "modificados",
    consulta: (ids) => sql`SELECT idexpediente, nmodificado,
        ${fechaIso("fechafirmamodificado")} AS fechafirmamodificado,
        ${fechaIso("fechafinmodificado")} AS fechafinmodificado, descripcion
      FROM ${sql.table(`${E}.tbexpedientesmodificados`)} WHERE idexpediente IN (${ids})
      ORDER BY nmodificado, idexpedientemodificado`,
    fila: (r) => ({
      nmodificado: v(r, "nmodificado"),
      fechafirmamodificado: v(r, "fechafirmamodificado"),
      fechafinmodificado: v(r, "fechafinmodificado"),
      descripcion: v(r, "descripcion"),
    }),
  },
  {
    clave: "hitos",
    consulta: (ids) => sql`SELECT idexpediente, descripcion,
        ${fechaIso("fechahito")} AS fechahito,
        ${fechaIso("fechagarantiahito")} AS fechagarantiahito, importe
      FROM ${sql.table(`${E}.tbexpedienteshitos`)} WHERE idexpediente IN (${ids})
      ORDER BY fechahito, idhitoexpediente`,
    fila: (r) => ({
      descripcion: v(r, "descripcion"),
      fechahito: v(r, "fechahito"),
      fechagarantiahito: v(r, "fechagarantiahito"),
      importe: v(r, "importe"),
    }),
  },
];

/**
 * Los miembros de la familia como `data[]`, en el orden del legacy: `Nz(OrdinalE2E, 2147483647)` e
 * IDExpediente. Responsables de calidad y seguridad y el responsable de cada fila se leen de
 * `lanzadera_legacy.tbusuariosaplicaciones` (la persona es de la Lanzadera); sin persona,
 * `null`. El grado de clasificación y el órgano de contratación van con su texto; sin valor, o si ya no están en
 * su catálogo, `null`. Automatización genera el mismo JSON: un cambio aquí se publica a la vez que el suyo.
 */
export async function cargarFamiliaE2E(db: Kysely<Database>, ids: number[]): Promise<MiembroE2E[]> {
  if (ids.length === 0) return [];
  const lista = sql.join(ids);

  const columnas = CABECERA.map(([, columna, esFecha]) =>
    esFecha
      ? sql`${fechaIso(`e.${columna}`)} AS ${sql.id(columna)}`
      : sql`${sql.ref(`e.${columna}`)} AS ${sql.id(columna)}`,
  );
  const cabeceras = await filas(
    sql`SELECT ${sql.join(columnas)},
        uc.correousuario AS correocalidad, uc.nombre AS nombrecalidad,
        us.correousuario AS correoseguridad, us.nombre AS nombreseguridad,
        g.gradoclasificacion, o.organocontratacion
      FROM ${sql.table(`${E}.tbexpedientes`)} e
      LEFT JOIN ${sql.table(L)} uc ON e.idresponsablecalidad = uc.id
      LEFT JOIN ${sql.table(L)} us ON e.idresponsableseguridad = us.id
      LEFT JOIN ${sql.table(`${E}.tbgradosclasificacion`)} g ON g.idgradoclasificacion = e.idgradoclasificacion
      LEFT JOIN ${sql.table(`${E}.tborganoscontratacion`)} o ON o.idorganocontratacion = e.idorganocontratacion
      WHERE e.idexpediente IN (${lista})
      ORDER BY coalesce(e.ordinale2e, ${ORDINAL_SIN_ASIGNAR}), e.idexpediente`,
    db,
  );

  const hijas = await Promise.all(
    COLECCIONES.map(async (c) => porExpediente(await filas(c.consulta(lista), db))),
  );

  return cabeceras.map((r) => {
    const miembro: MiembroE2E = {};
    for (const [clave, columna] of CABECERA) miembro[clave] = v(r, columna);
    miembro.gradoclasificacion = v(r, "gradoclasificacion");
    miembro.organocontratacion = v(r, "organocontratacion");
    miembro.responsableCalidad = {
      correousuario: v(r, "correocalidad"),
      nombre: v(r, "nombrecalidad"),
    };
    miembro.responsableSeguridad = {
      correousuario: v(r, "correoseguridad"),
      nombre: v(r, "nombreseguridad"),
    };
    COLECCIONES.forEach((c, i) => {
      miembro[c.clave] = (hijas[i]?.get(v(r, "idexpediente") as number) ?? []).map(c.fila);
    });
    return miembro;
  });
}
