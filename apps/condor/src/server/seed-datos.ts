import { type Kysely, sql } from "kysely";
import { exigirReplica } from "./migrator.js";
import { TABLAS_HISTORIAL } from "./seed-historial.js";
import { TABLAS_SOLICITUDES } from "./seed-solicitudes.js";

/*
 * Synthetic seed for disposable databases created with `db:migrate:replica`. Every person, supplier,
 * code and text is invented.
 *
 * PROVISIONAL: the certified rows of `tbestados` and `tbtransiciones` have not been located. These are
 * placeholders for tests and UAT, so they prove nothing about parity with the legacy application and
 * must be replaced when SANEAMIENTO provides the certified catalog. Ids and names come from
 * `modEnumeradores.bas` at 26be0a2; `orden` and the initial/final flags are assumptions.
 */

export type Fila = Record<string, string | number | null>;
export type TablaSemilla = { tabla: string; filas: readonly Fila[]; identidad?: string };

/** The sentences of 1 to 7 are those of the program. Those of 8 and 9 are unconfirmed. */
const ESTADOS: readonly Fila[] = [
  ["PREREGISTRO", "La solicitud ha sido registrada."],
  ["REGISTRO", "Cuando calidad rellena su parte del suministrador y el objeto del expediente"],
  ["DESARROLLO TÉCNICO", "Los técnicos rellenan su parte"],
  ["MODIFICACIÓN", "Cuando Calidad cambia algún dato técnico con el que no esté de acuerdo"],
  [
    "VALIDACIÓN",
    "Cuando Calidad genera el documento en word para la revisión del RAC o Cliente. Esto implica que ha aceptado los datos de los técnicos",
  ],
  ["REVISIÓN", "Cuando el rac puede poner observaciones o el cliente"],
  [
    "FORMALIZACIÓN",
    "Calidad rellena lo que falta del documento para que pueda exportarse a pdf y preparado para las firmas",
  ],
  ["APROBADA", null],
  ["Rechazado", null],
].map(([nombreestado = "", descripcion = null], i) => ({
  idestado: i + 1,
  nombreestado,
  descripcion,
  esestadoinicial: i === 0 ? -1 : 0,
  esestadofinal: nombreestado === "APROBADA" ? -1 : 0,
  orden: (i + 1) * 10,
}));

/** Only the documented 1..8 <-> 9 rejection transitions (`a2w_condor-rechazo-unico.sql`). */
const TRANSICIONES: readonly Fila[] = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((origen): Fila[] => [
  {
    idtransicion: 1100 + origen,
    idestadoorigen: origen,
    idestadodestino: 9,
    rolrequerido: "Calidad",
  },
  {
    idtransicion: 1200 + origen,
    idestadoorigen: 9,
    idestadodestino: origen,
    rolrequerido: "Calidad",
  },
]);

/** The last one is no longer active. */
const USUARIOS: readonly Fila[] = [1, 2, 3, 4, 5].map((n) => ({
  id: 900000 + n,
  correousuario: `prueba0${n}@example.invalid`,
  nombre: `Persona Prueba0${n}`,
  usuariored: `PRUEBA0${n}`,
  fechabaja: n === 5 ? "2026-01-31" : null,
}));

/** Condor is application 23. Calidad there: 2, 4 and the inactive 5; person 3 only has it in another one. */
const PERMISOS: readonly Fila[] = [
  {
    correousuario: "prueba01@example.invalid",
    idaplicacion: 23,
    esusuarioadministrador: "Sí",
    esusuariocalidad: "No",
  },
  { correousuario: "prueba02@example.invalid", idaplicacion: 23, esusuariocalidad: "Sí" },
  {
    correousuario: "prueba03@example.invalid",
    idaplicacion: 23,
    esusuariotecnico: "Sí",
    esusuariocalidad: "No",
  },
  { correousuario: "prueba03@example.invalid", idaplicacion: 19, esusuariocalidad: "Sí" },
  { correousuario: "prueba04@example.invalid", idaplicacion: 23, esusuariocalidad: "Sí" },
  { correousuario: "prueba05@example.invalid", idaplicacion: 23, esusuariocalidad: "Sí" },
];

const EXPEDIENTES: readonly Fila[] = [
  {
    idexpediente: 412,
    codexp: "EXP-2026-0412",
    nemotecnico: "NEMO-PRUEBA-412",
    titulo: "Suministro de conectores de alimentación (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "En curso",
    fechainiciocontrato: "2026-01-15",
    fechafincontrato: "2027-12-31",
  },
  {
    idexpediente: 398,
    codexp: "EXP-2026-0398",
    nemotecnico: "NEMO-PRUEBA-398",
    titulo: "Unidades de telecontrol (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "En curso",
  },
  {
    idexpediente: 210,
    codexp: "EXP-2026-0210",
    nemotecnico: "NEMO-PRUEBA-210",
    titulo: "Placas de control (datos inventados)",
    pecal: "No",
    idresponsablecalidad: 900004,
    estado: "En curso",
  },
  {
    idexpediente: 305,
    codexp: "EXP-2026-0305",
    nemotecnico: "NEMO-PRUEBA-305",
    titulo: "Cableado auxiliar (datos inventados)",
    pecal: "Sí",
    idresponsablecalidad: 900002,
    estado: "Cerrado",
  },
];

