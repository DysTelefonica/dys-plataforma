import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { PARTES } from "./partes";

/*
 * Prepara un entorno limpio y desechable para el UAT: un postgres:16 en un puerto aleatorio, las
 * migraciones, la semilla sintética (`ALLOW_DEV_SEED=1`, con contraseñas aleatorias de esta ejecución),
 * `uat/datos/preparacion-ficha.sql` y la aplicación compilada. Al terminar retira el contenedor.
 * `UAT_OMITIR_BUILD=1` reutiliza `dist/` si ya está compilado. La aplicación lleva `E2E_CARPETA_ENTRADA`
 * apuntando a una carpeta temporal propia (`UAT_CARPETA_E2E`), nunca a una carpeta real de E2E: allí
 * entrega Enlazar a E2E el JSON de la familia. Los anexos van a otra carpeta temporal propia
 * (`UAT_CARPETA_ANEXOS`, `ANEXOS_ALMACEN=fs`) con los ficheros de los anexos sembrados por `preparacion-ficha.sql` (P4).
 */

const RAIZ = join(import.meta.dirname, "..");

/** Los ficheros de los anexos sembrados en `uat/datos/preparacion-ficha.sql` (P4): expediente → nombre → contenido sintético. */
const ANEXOS_SEMBRADOS: [number, string, string][] = [
  [21, "Acta de recepción.pdf", "Acta de recepción (contenido sintético)"],
  [22, "Plano.pdf", "Plano (contenido sintético)"],
  [23, "Informe año ñandú.pdf", "Informe con tildes (contenido sintético)"],
  [24, "para-eliminar.txt", "Para eliminar (contenido sintético)"],
  [24, "conservar.pdf", "Para conservar (contenido sintético)"],
  [25, "heredado.dwx", "Anexo heredado con otra extensión (contenido sintético)"],
];
const RESULTADOS = join(import.meta.dirname, ".resultados");
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" });
const node = (...args: string[]) => ({ file: process.execPath, args });

async function puertoLibre(): Promise<number> {
  return await new Promise((resolver, rechazar) => {
    const s = createServer();
    s.once("error", rechazar);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolver(port));
    });
  });
}

