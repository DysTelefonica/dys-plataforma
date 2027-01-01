import { hash } from "@node-rs/argon2";
import { type Kysely, sql } from "kysely";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import type { Database } from "./db.js";
import { horaDeMadrid } from "./permisos-legacy.js";

/** El catálogo propio de la web: clave, nombre y descripción de cada aplicación. */
export const APLICACIONES = [
  ["expedientes", "Expedientes", "Contratación y seguimiento de expedientes"],
  ["contratos", "Gestión de Contratos", "Contratos y su seguimiento"],
  ["hps", "HPS", "Gestión de accesos y habilitaciones"],
  ["nc", "No Conformidades", "Incidencias y acciones correctoras"],
  ["solicitudes-hps", "Solicitudes HPS", "Altas, cambios y bajas de habilitación"],
  ["condor", "Condor", "Seguimiento de empresas y certificados"],
  ["agedys-eco", "AGEDYS ECO", "Gestión económica de programas"],
  ["agedys-tec", "AGEDYS TEC", "Gestión técnica de programas"],
  ["registros", "Registros", "Registro de entrada y salida"],
  ["riesgos", "Gestión de Riesgos", "Análisis y seguimiento de riesgos"],
  ["seguridad", "Seguridad", "Incidentes, auditorías y medidas de seguridad de la información"],
  ["brass", "BRASS", "Custodia y consulta de documentación clasificada"],
] as const;

/** Cuentas sintéticas. El correo de cada una sale de `SEED_CORREO_BASE` (`correoDeCuenta`), nunca del código. */
export type Cuenta = "tramitadora" | "admin1" | "admin2" | "tramitador" | "calidad";

/** Indicador del legacy que se activa en cada acceso sintético; el resto de los siete queda en «No». */
export type Indicador = "EsUsuarioAdministrador" | "EsUsuarioCalidad" | "EsUsuarioTecnico";

const COLUMNA: Record<Indicador, string> = {
  EsUsuarioAdministrador: "esusuarioadministrador",
  EsUsuarioCalidad: "esusuariocalidad",
  EsUsuarioTecnico: "esusuariotecnico",
};
const SIETE = [
  "esusuarioadministrador",
  "esusuariocalidad",
  "esusuarioeconomia",
  "esusuariosecretaria",
  "esusuariotecnico",
  "esusuariosinacceso",
  "esusuariocalidadavisos",
];

type Usuario = {
  cuenta: Cuenta;
  nombre: string;
  cargo: string;
  esAdmin: boolean;
  accesos: Record<string, Indicador>;
};

const TODAS: Record<string, Indicador> = Object.fromEntries(
  APLICACIONES.map(([clave]) => [clave, "EsUsuarioAdministrador" as const]),
);

export const USUARIOS: Usuario[] = [
  {
    cuenta: "tramitadora",
    nombre: "Persona Prueba25",
    cargo: "Tramitadora · Contratación",
    esAdmin: false,
    // Sin acceso a Seguridad ni a BRASS.
    accesos: {
      expedientes: "EsUsuarioTecnico",
      hps: "EsUsuarioCalidad",
      nc: "EsUsuarioTecnico",
      "solicitudes-hps": "EsUsuarioTecnico",
      condor: "EsUsuarioCalidad",
      "agedys-eco": "EsUsuarioCalidad",
      registros: "EsUsuarioTecnico",
      riesgos: "EsUsuarioCalidad",
    },
  },
  {
    cuenta: "admin1",
    nombre: "Persona Prueba01",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    cuenta: "admin2",
    nombre: "Persona Prueba02",
    cargo: "Administración de la plataforma",
    esAdmin: true,
    accesos: TODAS,
  },
  {
    cuenta: "tramitador",
    nombre: "Persona Prueba26",
    cargo: "Tramitador · Contratación",
    esAdmin: false,
    accesos: {
      expedientes: "EsUsuarioTecnico",
      condor: "EsUsuarioCalidad",
      registros: "EsUsuarioCalidad",
    },
  },
  {
    cuenta: "calidad",
    nombre: "Persona Prueba27",
    cargo: "Técnica · Calidad",
    esAdmin: false,
    accesos: {
      expedientes: "EsUsuarioCalidad",
      nc: "EsUsuarioAdministrador",
      registros: "EsUsuarioCalidad",
      riesgos: "EsUsuarioTecnico",
    },
  },
];

/** `persona@dominio` y `admin1` dan `persona+admin1@dominio`. */
export function correoDeCuenta(correoBase: string, cuenta: Cuenta): string {
  const arroba = correoBase.lastIndexOf("@");
  return `${correoBase.slice(0, arroba)}+${cuenta}${correoBase.slice(arroba)}`;
}

