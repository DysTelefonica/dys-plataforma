import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { type Claves, crearClaves, firmarPase } from "../tests/ayudas.js";
import { darPermisos } from "../tests/bd/permisos-rol.js";
import { CASOS } from "./casos.js";
import { abrirPuerta, type Puerta } from "./puerta.js";

export const RESULTADOS = join(import.meta.dirname, ".resultados");
export const EVIDENCIAS = join(RESULTADOS, "evidencias");
export const REGISTRO = join(RESULTADOS, "servidor.log");
export const DESPLIEGUE_UAT = "2026-12-30T10:15:00Z";

const RAIZ = join(import.meta.dirname, "..");

type App = {
  puerto: number;
  claves: Claves;
  databaseUrl: string;
  /** Folder of the documents, empty at the start. */
  anexos: string;
};

type DatosPase = { permisos?: Parameters<typeof firmarPase>[1]; cambios?: Record<string, unknown> };

async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

/** Creates a least-privilege role matching `config/permisos-rol.sql` plus the `condor` schema. */
async function comoLaWeb(databaseUrl: string): Promise<string> {
  const url = new URL(databaseUrl);
  url.username = "web_uat";
  url.password = randomUUID();
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    await cliente.query(`CREATE ROLE web_uat LOGIN PASSWORD '${url.password}'`);
    await cliente.query("GRANT USAGE ON SCHEMA condor TO web_uat");
    await cliente.query("GRANT ALL ON ALL TABLES IN SCHEMA condor TO web_uat");
    await cliente.query("GRANT ALL ON ALL SEQUENCES IN SCHEMA condor TO web_uat");
    await darPermisos("web_uat", (orden) => cliente.query(orden));
  } finally {
    await cliente.end();
  }
  return url.href;
}

/** Starts the compiled production server with ephemeral JWKS and optional database. */
async function conServidor(databaseUrl: string, usar: (app: App) => Promise<void>): Promise<void> {
  mkdirSync(EVIDENCIAS, { recursive: true });
  const claves = await crearClaves();
  const puerto = await puertoLibre();
  const registro = openSync(REGISTRO, "a");
  const conexion = databaseUrl ? await comoLaWeb(databaseUrl) : "";
  const raizAnexos = mkdtempSync(join(tmpdir(), "condor-uat-"));
  const anexos = join(raizAnexos, "ANEXOS");
  mkdirSync(anexos);
  const proceso = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: RAIZ,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(puerto),
      APP_COMMIT: "uat1234",
      APP_DESPLIEGUE: DESPLIEGUE_UAT,
      ANEXOS_ALMACEN: "fs",
      ANEXOS_FS_RAIZ: raizAnexos,
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      ...(conexion ? { DATABASE_URL: conexion } : {}),
    },
    stdio: ["ignore", registro, registro],
  });
  try {
    await expect
      .poll(
        () =>
          fetch(`http://127.0.0.1:${puerto}/api/healthz`).then(
            (r) => r.status,
            () => 0,
          ),
        { timeout: 20_000 },
      )
      .toBe(200);
    await usar({ puerto, claves, databaseUrl, anexos });
  } finally {
    proceso.kill();
    rmSync(raizAnexos, { recursive: true, force: true });
  }
}

/** Spins up a disposable PostgreSQL 16 container, migrates replica + web schemas, and seeds data. */
async function conBase(usar: (databaseUrl: string) => Promise<void>): Promise<void> {
  let adminUrl = "";
  const proyecto = {
    provide: (_clave: string, valor: string) => {
      adminUrl = valor;
    },
  } as unknown as TestProject;
  const retirar = await crearGlobalSetup({ prefijo: "condor-web-uat" })(proyecto);
  try {
    const nombreBd = "condor_uat";
    const cliente = new pg.Client({ connectionString: adminUrl });
    await cliente.connect();
    try {
      await cliente.query(`CREATE DATABASE ${nombreBd}`);
    } finally {
      await cliente.end();
    }
    const urlBd = new URL(adminUrl);
    urlBd.pathname = `/${nombreBd}`;
    const databaseUrl = urlBd.href;

    for (const guion of [["migrate.js", "--replica"], ["migrate.js"], ["seed.js"]]) {
      const [fichero = "", ...opciones] = guion;
      execFileSync(process.execPath, [join("dist", "server", fichero), ...opciones], {
        cwd: RAIZ,
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: "pipe",
      });
    }
    await usar(databaseUrl);
  } finally {
    retirar();
  }
}