async function esperar(comprobar: () => Promise<boolean>, que: string, segundos: number) {
  for (let i = 0; i < segundos * 2; i++) {
    if (await comprobar().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${que} no respondió en ${segundos} s`);
}

export default async function setup(): Promise<() => Promise<void>> {
  mkdirSync(RESULTADOS, { recursive: true });
  const contenedor = `expedientes-web-uat-${randomBytes(4).toString("hex")}`;
  let app: ChildProcess | undefined;
  // Todas las contraseñas de la ejecución son aleatorias y se pierden al terminar.
  const claveBd = randomBytes(16).toString("hex");
  const passwordUat = randomBytes(18).toString("base64url");
  const passwordUatAdmin = randomBytes(18).toString("base64url");
  const carpetaE2e = mkdtempSync(join(tmpdir(), "expedientes-web-uat-e2e-"));
  const carpetaAnexos = mkdtempSync(join(tmpdir(), "expedientes-web-uat-anexos-"));
  for (const [id, nombre, contenido] of ANEXOS_SEMBRADOS) {
    const dir = join(carpetaAnexos, "ANEXOS", String(id).padStart(5, "0"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, nombre), contenido);
  }

  const retirar = async () => {
    if (app && app.exitCode === null) {
      app.kill();
      await new Promise((r) => setTimeout(r, 500));
    }
    try {
      // `-v`: sin él queda huérfano el volumen anónimo de postgres:16.
      docker("rm", "-f", "-v", contenedor);
    } catch {
      // ya retirado
    }
    rmSync(carpetaE2e, { recursive: true, force: true });
    rmSync(carpetaAnexos, { recursive: true, force: true });
  };

  try {
    docker(
      ...["run", "-d", "--rm", "--name", contenedor],
      ...["-e", `POSTGRES_PASSWORD=${claveBd}`, "-e", "POSTGRES_DB=expedientes"],
      ...["-p", "127.0.0.1::5432"],
      // Mismo locale que el ensayo (ICU es-ES), fijado en initdb.
      ...["-e", "POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=es-ES", "postgres:16"],
      ...["-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"],
    );
    const puertoBd = docker("port", contenedor, "5432/tcp").trim().split("\n")[0]?.split(":").pop();
    const databaseUrl = `postgres://postgres:${claveBd}@127.0.0.1:${puertoBd}/expedientes`;
    await esperar(
      async () => {
        const c = new pg.Client({ connectionString: databaseUrl });
        try {
          await c.connect();
          await c.query("SELECT 1");
          return true;
        } finally {
          await c.end().catch(() => {});
        }
      },
      "PostgreSQL",
      60,
    );

    const entorno = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: randomBytes(32).toString("hex"),
      ALLOW_DEV_SEED: "1",
    };
    const tsx = join(RAIZ, "node_modules", "tsx", "dist", "cli.mjs");
    for (const [guion, ...extra] of [["migrate.ts", "--replica"], ["seed.ts"]] as const) {
      const { file, args } = node(tsx, join("src", "server", guion), ...extra);
      // Las contraseñas solo las necesita la siembra, no la aplicación ni la compilación.
      const env = { ...entorno, SEED_PASSWORD: passwordUat, SEED_ADMIN_PASSWORD: passwordUatAdmin };
      execFileSync(file, args, { cwd: RAIZ, env, stdio: "inherit" });
    }

    // Preparación de las partes de ámbito global (las de ámbito `suite` las aplican sus suites).
    const cliente = new pg.Client({ connectionString: databaseUrl });
    await cliente.connect();
    try {
      for (const { archivo } of PARTES.map((p) => p.preparacion).filter(
        (p) => p.ambito === "global",
      )) {
        const rutaSql = join(RAIZ, "uat", "datos", archivo);
        if (existsSync(rutaSql)) await cliente.query(readFileSync(rutaSql, "utf8"));
      }
    } finally {
      await cliente.end();
    }

    if (process.env.UAT_OMITIR_BUILD !== "1") {
      // Sin puerta delante: la web cuelga de la raíz.
      const env = { ...entorno, BASE_WEB: "/" };
      execFileSync("pnpm", ["build"], { cwd: RAIZ, env, stdio: "inherit", shell: true });
    }

    const puerto = await puertoLibre();
    const registro = createWriteStream(join(RESULTADOS, "app.log"));
    app = spawn(process.execPath, [join("dist", "server", "index.js")], {
      cwd: RAIZ,
      env: {
        ...entorno,
        // Entrada provisional: solo existe en development y test.
        NODE_ENV: "development",
        PORT: String(puerto),
        APP_COMMIT: "uat",
        E2E_CARPETA_ENTRADA: carpetaE2e,
        ANEXOS_ALMACEN: "fs",
        ANEXOS_FS_RAIZ: carpetaAnexos,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    app.stdout?.pipe(registro);
    app.stderr?.pipe(registro);
    const url = `http://127.0.0.1:${puerto}`;
    await esperar(async () => (await fetch(`${url}/api/healthz`)).ok, "La aplicación", 60);

    process.env.UAT_CONTENEDOR = contenedor;
    process.env.UAT_BASE_URL = url;
    process.env.UAT_PASSWORD = passwordUat;
    process.env.UAT_PASSWORD_ADMIN = passwordUatAdmin;
    process.env.UAT_DATABASE_URL = databaseUrl;
    process.env.UAT_CARPETA_E2E = carpetaE2e;
    process.env.UAT_CARPETA_ANEXOS = carpetaAnexos;
    process.env.UAT_APP_LOG = join(RESULTADOS, "app.log");
  } catch (e) {
    await retirar();
    throw e;
  }
  return retirar;
}
