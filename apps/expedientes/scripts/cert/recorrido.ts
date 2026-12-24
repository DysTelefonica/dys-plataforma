import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { sql } from "kysely";
import { crearAlmacenAnexos } from "../../src/server/almacen-anexos/index.js";
import { buildApp } from "../../src/server/app.js";
import { createDb } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { createLogger } from "../../src/server/logging/index.js";
import { crearMigratorWeb } from "../../src/server/migrator.js";
import {
  type Ctx,
  comprobar,
  type Informe,
  Interrumpido,
  info,
  peticion,
  type Run,
} from "./comprobaciones.js";
import { CORREO_CERT, elegirDatos, prepararPersonas } from "./datos.js";
import { instantanea, seccionIntactos, seccionSecuencias } from "./garantias.js";
import { borrarCreados, comprobarSinRestos, limpiarRestos } from "./limpieza.js";
import { seccionesDeOperaciones, seccionPersonas } from "./operaciones.js";
import {
  ajenosVacios,
  crearRaizAnexos,
  retirarRaizAnexos,
  soltarDeAjenas,
} from "./otras-aplicaciones.js";

/*
 * Recorrido de certificación de las escrituras de la Fase 2 (SANEAMIENTO, certificación opción (b)):
 * ejecuta las operaciones de escritura de la web POR LA API contra la base del ensayo y COMPRUEBA, tras
 * cada una, lo que ha quedado en las tablas legacy.
 *
 * Por la API con `inject` sobre la app real de `buildApp` (la misma que arranca `src/server/index.ts`,
 * con sus mismos adaptadores y hooks de acceso, identidad y observabilidad): lo que se certifica es el
 * código y el SQL que escriben en la base, idénticos con o sin socket; así no se abre ningún puerto en la
 * máquina de quien certifica y no hace falta cookie `Secure` ni proxy. Un servidor HTTP solo añadiría el
 * transporte, que no escribe nada.
 *
 * Reglas (S1, S5-S7 de odd/tasks/certificacion-fase2.md):
 *  - Dos conexiones (L3 b de odd/tasks/recorrido-otras-aplicaciones.md): la API (`buildApp`) usa `DATABASE_URL`, el rol
 *    de la web con solo los GRANT de scripts/cert/grants-web.sql; lo que escribe el propio recorrido (filas de otras
 *    aplicaciones, migraciones, personas, limpieza, garantías y `[restos]`) usa `CERT_PROPIETARIO_URL`, la credencial del
 *    dueño del ensayo. Las dos con `application_name=expedientes-web-cert`; sin alguna se niega antes de conectar, sin
 *    caer a una sola conexión. Nunca se imprime ninguna URL ni clave.
 *  - Antes de nada, solo la cadena de migraciones WEB (esquema `expedientes`); nunca la de la réplica ni
 *    DDL sobre `*_legacy`.
 *  - Todo lo que se escribe en `*_legacy` pasa por la API, sin ids explícitos (los asigna la identidad);
 *    solo trabaja sobre los expedientes que crea, marcados con «CERT-<UTC>» en el título; no borra datos
 *    previos (solo «eliminar» sobre lo que ha creado y, al final, borra por la API los expedientes que
 *    siguen existiendo, hijas primero, y sus filas de tbe2ecola, tbultimocambio y tbe2eenlaces, por los ids
 *    capturados: `limpieza.ts`).
 *  - Personas, responsables y catálogos se eligen por consulta, de forma determinista (el id más bajo).
 */

export const APPLICATION_NAME = "expedientes-web-cert";

/** Se niega si la URL no lleva `application_name=expedientes-web-cert` (así el log del servidor la atribuye). */
export function exigirApplicationName(url: string, variable = "DATABASE_URL"): void {
  let nombre: string | null = null;
  try {
    nombre = new URL(url).searchParams.get("application_name");
  } catch {
    // Una URL ilegible se trata como una sin application_name; nunca se cita.
  }
  if (nombre !== APPLICATION_NAME) {
    throw new Error(
      `${variable} debe llevar application_name=${APPLICATION_NAME} (por ejemplo, al final de la URL: ?application_name=${APPLICATION_NAME}) para que el log del servidor atribuya la ejecución.`,
    );
  }
}

/** El SHA que se certifica: el del repositorio (con aviso si hay cambios sin confirmar) o `APP_COMMIT`. */
function versionDelCodigo(): string {
  try {
    const git = (...args: string[]) =>
      execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const sha = git("rev-parse", "HEAD");
    return git("status", "--porcelain") === "" ? sha : `${sha} (con cambios sin confirmar)`;
  } catch {
    return process.env.APP_COMMIT ?? "desconocido";
  }
}

export type ResultadoRecorrido = Informe & { interrumpido: boolean };

