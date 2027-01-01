import { randomBytes } from "node:crypto";
import type { AjustesCorreo } from "@dys/correos";
import { createLogger, type LogLevel } from "@dys/registro";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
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

const INYECCION_ORIGINAL = new WeakMap<FastifyInstance, FastifyInstance["inject"]>();
const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Hace que las escrituras de una prueba lleguen como las manda la página: con `Sec-Fetch-Site: same-origin`, salvo que
 * la prueba ponga `Sec-Fetch-Site` u `Origin`. Para probar el rechazo de una escritura sin ninguna de las dos,
 * `injectSinOrigen`.
 */
export function conOrigenPropio(app: FastifyInstance): FastifyInstance {
  const original = app.inject.bind(app) as FastifyInstance["inject"];
  INYECCION_ORIGINAL.set(app, original);
  const conCabecera = ((opciones?: unknown, ...resto: unknown[]) => {
    if (typeof opciones === "object" && opciones !== null && "method" in opciones) {
      const peticion = opciones as { method?: string; headers?: Record<string, unknown> };
      const metodo = String(peticion.method ?? "GET").toUpperCase();
      const nombres = Object.keys(peticion.headers ?? {}).map((n) => n.toLowerCase());
      if (
        !METODOS_SEGUROS.has(metodo) &&
        !nombres.includes("sec-fetch-site") &&
        !nombres.includes("origin")
      ) {
        const headers = { ...peticion.headers, "sec-fetch-site": "same-origin" };
        return (original as (...a: unknown[]) => unknown)({ ...peticion, headers }, ...resto);
      }
    }
    return (original as (...a: unknown[]) => unknown)(opciones, ...resto);
  }) as unknown as FastifyInstance["inject"];
  app.inject = conCabecera;
  return app;
}

/** Una petición tal cual, sin la cabecera que añade `conOrigenPropio`. */
export const injectSinOrigen = (app: FastifyInstance, opciones: InjectOptions) => {
  const original = INYECCION_ORIGINAL.get(app);
  if (!original) throw new Error("La aplicación no viene de conOrigenPropio");
  return (original as (o: InjectOptions) => Promise<LightMyRequestResponse>)(opciones);
};

/** `buildApp` con las escrituras de la prueba llegando como las manda la página (véase `conOrigenPropio`). */
export async function construirApp(opciones: AppOptions): Promise<FastifyInstance> {
  return conOrigenPropio(await buildApp(opciones));
}

/** La conexión del rol que atiende (véase `bd-por-fichero.ts`): con ella van el servidor y las órdenes de las pruebas. */
export function urlDelRol(): string {
  const url = process.env.DATABASE_URL_ATIENDE;
  if (!url) throw new Error("Falta la conexión del rol que atiende");
  return url;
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
  await conBd((db) => sembrar(db, CREDENCIALES));
  return construirApp({
    commit: "test",
    db: createDb(urlDelRol()),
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

/** Da matrícula y usuario de red a quien no los tenga (la siembra no los pone): sin ellos no se puede modificar. */
export const completarObligatorios = () =>
  conBd(async (db) => {
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
      SET matricula = coalesce(matricula, 'M-' || id), usuariored = coalesce(usuariored, 'u' || id)`.execute(
      db,
    );
  });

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
      // Estas tablas solo admiten inserciones y dependen de las suplantaciones: se vacían con sus disparadores apartados.
      await sql`alter table lanzadera.entradas_aplicacion disable trigger user`.execute(trx);
      await sql`alter table lanzadera.auditoria_resultados disable trigger user`.execute(trx);
      await sql`truncate lanzadera.entradas_aplicacion, lanzadera.auditoria, lanzadera.avisos_usuario, lanzadera.sesiones, lanzadera.suplantaciones restart identity cascade`.execute(
        trx,
      );
      await sql`alter table lanzadera.entradas_aplicacion enable trigger user`.execute(trx);
      await sql`alter table lanzadera.auditoria_resultados enable trigger user`.execute(trx);
    });
  } finally {
    await db.destroy();
  }
}

/** Las filas de `auditoria`, cada una con el resultado y el detalle de su respuesta, que están en `auditoria_resultados`. */
export const auditoriaCompleta = (db: Kysely<Database>) =>
  db
    .selectFrom("auditoria as a")
    .leftJoin("auditoria_resultados as r", (j) =>
      j.onRef("r.auditoria_id", "=", "a.id").on("r.resultado", "is not", null),
    )
    .selectAll("a")
    .select((eb) => [
      eb.fn.coalesce("r.resultado", "a.resultado").as("resultado"),
      eb.fn.coalesce("r.detalle", "a.detalle").as("detalle"),
    ])
    .orderBy("a.id")
    .execute();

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
/** Los datos obligatorios de quien no está en el legacy, además del correo y el nombre: distintos en cada llamada. */
export const obligatorios = () => ({ matricula: `M-${azar()}`, usuarioRed: `u${azar()}` });
export const contrasenaNueva = () => `clave-${azar()}-${azar()}`;

/** Vacía las cuentas de la web en la base de este fichero de pruebas; la réplica de Access se queda. */
export const vaciarUsuarios = () =>
  conBd((db) =>
    db.transaction().execute(async (trx) => {
      // Estas tablas solo admiten inserciones y dependen de los usuarios: se vacían con sus disparadores apartados.
      const soloInserciones = [
        "entradas_aplicacion",
        "auditoria_administracion",
        "auditoria_aplicaciones",
        "auditoria_personas_access",
        "accesos_sesion",
        "tokens_personales",
        "auditoria_resultados",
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
