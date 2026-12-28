import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inventado } from "../tests/catalogo-inventado.js";
import { abrirPuerta, crearClaves, PERSONAS, type Quien } from "./puerta.js";

const RAIZ = join(import.meta.dirname, "..");
const RESULTADOS = join(import.meta.dirname, ".resultados");
const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

async function esperar(que: string, prueba: () => Promise<boolean>, segundos = 60): Promise<void> {
  const fin = Date.now() + segundos * 1000;
  while (Date.now() < fin) {
    if (await prueba().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${que} no respondió en ${segundos} s`);
}

export default async function preparar(): Promise<() => Promise<void>> {
  rmSync(RESULTADOS, { recursive: true, force: true });
  mkdirSync(join(RESULTADOS, "capturas"), { recursive: true });
  const contenedor = `servicios-comunes-uat-${randomBytes(4).toString("hex")}`;
  const almacen = mkdtempSync(join(tmpdir(), "uat-tablero-"));
  const catalogos = mkdtempSync(join(tmpdir(), "uat-catalogo-"));
  const [modelo] = inventado("inventario").funciones;
  const funciones = Array.from({ length: 30 }, (_, i) => {
    const n = String(i + 1).padStart(3, "0");
    return { ...modelo, id: `INV-${n}`, nombre: `Función ${n}` };
  });
  writeFileSync(
    join(catalogos, "inventario.json"),
    JSON.stringify({ ...inventado("inventario"), nombre: "Inventario", funciones }),
  );
  let app: ChildProcess | undefined;
  const cerrar: (() => void)[] = [];
  const retirar = async () => {
    for (const c of cerrar) c();
    app?.kill();
    try {
      docker("rm", "-f", "-v", contenedor);
    } catch {
      // ya retirado
    }
    rmSync(almacen, { recursive: true, force: true });
    rmSync(catalogos, { recursive: true, force: true });
  };
  try {
    // La aplicación evaluada: su healthz dice qué versión está desplegada.
    const evaluada = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", commit: "uat-1" }));
    });
    await new Promise<void>((r) => evaluada.listen(0, "127.0.0.1", r));
    cerrar.push(() => evaluada.close());
    const healthz = `http://127.0.0.1:${(evaluada.address() as AddressInfo).port}/api/healthz`;

    docker(
      ...["run", "-d", "--rm", "--name", contenedor, "-p", "127.0.0.1::5432"],
      ...["-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:16"],
    );
    const puertoBd = docker("port", contenedor, "5432/tcp").split("\n")[0]?.split(":").pop();
    await esperar(
      "PostgreSQL",
      async () =>
        docker(
          "exec",
          contenedor,
          "psql",
          "-h",
          "127.0.0.1",
          "-U",
          "postgres",
          "-tAc",
          "select 1",
        ) === "1",
    );

    const claves = await crearClaves();
    const libre = createServer();
    await new Promise<void>((r) => libre.listen(0, "127.0.0.1", r));
    const puerto = (libre.address() as AddressInfo).port;
    await new Promise((r) => libre.close(r));
    const aplicacion = (clave: string, nombre: string) => ({
      clave,
      nombre,
      permisoTramitador: "EsUsuarioAdministrador",
      repositorio: `ejemplo/${clave}`,
      // «Inventario» no dice qué versión tiene desplegada: su paso a prueba lo echa en falta.
      ...(clave !== "inventario" && { healthz }),
    });
    const entorno = {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(puerto),
      APP_COMMIT: "uat",
      DATABASE_URL: `postgres://postgres@127.0.0.1:${puertoBd}/postgres`,
      ALMACEN_DIR: almacen,
      LANZADERA_JWKS: claves.jwks,
      SUPLANTACION_PERMITIDA: "1",
      DESARROLLO_JWT_SECRET: randomBytes(32).toString("hex"),
      APLICACIONES: JSON.stringify([
        aplicacion("licencias", "Licencias"),
        aplicacion("inventario", "Inventario"),
      ]),
      UAT_CATALOGOS: catalogos,
    };
    const node = (...args: string[]) =>
      execFileSync(process.execPath, args, { cwd: RAIZ, env: entorno, encoding: "utf8" });
    node("dist/server/migrate.js");
    const alta = node(
      "dist/server/clientes-cli.js",
      "alta",
      "ia-uat",
      "IA de prueba",
      "--alcances",
      "leer,actualizar",
    );
    const registro = openSync(join(RESULTADOS, "app.log"), "w");
    app = spawn(process.execPath, ["uat/servidor.mjs"], {
      cwd: RAIZ,
      env: entorno,
      stdio: ["ignore", registro, registro],
    });
    await esperar(
      "La aplicación",
      async () => (await fetch(`http://127.0.0.1:${puerto}/api/healthz`)).ok,
    );
    for (const quien of Object.keys(PERSONAS) as Quien[]) {
      const p = await abrirPuerta(quien, puerto, claves.privateKey);
      cerrar.push(p.cerrar);
      process.env[`UAT_URL_${quien}`] = `http://127.0.0.1:${p.puerto}`;
    }
    process.env.UAT_SECRETO = /[A-Za-z0-9_-]{40,}/.exec(alta)?.[0] ?? "";
    process.env.UAT_CONTENEDOR = contenedor;
  } catch (e) {
    await retirar();
    throw e;
  }
  return retirar;
}