/** Quita de un mensaje las URL y las claves si se hubieran colado (nunca deben salir). */
const sinSecretos = (texto: string, ...urls: string[]): string => {
  let limpio = texto;
  for (const url of urls) {
    limpio = limpio.split(url).join("[URL]");
    try {
      const u = new URL(url);
      for (const secreto of [u.password && decodeURIComponent(u.password), u.password]) {
        if (secreto) limpio = limpio.split(secreto).join("[CLAVE]");
      }
    } catch {
      // sin URL legible no hay nada más que quitar
    }
  }
  return limpio;
};

export type OpcionesRecorrido = {
  /** Solo la base desechable de las pruebas: prueba también la matrícula automática `T-AUT-NNN` (EXP-104). */
  tAut?: boolean;
};

/**
 * Ejecuta el recorrido y devuelve cuántas comprobaciones han pasado. `url` es la del rol de la web (la API) y
 * `urlPropietario` la del dueño (todo lo demás). `salida` recibe cada línea (INFO, PASA, FALLA, OMITE y la final
 * RESULTADO n/n).
 */
export async function ejecutarRecorrido(
  url: string,
  urlPropietario: string,
  salida: (linea: string) => void,
  opciones: OpcionesRecorrido = {},
): Promise<ResultadoRecorrido> {
  exigirApplicationName(url);
  exigirApplicationName(urlPropietario, "CERT_PROPIETARIO_URL");
  const informe: Informe = { total: 0, pasan: 0, omitidos: 0 };
  const inicio = new Date();
  const commit = versionDelCodigo();
  // `db` es la del dueño: lo que escribe, lee y limpia el propio recorrido. La API usa `dbWeb`.
  const db = createDb(urlPropietario);
  const dbWeb = createDb(url);
  const ajenos = ajenosVacios();
  let interrumpido = false;
  let run: Run | undefined;
  let app: Awaited<ReturnType<typeof buildApp>> | undefined;
  const base = { db, salida, informe };
  try {
    salida(`INFO  franja UTC: inicio ${inicio.toISOString()}`);
    salida(`INFO  application_name=${APPLICATION_NAME}`);
    salida(`INFO  SHA ${commit}`);

    // ── Conexión y migraciones (solo la cadena web) ─────────────────────────────────────────────
    const nombre = (
      await sql<{ n: string }>`SELECT current_setting('application_name') AS n`.execute(dbWeb)
    ).rows[0]?.n;
    const nombrePropietario = (
      await sql<{ n: string }>`SELECT current_setting('application_name') AS n`.execute(db)
    ).rows[0]?.n;
    const rolWeb = (await sql<{ r: string }>`SELECT current_user AS r`.execute(dbWeb)).rows[0]?.r;
    const rolPropietario = (await sql<{ r: string }>`SELECT current_user AS r`.execute(db)).rows[0]
      ?.r;
    info(
      { salida },
      `rol de la API (DATABASE_URL): ${rolWeb}; rol del propietario (CERT_PROPIETARIO_URL): ${rolPropietario}`,
    );
    const marca = (
      await sql<{
        m: string | null;
      }>`SELECT current_setting('expedientes.base_comun', true) AS m`.execute(db)
    ).rows[0]?.m;
    const seccion = "migracion";
    const ctxBase = base;
    comprobar(
      ctxBase,
      seccion,
      `el servidor ve application_name=${APPLICATION_NAME} en la conexión de la API y en la del propietario`,
      nombre === APPLICATION_NAME && nombrePropietario === APPLICATION_NAME,
      `vale '${nombre}' y '${nombrePropietario}'`,
    );
    comprobar(
      ctxBase,
      seccion,
      "la base lleva la marca de base común (expedientes.base_comun='on')",
      marca === "on",
      `vale '${marca ?? ""}'`,
    );
    const migracion = await crearMigratorWeb(db).migrateToLatest();
    comprobar(
      ctxBase,
      seccion,
      "cadena de migraciones web aplicada (la de la réplica no se ejecuta)",
      migracion.error === undefined,
      migracion.error ? String(migracion.error) : "",
    );
    if (migracion.error) throw new Interrumpido("Fallo de migración");
    info(ctxBase, `migraciones web aplicadas ahora: ${(migracion.results ?? []).length}`);

    // ── Datos, personas y sesión ────────────────────────────────────────────────────────────────
    const datos = await elegirDatos(ctxBase);
    const antes = await instantanea(db, datos.u0);
    const password = await prepararPersonas(db, datos);
    ajenos.anexosRaiz = await crearRaizAnexos();
    app = await buildApp({
      commit,
      db: dbWeb,
      // Los anexos de la API van a una carpeta temporal propia de la ejecución (se retira al final).
      almacenAnexos: crearAlmacenAnexos({
        almacen: "fs",
        raiz: ajenos.anexosRaiz,
        maxBytes: 50 * 1024 * 1024,
      }),
      sessionSecret: randomBytes(32).toString("hex"),
      // Solo errores: cada petición no se vuelca al terminal; un fallo no fatal (último cambio, aviso a E2E) sí.
      logger: createLogger({
        serviceName: "expedientes-web-cert",
        environment: "cert",
        version: commit,
        level: "ERROR",
      }),
    });
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: CORREO_CERT, password },
    });
    const cookie = login.cookies[0];
    comprobar(
      ctxBase,
      "sesion",
      "inicio de sesión de la persona de la web (perfil Tramitación)",
      login.statusCode === 204 && !!cookie,
      `HTTP ${login.statusCode}`,
    );
    if (!cookie) throw new Interrumpido("Sin sesión");
    const ctx: Ctx = { ...base, app, cookie: `${cookie.name}=${cookie.value}`, u0: datos.u0 };
    const yo = await peticion(ctx, "GET", "/api/me");
    comprobar(
      ctx,
      "sesion",
      "la sesión es de perfil Tramitación y no es de administración",
      (yo.cuerpo as { perfil?: string; esAdmin?: boolean } | null)?.perfil === "Tramitación" &&
        (yo.cuerpo as { esAdmin?: boolean } | null)?.esAdmin === false,
      JSON.stringify(yo.cuerpo),
    );

    // ── Las operaciones ─────────────────────────────────────────────────────────────────────────
    run = {
      ...ctx,
      ajenos,
      tAut: opciones.tAut === true,
      datos,
      creados: [],
      marca: `CERT-${inicio.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
      anio: Number(hoyEnMadrid(new Date()).slice(0, 4)),
      antes,
    };
    info(run, `marca de la ejecución (título de lo que se crea): ${run.marca}`);
    if (run.tAut) info(run, "matrícula automática T-AUT-NNN: se prueba (base desechable)");
    await seccionPersonas(run);
    await seccionesDeOperaciones(run);

    // ── Identidad y lo que ya había ─────────────────────────────────────────────────────────────
    await seccionSecuencias(run);
    await seccionIntactos(run);
  } catch (error) {
    interrumpido = true;
    const mensaje = sinSecretos(
      error instanceof Error ? error.message : String(error),
      url,
      urlPropietario,
    );
    informe.total++;
    salida(`FALLA [recorrido] interrumpido — ${mensaje}`);
  } finally {
    // Limpieza por los ids capturados y comprobación final, también si el recorrido se interrumpió.
    if (run) {
      try {
        // Primero lo que hay en otras aplicaciones (impide eliminar el expediente) y la carpeta de anexos.
        try {
          await soltarDeAjenas(run);
        } catch (error) {
          informe.total++;
          salida(
            `FALLA [restos] no se pudo retirar lo escrito en otras aplicaciones — ${sinSecretos(error instanceof Error ? error.message : String(error), url, urlPropietario)}`,
          );
          interrumpido = true;
        }
        // Después los expedientes creados (hijas primero, por la API); si falla, la limpieza y la comprobación siguen.
        try {
          await borrarCreados(run);
        } catch (error) {
          informe.total++;
          salida(
            `FALLA [restos] no se pudieron borrar los expedientes creados — ${sinSecretos(error instanceof Error ? error.message : String(error), url, urlPropietario)}`,
          );
          interrumpido = true;
        }
        // La sesión sigue abierta hasta aquí porque el borrado va por la API.
        await peticion(run, "POST", "/api/auth/logout").catch(() => undefined);
        await limpiarRestos(run, run.creados);
        await comprobarSinRestos(run);
      } catch (error) {
        informe.total++;
        salida(
          `FALLA [restos] limpieza o comprobación final interrumpida — ${sinSecretos(error instanceof Error ? error.message : String(error), url, urlPropietario)}`,
        );
        interrumpido = true;
      }
    } else {
      // Sin ejecución en marcha: solo la carpeta temporal, si llegó a crearse.
      await retirarRaizAnexos(ajenos.anexosRaiz).catch(() => undefined);
    }
    await app?.close().catch(() => undefined);
    await dbWeb.destroy().catch(() => undefined);
    await db.destroy().catch(() => undefined);
  }
  salida(`INFO  franja UTC: fin ${new Date().toISOString()}`);
  salida(
    `RESULTADO ${informe.pasan}/${informe.total} comprobaciones PASAN${informe.omitidos ? ` (${informe.omitidos} omitidas)` : ""}${interrumpido ? " — recorrido interrumpido" : ""}`,
  );
  return { ...informe, interrumpido };
}
