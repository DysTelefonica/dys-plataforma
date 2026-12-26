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
const EVIDENCIAS = join(RESULTADOS, "evidencias");

type App = { puerto: number; claves: Claves };
type DatosPase = { permisos?: Parameters<typeof firmarPase>[1]; cambios?: Record<string, unknown> };

async function puertoLibre(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "0.0.0.0", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

export const test = base.extend<
  { abrir: (pase: DatosPase | "sin pase") => Promise<Puerta> },
  { servidor: App }
>({
  /** El servidor compilado, como en producción, con claves de usar y tirar. */
  servidor: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright exige desestructurar el primer parámetro.
    async ({}, usar) => {
      mkdirSync(EVIDENCIAS, { recursive: true });
      const claves = await crearClaves();
      const puerto = await puertoLibre();
      const registro = openSync(join(RESULTADOS, "servidor.log"), "a");
      const proceso = spawn(process.execPath, ["dist/server/index.js"], {
        cwd: join(import.meta.dirname, ".."),
        env: {
          ...process.env,
          NODE_ENV: "production",
          PORT: String(puerto),
          APP_COMMIT: "uat",
          LANZADERA_JWKS: JSON.stringify(claves.jwks),
          DATABASE_URL: "",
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
    },
    { scope: "worker" },
  ],
  /** Abre una puerta que identifica a la persona con ese pase, firmado de nuevo en cada petición. */
  abrir: async ({ servidor }, usar) => {
    const puertas: Puerta[] = [];
    await usar(async (datos) => {
      const puerta = await abrirPuerta(servidor.puerto, async () =>
        datos === "sin pase"
          ? undefined
          : firmarPase(servidor.claves, datos.permisos, datos.cambios),
      );
      puertas.push(puerta);
      return puerta;
    });
    for (const p of puertas) p.cerrar();
  },
});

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

/** La captura que prueba el criterio: `id` es el del caso. */
export async function captura(origen: Page | Locator, id: string, sufijo = ""): Promise<void> {
  await origen.screenshot({ path: join(EVIDENCIAS, `${id}${sufijo}.png`), animations: "disabled" });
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
