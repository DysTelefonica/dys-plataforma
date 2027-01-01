import { spawn } from "node:child_process";
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { type Claves, crearClaves, firmarPase } from "../tests/ayudas.js";
import { CASOS } from "./casos.js";
import { abrirPuerta, type Puerta } from "./puerta.js";

export const RESULTADOS = join(import.meta.dirname, ".resultados");
export const EVIDENCIAS = join(RESULTADOS, "evidencias");
export const REGISTRO = join(RESULTADOS, "servidor.log");
export const DESPLIEGUE_UAT = "2026-12-30T08:30:00Z";

const RAIZ = join(import.meta.dirname, "..");

type App = {
  puerto: number;
  claves: Claves;
};

type DatosPase = { permisos?: Parameters<typeof firmarPase>[1]; cambios?: Record<string, unknown> };

async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

/** Starts the compiled production server with ephemeral JWKS and APP_DESPLIEGUE set. */
async function conServidor(
  entorno: Record<string, string>,
  usar: (app: App) => Promise<void>,
): Promise<void> {
  mkdirSync(EVIDENCIAS, { recursive: true });
  const claves = await crearClaves();
  const puerto = await puertoLibre();
  const registro = openSync(REGISTRO, "a");
  const proceso = spawn(process.execPath, ["dist/server/index.js"], {
    cwd: RAIZ,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(puerto),
      APP_COMMIT: "uat1234",
      APP_DESPLIEGUE: DESPLIEGUE_UAT,
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      ...entorno,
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
    await usar({ puerto, claves });
  } finally {
    proceso.kill();
  }
}

type Abrir = (pase: DatosPase | "sin pase") => Promise<Puerta>;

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
  { abrir: Abrir },
  { servidor: App; entorno: Record<string, string> }
>({
  /** Extra variables for the server; a file sets them with `test.use`. */
  entorno: [{}, { option: true, scope: "worker" }],
  servidor: [({ entorno }, usar) => conServidor(entorno, usar), { scope: "worker" }],
  abrir: ({ servidor }, usar) => conPuertas(servidor, usar),
});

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
    p.waitForResponse((r) => new URL(r.url()).pathname === "/hps/api/me"),
    accion(),
  ]);
  return { estado: respuesta.status(), cuerpo: await respuesta.text() };
}

export async function captura(origen: Page | Locator, id: string, sufijo = ""): Promise<void> {
  await origen.screenshot({ path: join(EVIDENCIAS, `${id}${sufijo}.png`), animations: "disabled" });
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
    `Dirección: ${new URL(p.url()).pathname}\nPase: ${pase}\nGET /hps/api/me: ${me.estado} ${me.cuerpo}\n`,
  );
}

export const guardarSalida = (id: string, texto: string): void =>
  writeFileSync(join(EVIDENCIAS, `${id}.txt`), texto);
