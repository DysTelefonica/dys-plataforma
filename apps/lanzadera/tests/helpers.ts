import { randomBytes } from "node:crypto";
import type { AjustesCorreo } from "@dys/correos";
import { createLogger, type LogLevel } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import { type AppOptions, buildApp } from "../src/server/app.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { type Cuenta, correoDeCuenta, sembrar } from "../src/server/seed-datos.js";

export const SESSION_SECRET = "NO-USAR-e3327-xxxxxxxxxxxxxxxxxxxxxxxxxx";

const azar = () => randomBytes(8).toString("hex");
/** Identidades y contraseñas nuevas en cada ejecución: el repositorio es público y no guarda ninguna. */
export const CREDENCIALES = {
  correoBase: `p${azar()}@ejemplo.invalid`,
  personas: `personas-${azar()}`,
  administradores: `administradores-${azar()}`,
};
export const correoDe = (cuenta: Cuenta) => correoDeCuenta(CREDENCIALES.correoBase, cuenta);
const correo = correoDe;
export const LUCIA = correo("tramitadora");
export const MARTA = correo("admin1");
export const IVAN = correo("admin2");
export const JORGE = correo("tramitador");
export const ELENA = correo("calidad");
export const DESCONOCIDA = `n${azar()}@ejemplo.invalid`;

/** La contraseña sembrada para una cuenta. */
export const contrasenaDe = (email: string) =>
  email === MARTA || email === IVAN ? CREDENCIALES.administradores : CREDENCIALES.personas;

/** Un registro estructurado que recoge en memoria, línea a línea, lo que saldría por stdout y por stderr. */
export function registroEnMemoria(level: LogLevel = "DEBUG") {
  const lineas: string[] = [];
  const salida = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "lanzadera-web",
    environment: "test",
    level,
    stdout: salida,
    stderr: salida,
  });
  return { lineas, logger, eventos: () => lineas.map((l) => JSON.parse(l)) };
}

/** App sobre la BD real, con los usuarios sintéticos en su estado inicial. */
export async function crearApp(
  ahora?: () => Date,
  trustProxy?: AppOptions["trustProxy"],
  plugins?: AppOptions["plugins"],
  clavesPase?: AppOptions["clavesPase"],
  plazosSesion?: AppOptions["plazosSesion"],
  logger?: AppOptions["logger"],
  correo?: AjustesCorreo,
  enlaceCorreo?: AppOptions["enlaceCorreo"],
  webRoot?: string,
): Promise<FastifyInstance> {
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  return buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora,
    trustProxy,
    plugins,
    clavesPase,
    plazosSesion,
    logger,
    correo,
    enlaceCorreo,
    webRoot,
  });
}

/** Abre una conexión de prueba, ejecuta y la cierra. */
export async function conBd<T>(fn: (db: Kysely<Database>) => Promise<T>): Promise<T> {
  const db = createDb(loadDatabaseUrl());
  try {
    return await fn(db);
  } finally {
    await db.destroy();
  }
}

/** Cambia columnas de la fila de una persona en `tbusuariosaplicaciones` (la réplica de la BD de pruebas). */
export const ponerPersona = (
  correo: string,
  cambios: Record<string, string | number | Date | null>,
) =>
  conBd((db) =>
    sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
      SET ${sql.join(Object.entries(cambios).map(([c, v]) => sql`${sql.ref(c)} = ${v}`))}
      WHERE correousuario = ${correo}`.execute(db),
  );

/** Sustituye la fila de permisos de una persona en una aplicación (crea la aplicación si no existe). */
export const fijarPermisos = (
  correo: string,
  idaplicacion: number,
  valores: Record<string, string | null> = {},
) =>
  conBd(async (db) => {
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
      VALUES (${idaplicacion}, ${`Aplicación ${idaplicacion}`}, ${`Aplicación ${idaplicacion}`})
      ON CONFLICT DO NOTHING`.execute(db);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
      WHERE correousuario = ${correo} AND idaplicacion = ${idaplicacion}`.execute(db);
    const columnas = ["correousuario", "idaplicacion", ...Object.keys(valores)];
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (${sql.join(columnas.map((c) => sql.ref(c)))})
      VALUES (${sql.join([correo, idaplicacion, ...Object.values(valores)])})`.execute(db);
  });

