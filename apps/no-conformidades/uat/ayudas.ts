import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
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
import { plantillaDePrueba } from "../tests/docx.js";
import { CASOS } from "./casos.js";
import { abrirPuerta, type Puerta } from "./puerta.js";

export const RESULTADOS = join(import.meta.dirname, ".resultados");
const EVIDENCIAS = join(RESULTADOS, "evidencias");

const RAIZ = join(import.meta.dirname, "..");
/** Donde escribe el servidor. */
export const REGISTRO = join(RESULTADOS, "servidor.log");

type App = {
  puerto: number;
  claves: Claves;
  databaseUrl: string;
  /** La carpeta de los documentos, solo suya: el servidor escribe y borra en ella. */
  anexos: string;
};
type DatosPase = { permisos?: Parameters<typeof firmarPase>[1]; cambios?: Record<string, unknown> };

async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "0.0.0.0", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

/** El servidor compilado, como en producción, con claves de usar y tirar. Sin `databaseUrl`, sin base de datos. */
async function conServidor(
  databaseUrl: string,
  usar: (app: App) => Promise<void>,
  ajustes: Record<string, string> = {},
): Promise<void> {
  mkdirSync(EVIDENCIAS, { recursive: true });
  const claves = await crearClaves();
  const puerto = await puertoLibre();
  const registro = openSync(REGISTRO, "a");
  // Solo está el fichero de un documento de la semilla: los demás faltan.
  const anexos = mkdtempSync(join(tmpdir(), "nc-anexos-"));
  writeFileSync(join(anexos, "NC0004_01.pdf"), "Fichero inventado");
  // El de la tarea 1 de la NC 1 de la auditoría interna de la semilla, que empezó hace 200 días.
  const anio = new Date(Date.now() - 200 * 86_400_000).getFullYear();
  const deTarea = join(anexos, "auditorias", `${anio}_Interna`, "NC01", "AR01");
  mkdirSync(deTarea, { recursive: true });
  writeFileSync(join(deTarea, "AR01_01.pdf"), "Fichero inventado de auditoría");
  writeFileSync(join(anexos, "auditorias", `${anio}_Interna`, "AU_01.pdf"), "De la auditoría");
  // Lo que dejaría una caída a mitad de una subida: al arrancar se quita el de hace dos días, no el de ahora.
  const [viejo, reciente] = [0, 1].map(() => join(anexos, `.${randomUUID()}.tmp`)) as [
    string,
    string,
  ];
  for (const temporal of [viejo, reciente]) writeFileSync(temporal, "A medias");
  const anteayer = new Date(Date.now() - 2 * 86_400_000);
  utimesSync(viejo, anteayer, anteayer);
  const plantillas = join(anexos, "plantillas");
  mkdirSync(plantillas);
  for (const nombre of ["Plantilla_InformeNC", "Plantilla_InformeNCAuditoria"]) {
    writeFileSync(join(plantillas, `${nombre}.docx`), await plantillaDePrueba(nombre));
  }
  const conexion = databaseUrl && (await comoLaWeb(databaseUrl));
  const proceso = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: RAIZ,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(puerto),
      APP_COMMIT: "uat",
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      DATABASE_URL: conexion,
      CORREO_DESTINATARIOS: "reales",
      PLANTILLAS_FS_RAIZ: plantillas,
      ...ajustes,
      ANEXOS_FS_RAIZ: anexos,
      ANEXOS_AUDITORIAS_FS_RAIZ: join(anexos, "auditorias"),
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
    await expect.poll(() => [viejo, reciente].map(existsSync)).toEqual([false, true]);
    await usar({ puerto, claves, databaseUrl, anexos });
  } finally {
    proceso.kill();
    rmSync(anexos, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** La misma base, como entra la web: con un rol que solo tiene los permisos de config/permisos-rol.sql y su esquema. */
async function comoLaWeb(databaseUrl: string): Promise<string> {
  const url = new URL(databaseUrl);
  url.username = "web_uat";
  url.password = randomUUID();
  const cliente = new pg.Client({ connectionString: databaseUrl });
  await cliente.connect();
  try {
    await cliente.query(`CREATE ROLE web_uat LOGIN PASSWORD '${url.password}'`);
    await cliente.query("GRANT USAGE ON SCHEMA noconformidades TO web_uat");
    await cliente.query("GRANT ALL ON ALL TABLES IN SCHEMA noconformidades TO web_uat");
    await darPermisos("web_uat", (orden) => cliente.query(orden));
  } finally {
    await cliente.end();
  }
  return url.href;
}

/** Un postgres:16 desechable, el mismo de las pruebas, con la réplica y la semilla. */
async function conBase(usar: (databaseUrl: string) => Promise<void>): Promise<void> {
  let url = "";
  const proyecto = {
    provide: (_clave: string, valor: string) => {
      url = valor;
    },
  } as unknown as TestProject;
  const retirar = await crearGlobalSetup({ prefijo: "no-conformidades-web-uat" })(proyecto);
  try {
    for (const guion of [["migrate.ts", "--replica"], ["seed.ts"]]) {
      const [fichero = "", ...opciones] = guion;
      execFileSync(
        process.execPath,
        ["--import", "tsx", join("src", "server", fichero), ...opciones],
        { cwd: RAIZ, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" },
      );
    }
    await usar(url);
  } finally {
    retirar();
  }
}

type Abrir = (pase: DatosPase | "sin pase") => Promise<Puerta>;

/** Da una función que abre una puerta para ese pase, firmado de nuevo en cada petición. */
async function conPuertas(servidor: App, usar: (abrir: Abrir) => Promise<void>): Promise<void> {
  const puertas: Puerta[] = [];
  await usar(async (datos) => {
    const puerta = await abrirPuerta(servidor.puerto, async () =>
      datos === "sin pase" ? undefined : firmarPase(servidor.claves, datos.permisos, datos.cambios),
    );
    puertas.push(puerta);
    return puerta;
  });
  for (const p of puertas) p.cerrar();
}

export const test = base.extend<
  { abrir: Abrir; abrirConBase: Abrir },
  { servidor: App; servidorConBase: App }
>({
  servidor: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright exige desestructurar el primer parámetro.
    ({}, usar) => conServidor("", usar),
    { scope: "worker" },
  ],
  servidorConBase: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright exige desestructurar el primer parámetro.
    ({}, usar) => conBase((url) => conServidor(url, usar)),
    // La primera vez hay que esperar a PostgreSQL.
    { scope: "worker", timeout: 120_000 },
  ],
  abrir: ({ servidor }, usar) => conPuertas(servidor, usar),
  abrirConBase: ({ servidorConBase }, usar) => conPuertas(servidorConBase, usar),
});

/** Cambia datos por debajo, para dejar una no conformidad como las antiguas. */
type EnLaBase = (texto: string, valores?: unknown[]) => Promise<Record<string, unknown>[]>;

/** Para los casos que escriben: su propia base y su propia carpeta de documentos, que los demás no ven. Con otra, Playwright cambia de proceso. */
export const conBasePropia = (ajustes: Record<string, string> = {}) =>
  test.extend<{ enLaBase: EnLaBase }, { servidorConBase: App }>({
    servidorConBase: [
      // biome-ignore lint/correctness/noEmptyPattern: Playwright exige desestructurar el primer parámetro.
      ({}, usar) => conBase((url) => conServidor(url, usar, ajustes)),
      { scope: "worker", timeout: 120_000 },
    ],
    enLaBase: ({ servidorConBase }, usar) =>
      usar(async (texto, valores) => {
        const cliente = new pg.Client({ connectionString: servidorConBase.databaseUrl });
        await cliente.connect();
        try {
          return (await cliente.query(texto, valores)).rows;
        } finally {
          await cliente.end();
        }
      }),
  });
export const testQueEscribe = conBasePropia();
/** Los de la ficha, que cambian las no conformidades de la semilla. */
export const testDeFicha = conBasePropia();

/** El título de una prueba, a partir de su caso. */
export function titulo(id: string): string {
  const caso = CASOS.find((c) => c.id === id);
  if (!caso) throw new Error(`Falta ${id} en uat/datos`);
  return `${id} ${caso.titulo}`;
}

/** Hace algo que pide `/api/me` y devuelve qué ha contestado, además de lo que se vea en la página. */
export async function respuestaDeMe(
  p: Page,
  accion: () => Promise<unknown>,
): Promise<{ estado: number; cuerpo: string }> {
  const [respuesta] = await Promise.all([
    p.waitForResponse((r) => new URL(r.url()).pathname === "/nc/api/me"),
    accion(),
  ]);
  return { estado: respuesta.status(), cuerpo: await respuesta.text() };
}

/**
 * Pulsa la pestaña, si se da, elige la última opción de cada filtro y pulsa el enlace, si se da, todo en la misma tarea
 * del navegador: la pantalla no se repinta entre un cambio y el siguiente. Devuelve lo elegido.
 */
export const elegirSinRepintar = (p: Page, filtros: string[], pestana?: string, enlace?: string) =>
  p.evaluate(
    ([claves, nombre, pulsado]) => {
      if (nombre) {
        const pestanas = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
        pestanas.find((x) => x.textContent?.startsWith(nombre))?.click();
      }
      const elegidos = claves.map((clave) => {
        const lista = document.getElementById(`f-${clave}`) as HTMLSelectElement;
        lista.selectedIndex = lista.length - 1;
        const { value } = lista;
        lista.dispatchEvent(new Event("change", { bubbles: true }));
        return value;
      });
      if (pulsado) [...document.links].find((x) => x.textContent === pulsado)?.click();
      return elegidos;
    },
    [filtros, pestana, enlace] as const,
  );

/** Un parámetro de la dirección que se ve. */
export const enDireccion = (p: Page, clave: string) => new URL(p.url()).searchParams.get(clave);

/** La captura que prueba el criterio: `id` es el del caso. */
export async function captura(origen: Page | Locator, id: string, sufijo = ""): Promise<void> {
  await origen.screenshot({
    path: join(EVIDENCIAS, `${id}${sufijo}.webp`),
    quality: 80,
    animations: "disabled",
  });
}

/**
 * Lo que la captura no enseña y distingue el caso: la dirección, lo que decía el pase que envió la puerta (sin el pase)
 * y la respuesta de la API.
 */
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
    `Dirección: ${new URL(p.url()).pathname}\nPase: ${pase}\nGET /nc/api/me: ${me.estado} ${me.cuerpo}\n`,
  );
}

/** La salida guardada de un caso `desarrollo`. */
export const guardarSalida = (id: string, texto: string): void =>
  writeFileSync(join(EVIDENCIAS, `${id}.txt`), texto);