const SUMINISTRADORES: readonly Fila[] = [
  { idsuministrador: 1, nombre: "Suministrador Prueba A", cif: "A00000001", nemotecnico: "SUM-A" },
  { idsuministrador: 2, nombre: "Suministrador Prueba B", cif: "B00000002", nemotecnico: "SUM-B" },
  { idsuministrador: 3, nombre: "Subcontratista Prueba C", cif: "C00000003", nemotecnico: "SUB-C" },
  { idsuministrador: 4, nombre: "Subcontratista Prueba D", cif: "D00000004", nemotecnico: "SUB-D" },
];

const EXPEDIENTES_SUMINISTRADORES: readonly Fila[] = [
  {
    idexpedientesuministrador: 1,
    idexpediente: 412,
    idsuministrador: 1,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
  {
    idexpedientesuministrador: 2,
    idexpediente: 412,
    idsuministrador: 3,
    contratistaprincipal: "No",
    subcontratista: "Sí",
  },
  {
    idexpedientesuministrador: 3,
    idexpediente: 398,
    idsuministrador: 2,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
  {
    idexpedientesuministrador: 4,
    idexpediente: 210,
    idsuministrador: 4,
    contratistaprincipal: "No",
    subcontratista: "Sí",
  },
  {
    idexpedientesuministrador: 5,
    idexpediente: 305,
    idsuministrador: 1,
    contratistaprincipal: "Sí",
    subcontratista: "No",
  },
];

const EXPEDIENTES_RESPONSABLES: readonly Fila[] = [
  {
    idexpedienteresponsable: 1,
    idexpediente: 412,
    idusuario: 900003,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 2,
    idexpediente: 398,
    idusuario: 900003,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 3,
    idexpediente: 210,
    idusuario: 900001,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
  {
    idexpedienteresponsable: 4,
    idexpediente: 305,
    idusuario: 900004,
    esjefeproyecto: "Sí",
    correosiempre: "No",
    espreventa: "No",
  },
];

const RACS: readonly Fila[] = [
  { idrac: 3, rac: "RAC-PRUEBA-A" },
  { idrac: 7, rac: "RAC-PRUEBA-B" },
];

/** 412 has both and 305 has none. */
const EXPEDIENTES_RACS: readonly Fila[] = [
  { idracexpediente: 1, idexpediente: 412, idrac: 7 },
  { idracexpediente: 2, idexpediente: 412, idrac: 3 },
  { idracexpediente: 3, idexpediente: 398, idrac: 7 },
];

const NO_CONFORMIDADES: readonly Fila[] = [
  {
    idnoconformidad: 41,
    codigonoconformidad: "NC-2026-0041",
    expediente: "EXP-2026-0412",
    esnoconformidad: -1,
    borrado: 0,
    requiereacr: 0,
    descripcion: "No conformidad de prueba asociada a una solicitud (datos inventados).",
  },
];

/** Insertion order follows the foreign keys. */
const TABLAS: readonly TablaSemilla[] = [
  { tabla: "condor_legacy.tbestados", filas: ESTADOS },
  { tabla: "condor_legacy.tbtransiciones", filas: TRANSICIONES },
  { tabla: "lanzadera_legacy.tbusuariosaplicaciones", filas: USUARIOS, identidad: "id" },
  { tabla: "lanzadera_legacy.tbusuariosaplicacionespermisos", filas: PERMISOS },
  { tabla: "expedientes_legacy.tbexpedientes", filas: EXPEDIENTES, identidad: "idexpediente" },
  { tabla: "expedientes_legacy.tbsuministradores", filas: SUMINISTRADORES },
  {
    tabla: "expedientes_legacy.tbexpedientessuministradores",
    filas: EXPEDIENTES_SUMINISTRADORES,
    identidad: "idexpedientesuministrador",
  },
  {
    tabla: "expedientes_legacy.tbexpedientesresponsables",
    filas: EXPEDIENTES_RESPONSABLES,
    identidad: "idexpedienteresponsable",
  },
  { tabla: "expedientes_legacy.tbracs", filas: RACS },
  {
    tabla: "expedientes_legacy.tbexpedientesracs",
    filas: EXPEDIENTES_RACS,
    identidad: "idracexpediente",
  },
  { tabla: "noconformidades_legacy.tbnoconformidades", filas: NO_CONFORMIDADES },
  ...TABLAS_SOLICITUDES,
  ...TABLAS_HISTORIAL,
];

async function insertar(db: Kysely<unknown>, tabla: string, filas: readonly Fila[]): Promise<void> {
  for (const fila of filas) {
    await sql`
      INSERT INTO ${sql.table(tabla)} (${sql.join(Object.keys(fila).map((c) => sql.ref(c)))})
      VALUES (${sql.join(Object.values(fila))})
      ON CONFLICT DO NOTHING`.execute(db);
  }
}

/** Moves the identity past the seeded rows so later inserts never collide. */
async function adelantarContador(db: Kysely<unknown>, tabla: string, columna: string) {
  await sql`SELECT setval(pg_get_serial_sequence(${tabla}, ${columna})::regclass, max(${sql.ref(columna)}))
    FROM ${sql.table(tabla)}`.execute(db);
}

/** Seeds a disposable replica in one transaction; refuses anywhere else. */
export async function sembrar(db: Kysely<unknown>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await exigirReplica(trx);
    for (const { tabla, filas, identidad } of TABLAS) {
      await insertar(trx, tabla, filas);
      if (identidad) await adelantarContador(trx, tabla, identidad);
    }
  });
}