export type CredencialesSiembra = {
  correoBase: string;
  personas: string;
  administradores: string;
};

const idLegacyDe = (clave: string): number => {
  const id = APLICACIONES_LEGACY.find((a) => a.clave === clave)?.idaplicacion;
  if (id === undefined)
    throw new Error(`Aplicación sin idaplicacion en config/aplicaciones.json: ${clave}`);
  return id;
};

/** Deja registrado el catálogo de aplicaciones propio de la web. No escribe en `lanzadera_legacy`. */
export async function registrarAplicaciones(db: Kysely<Database>): Promise<void> {
  for (const [clave, nombre, descripcion] of APLICACIONES) {
    await db
      .insertInto("aplicaciones")
      .values({ clave, nombre, descripcion })
      .onConflict((oc) => oc.column("clave").doUpdateSet({ nombre, descripcion }))
      .execute();
  }
}

/**
 * Pone en `tbaplicaciones` las filas ficticias de las aplicaciones, con los ids del fichero de configuración; las que ya
 * hubiera no se tocan. Solo para bases desechables (la siembra y `replica.ts`): en las demás vienen del traslado del
 * Access, que exige «Sí» o «No» en los tres indicadores.
 */
export async function ponerAplicacionesLegacy<DB>(db: Kysely<DB>): Promise<void> {
  for (const [clave, nombre] of APLICACIONES) {
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones
        (idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, enpruebas, ejecucionenoficina, coniconoenlanzadera)
      VALUES (${idLegacyDe(clave)}, ${nombre}, ${nombre}, ${nombre}, 'No', 'Sí', 'Sí')
      ON CONFLICT (idaplicacion) DO NOTHING`.execute(db);
  }
}

/**
 * Inserta una persona activa en `tbusuariosaplicaciones`, con cada NOT NULL asignado de forma explícita. El `id`
 * sale de la identidad (nunca se envía) y no se escribe ninguna contraseña. No comprueba si ya existe.
 *
 * `tienequecambiarlacontrasenia` va a -1, como en el alta de la Lanzadera de Access: la persona aún no tiene contraseña
 * allí y debe obtener una. `mantenerlanzaderaabierta` va también a -1, como en ese alta.
 */
export async function insertarPersonaLegacy(
  db: Kysely<Database>,
  p: {
    correo: string;
    nombre: string;
    esAdministrador: boolean;
    permisosAsignados: 0 | -1;
    fechaAlta: Date | null;
    /** Quién la registra; sin nadie conectado (la siembra y la orden del servidor), no se escribe. */
    observaciones?: string;
    /** Los datos opcionales de la persona, ya normalizados; sin valor, `null`. */
    datos?: {
      matricula: string | null;
      usuarioRed: string | null;
      telefono: string | null;
      movil: string | null;
      responsable: string | null;
    };
  },
): Promise<void> {
  // Solo las columnas con valor: PostgreSQL pide permiso sobre cada columna nombrada, aunque vaya a NULL, y el registro
  // sencillo tiene que seguir funcionando con un rol que aún no tenga los permisos de los cinco datos de la persona.
  const d = p.datos;
  const opcionales = Object.entries({
    matricula: d?.matricula,
    usuariored: d?.usuarioRed,
    telefono: d?.telefono,
    movil: d?.movil,
    jefedelusuario: d?.responsable,
    observaciones: p.observaciones,
  }).filter(([, valor]) => valor != null);
  const columnas = opcionales.map(([columna]) => sql`, ${sql.ref(columna)}`);
  const valores = opcionales.map(([, valor]) => sql`, ${valor}`);
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (correousuario, nombre, fechaalta, activado, tienequecambiarlacontrasenia, usuarioimborrable,
       esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta,
       paratareasprogramadas, fechabaja, fechabloqueo${sql.join(columnas, sql``)})
    VALUES (${p.correo}, ${p.nombre}, ${p.fechaAlta && horaDeMadrid(p.fechaAlta)}, -1, -1, 0, ${p.esAdministrador ? "Sí" : "No"},
       ${p.permisosAsignados}, 0, -1, 0, NULL, NULL${sql.join(valores, sql``)})`.execute(db);
}

/**
 * Deja a una persona activa en `tbusuariosaplicaciones`, con cada NOT NULL asignado de forma explícita. El `id`
 * sale de la identidad (nunca se envía) y no se escribe ninguna contraseña. Devuelve la clave de la fila.
 */
export async function registrarPersonaLegacy(
  db: Kysely<Database>,
  p: { correo: string; nombre: string; esAdministrador: boolean },
): Promise<string> {
  const administrador = p.esAdministrador ? "Sí" : "No";
  const { rows } = await sql<{ correousuario: string }>`
    SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${p.correo}))`.execute(db);
  const existente = rows[0]?.correousuario;
  if (existente !== undefined) {
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
      SET nombre = ${p.nombre}, activado = -1, fechabaja = NULL, fechabloqueo = NULL,
          esadministrador = ${administrador}, permisosasignados = -1
      WHERE correousuario = ${existente}`.execute(db);
    return existente;
  }
  await insertarPersonaLegacy(db, {
    correo: p.correo,
    nombre: p.nombre,
    esAdministrador: p.esAdministrador,
    permisosAsignados: -1,
    fechaAlta: null,
  });
  return p.correo;
}

/** Deja en los permisos de una persona exactamente los accesos dados: un indicador «Sí» y los otros seis «No». */
async function reemplazarPermisosLegacy(
  db: Kysely<Database>,
  correo: string,
  accesos: Record<string, Indicador>,
): Promise<void> {
  await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE correousuario = ${correo}`.execute(db);
  for (const [clave, indicador] of Object.entries(accesos)) {
    const valores = SIETE.map((c) => (c === COLUMNA[indicador] ? "Sí" : "No"));
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
        (correousuario, idaplicacion, ${sql.join(SIETE.map((c) => sql.ref(c)))})
      VALUES (${correo}, ${idLegacyDe(clave)}, ${sql.join(valores)})`.execute(db);
  }
}

/** La siembra pedida solo para una base vacía ha encontrado usuarios: no se cambia nada. */
export class BaseConUsuarios extends Error {}

/** La siembra pedida solo para una base vacía ha encontrado datos copiados de Access: no se cambia nada. */
export class BaseConDatosLegacy extends Error {}

/**
 * ¿Alguna tabla de un esquema `*_legacy` tiene filas? Vale para cualquiera, no solo para las que esta aplicación
 * conoce. `tbaplicaciones` no cuenta: es el catálogo de aplicaciones, que la propia réplica rellena.
 */
async function hayDatosLegacy(db: Kysely<Database>): Promise<boolean> {
  const { rows } = await sql<{ esquema: string; tabla: string }>`
    SELECT n.nspname AS esquema, c.relname AS tabla
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname LIKE '%\\_legacy' AND c.relkind IN ('r', 'p') AND c.relname <> 'tbaplicaciones'
    ORDER BY 1, 2`.execute(db);
  for (const { esquema, tabla } of rows) {
    const { rows: hay } = await sql<{ hay: boolean }>`
      SELECT EXISTS (SELECT 1 FROM ${sql.table(`${esquema}.${tabla}`)}) AS hay`.execute(db);
    if (hay[0]?.hay) return true;
  }
  return false;
}

/**
 * Deja las aplicaciones y los usuarios sintéticos en su estado inicial; se puede repetir. Todo en una transacción.
 * Con `soloBaseVacia`, comprueba en ella, y con un cerrojo que serializa dos siembras simultáneas, que no hay
 * ningún usuario ni datos copiados de Access; si los hay, lanza `BaseConUsuarios` o `BaseConDatosLegacy` sin
 * cambiar nada.
 */
export async function sembrar(
  db: Kysely<Database>,
  credenciales: CredencialesSiembra,
  soloBaseVacia = false,
): Promise<void> {
  const hashPersonas = await hash(credenciales.personas);
  const hashAdministradores = await hash(credenciales.administradores);
  await db.transaction().execute(async (trx) => {
    if (soloBaseVacia) {
      await sql`SELECT pg_advisory_xact_lock(hashtext('seed'))`.execute(trx);
      const alguno = await trx.selectFrom("usuarios").select("id").limit(1).executeTakeFirst();
      if (alguno) throw new BaseConUsuarios();
      if (await hayDatosLegacy(trx)) throw new BaseConDatosLegacy();
    }
    await registrarAplicaciones(trx);
    await ponerAplicacionesLegacy<Database>(trx);

    for (const u of USUARIOS) {
      const fila = {
        nombre: u.nombre,
        cargo: u.cargo,
        password_hash: u.esAdmin ? hashAdministradores : hashPersonas,
        contrasena_desde: new Date(),
        fallos_login: 0,
        bloqueado_hasta: null,
      };
      const correo = correoDeCuenta(credenciales.correoBase, u.cuenta);
      await trx
        .insertInto("usuarios")
        .values({ email: correo, ...fila })
        .onConflict((oc) => oc.column("email").doUpdateSet(fila))
        .execute();

      const clave = await registrarPersonaLegacy(trx, {
        correo,
        nombre: u.nombre,
        esAdministrador: u.esAdmin,
      });
      await reemplazarPermisosLegacy(trx, clave, u.accesos);
    }
  });
}