/** Da a una persona permiso de técnico en una aplicación del catálogo, por su clave. */
export const darAcceso = (correo: string, clave: string) => {
  const aplicacion = APLICACIONES_LEGACY.find((a) => a.clave === clave);
  if (!aplicacion) throw new Error(`Aplicación desconocida: ${clave}`);
  return fijarPermisos(correo, aplicacion.idaplicacion, { esusuariotecnico: "Sí" });
};

/** Lo que hace la puerta al abrir una aplicación: pedir el pase a la ruta interna, con el método de la petición. */
export const abrirAplicacion = (
  app: FastifyInstance,
  cookie: string,
  aplicacion: string,
  metodo = "GET",
) =>
  app.inject({
    url: "/api/interno/pase",
    headers: { cookie, "x-puerta-aplicacion": aplicacion, "x-puerta-metodo": metodo },
  });

export const quitarPermisos = (correo: string) =>
  conBd((db) =>
    sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
      WHERE correousuario = ${correo}`.execute(db),
  );

/** Vacía sesiones, suplantaciones, auditoría, entradas y avisos para que cada prueba parta de cero. */
export async function limpiarSuplantaciones(): Promise<void> {
  const db = createDb(loadDatabaseUrl());
  try {
    await db.transaction().execute(async (trx) => {
      // Las entradas solo admiten inserciones y dependen de las suplantaciones: se vacían con sus disparadores apartados.
      await sql`alter table lanzadera.entradas_aplicacion disable trigger user`.execute(trx);
      await sql`truncate lanzadera.entradas_aplicacion, lanzadera.auditoria, lanzadera.avisos_usuario, lanzadera.sesiones, lanzadera.suplantaciones restart identity cascade`.execute(
        trx,
      );
      await sql`alter table lanzadera.entradas_aplicacion enable trigger user`.execute(trx);
    });
  } finally {
    await db.destroy();
  }
}

export function login(app: FastifyInstance, email: string, password = contrasenaDe(email)) {
  return app.inject({ method: "POST", url: "/api/auth/login", payload: { email, password } });
}

/** Inicia sesión y devuelve la cabecera Cookie lista para reutilizar. */
export async function sesionDe(app: FastifyInstance, email: string): Promise<{ cookie: string }> {
  const res = await login(app, email);
  const c = res.cookies[0];
  if (res.statusCode !== 204 || !c) throw new Error(`login falló: ${res.statusCode}`);
  return { cookie: `${c.name}=${c.value}` };
}

/** Identidades nuevas de una prueba: nunca se repiten y nunca existen en el repositorio. */
export const correoNuevo = () => `n${azar()}@ejemplo.invalid`;
export const nombreNuevo = () => `Persona ${azar()}`;
export const contrasenaNueva = () => `clave-${azar()}-${azar()}`;

/** Vacía las cuentas de la web en la base de este fichero de pruebas; la réplica de Access se queda. */
export const vaciarUsuarios = () =>
  conBd((db) =>
    db.transaction().execute(async (trx) => {
      // Estas tablas solo admiten inserciones y dependen de los usuarios: se vacían con sus disparadores apartados.
      const soloInserciones = [
        "entradas_aplicacion",
        "auditoria_administracion",
        "accesos_sesion",
        "tokens_personales",
      ];
      for (const t of soloInserciones)
        await sql`alter table ${sql.table(`lanzadera.${t}`)} disable trigger user`.execute(trx);
      await sql`truncate lanzadera.usuarios restart identity cascade`.execute(trx);
      for (const t of soloInserciones)
        await sql`alter table ${sql.table(`lanzadera.${t}`)} enable trigger user`.execute(trx);
    }),
  );

/** Quita de la réplica las personas y sus permisos; el catálogo de aplicaciones se queda. */
export const vaciarLegacy = () =>
  conBd(async (db) => {
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(db);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones`.execute(db);
  });