type Abrir = (pase: DatosPase | "sin pase") => Promise<Puerta>;

async function conPuertas(servidor: App, usar: (abrir: Abrir) => Promise<void>): Promise<void> {
  const puertas: Puerta[] = [];
  try {
    await usar(async (datos) => {
      const puerta = await abrirPuerta(servidor.puerto, async () =>
        datos === "sin pase"
          ? undefined
          : firmarPase(servidor.claves, datos.permisos, datos.cambios),
      );
      puertas.push(puerta);
      return puerta;
    });
  } finally {
    for (const p of puertas) p.cerrar();
  }
}

export const test = base.extend<{ abrir: Abrir }, { servidor: App }>({
  servidor: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring the first argument.
    ({}, usar) => conServidor("", usar),
    { scope: "worker" },
  ],
  abrir: ({ servidor }, usar) => conPuertas(servidor, usar),
});

export const testConBase = base.extend<{ abrir: Abrir }, { servidorConBase: App }>({
  servidorConBase: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires destructuring the first argument.
    ({}, usar) => conBase((url) => conServidor(url, usar)),
    { scope: "worker", timeout: 120_000 },
  ],
  abrir: ({ servidorConBase }, usar) => conPuertas(servidorConBase, usar),
});

/** The people of `seed-datos.ts`. */
export const CALIDAD = { permisos: { EsUsuarioCalidad: true }, cambios: { sub: "900002" } };
export const ADMIN = { permisos: { EsUsuarioAdministrador: true }, cambios: { sub: "900001" } };
export const TECNICO = { permisos: { EsUsuarioTecnico: true }, cambios: { sub: "900003" } };

export async function ejecutar(databaseUrl: string, ...ordenes: string[]): Promise<void> {
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    for (const orden of ordenes) await cliente.query(orden);
  } finally {
    await cliente.end();
  }
}

export const sinDesplazamiento = async (p: Page, ancho: number) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);

export function titulo(id: string): string {
  const caso = CASOS.find((c) => c.id === id);
  if (!caso) throw new Error(`Falta ${id} en uat/casos.ts`);
  return `${id} ${caso.titulo}`;
}

export async function respuestaDeMe(
  p: Page,
  accion: () => Promise<unknown>,
): Promise<{ estado: number; cuerpo: string }> {
  const [respuesta] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === "/condor/api/me"),
    accion(),
  ]);
  return { estado: respuesta.status(), cuerpo: await respuesta.text() };
}

export async function captura(origen: Page | Locator, id: string, sufijo = ""): Promise<void> {
  await origen.screenshot({
    path: join(EVIDENCIAS, `${id}${sufijo}.webp`),
    animations: "disabled",
  });
}

export function constancia(
  id: string,
  p: Page,
  puerta: Puerta,
  me: { estado: number; cuerpo: string },
): void {
  let pase = "ninguno";
  if (puerta.enviado) {
    const datos = Buffer.from(puerta.enviado.split(".")[1] ?? "", "base64url").toString("utf8");
    const { aud, admin_general, permisos, suplantacion } = JSON.parse(datos);
    const activos = Object.keys(permisos).filter((k) => permisos[k]);
    pase = `aud ${aud}, admin_general ${admin_general}, permisos: ${activos.join(", ") || "ninguno"}${suplantacion ? `, suplantación: ${suplantacion.modo}` : ""}`;
  }
  guardarSalida(
    id,
    `Dirección: ${new URL(p.url()).pathname}\nPase: ${pase}\nGET /condor/api/me: ${me.estado} ${me.cuerpo}\n`,
  );
}

export const guardarSalida = (id: string, texto: string): void =>
  writeFileSync(join(EVIDENCIAS, `${id}.txt`), texto);
