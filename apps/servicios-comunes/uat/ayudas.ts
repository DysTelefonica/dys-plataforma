import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import type { Quien } from "./puerta.js";

export const RESULTADOS = join(import.meta.dirname, ".resultados");
export const CLI = join(import.meta.dirname, "..", "dist", "cli", "desarrollo.cjs");

export async function entrar(navegador: Browser, quien: Quien, ruta = ""): Promise<Page> {
  const contexto = await navegador.newContext({
    baseURL: process.env[`UAT_URL_${quien}`],
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const pagina = await contexto.newPage();
  await pagina.goto(`/desarrollo/${ruta}`);
  return pagina;
}

/** La captura que prueba el criterio: `id` es el del caso. */
export async function captura(origen: Page | Locator, id: string, sufijo = ""): Promise<void> {
  const carpeta = join(RESULTADOS, "capturas");
  mkdirSync(carpeta, { recursive: true });
  await origen.screenshot({ path: join(carpeta, `${id}${sufijo}.png`), animations: "disabled" });
}

/** Una consulta a la base de la UAT, para comprobar lo que queda guardado. */
export const consulta = (sql: string): string =>
  execFileSync(
    "docker",
    [
      "exec",
      process.env.UAT_CONTENEDOR ?? "",
      "psql",
      "-h",
      "127.0.0.1",
      "-U",
      "postgres",
      "-tAc",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();

/** Un PNG inventado: una pantalla sencilla con una zona marcada, del color que se pida. */
export function pantalla(color: [number, number, number], ancho = 480, alto = 270): Buffer {
  const filas: number[] = [];
  for (let y = 0; y < alto; y++) {
    filas.push(0);
    for (let x = 0; x < ancho; x++) {
      const barra = y < 36;
      const marca = x > 280 && x < 440 && y > 110 && y < 170;
      const linea = x > 30 && x < 250 && y > 70 && y % 34 < 10;
      filas.push(
        ...(barra ? [11, 31, 68] : marca ? color : linea ? [190, 200, 215] : [246, 248, 251]),
      );
    }
  }
  const trozo = (tipo: string, datos: Buffer) => {
    const cuerpo = Buffer.concat([Buffer.from(tipo, "latin1"), datos]);
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length);
    const suma = Buffer.alloc(4);
    suma.writeUInt32BE(crc32(cuerpo) >>> 0);
    return Buffer.concat([largo, cuerpo, suma]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo("IHDR", ihdr),
    trozo("IDAT", deflateSync(Buffer.from(filas))),
    trozo("IEND", Buffer.alloc(0)),
  ]);
}

/** Copia la imagen al portapapeles del navegador y pulsa Ctrl+V, como quien hace una captura y la pega. */
export async function pegar(pagina: Page, imagen: Buffer): Promise<void> {
  await pagina.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) }),
    ]);
  }, imagen.toString("base64"));
  await pagina.keyboard.press("Control+V");
}

export const columna = (pagina: Page, nombre: string): Locator =>
  pagina.getByRole("region", { name: nombre, exact: true });
export const tarjeta = (pagina: Page, titulo: string): Locator =>
  pagina.getByRole("article", { name: titulo });

export async function abrirDetalle(pagina: Page, titulo: string): Promise<Locator> {
  await tarjeta(pagina, titulo).getByRole("button", { name: titulo }).click();
  const panel = pagina.getByRole("dialog", { name: titulo });
  await expect(panel.getByText("Rondas", { exact: false }).first()).toBeVisible();
  return panel;
}

/** Ejecuta el CLI contra la puerta, como haría una IA. */
export function cli(...args: string[]): { codigo: number; salida: string } {
  try {
    const salida = execFileSync(process.execPath, [CLI, ...args], {
      encoding: "utf8",
      stdio: "pipe",
      env: {
        ...process.env,
        DESARROLLO_URL: `${process.env.UAT_URL_admin}/desarrollo`,
        DESARROLLO_CLIENT_ID: "ia-uat",
        DESARROLLO_CLIENT_SECRET: process.env.UAT_SECRETO,
      },
    });
    return { codigo: 0, salida };
  } catch (e) {
    const f = e as { status: number; stdout: string; stderr: string };
    return { codigo: f.status, salida: `${f.stdout}${f.stderr}` };
  }
}
