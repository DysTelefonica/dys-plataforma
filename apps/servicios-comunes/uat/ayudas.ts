import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import type { Quien } from "./puerta.js";

export const RESULTADOS = join(import.meta.dirname, ".resultados");
export const CLI = join(import.meta.dirname, "..", "dist", "cli", "desarrollo.cjs");

/** Cómo contesta la Lanzadera a `/api/marco`: como siempre, con una página que no lo es, con un error, con algo inválido o sin contestar. */
export type ModoMarco = "contesta" | "no-esta" | "falla" | "invalido" | "lento";

export async function entrar(
  navegador: Browser,
  quien: Quien,
  ruta = "",
  marco: ModoMarco = "contesta",
): Promise<Page> {
  const contexto = await navegador.newContext({
    baseURL: process.env[`UAT_URL_${quien}`],
    permissions: ["clipboard-read", "clipboard-write"],
  });
  if (marco !== "contesta") {
    await contexto.route("**/api/marco", (r) => {
      if (marco === "lento") return; // No contesta nunca: la página se rinde pasado su plazo.
      if (marco === "no-esta")
        return r.fulfill({
          status: 404,
          contentType: "text/html",
          body: "<title>Lanzadera</title>",
        });
      if (marco === "falla") return r.fulfill({ status: 502, json: { error: "No" } });
      return r.fulfill({ json: { persona: { nombre: 1 }, aplicaciones: "no es una lista" } });
    });
  }
  const pagina = await contexto.newPage();
  await pagina.goto(`/desarrollo/${ruta}`);
  return pagina;
}

/** Un móvil de 390x844 con pantalla táctil: el dedo entra por el protocolo del navegador, no por el ratón. */
export async function entrarMovil(navegador: Browser, quien: Quien): Promise<Page> {
  const contexto = await navegador.newContext({
    baseURL: process.env[`UAT_URL_${quien}`],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  const pagina = await contexto.newPage();
  await pagina.goto("/desarrollo/");
  return pagina;
}

/** Un dedo de verdad: eventos táctiles del navegador (`Input.dispatchTouchEvent`), con sus tiempos. */
export async function dedo(pagina: Page) {
  const cdp = await pagina.context().newCDPSession(pagina);
  let x = 0;
  let y = 0;
  const enviar = (tipo: string, puntos: { x: number; y: number; id: number }[]) =>
    cdp.send("Input.dispatchTouchEvent", { type: tipo, touchPoints: puntos });
  return {
    async bajar(aX: number, aY: number) {
      [x, y] = [aX, aY];
      await enviar("touchStart", [{ x, y, id: 0 }]);
    },
    /** Camina hasta el punto en `pasos` movimientos, uno cada 16 ms. */
    async mover(aX: number, aY: number, pasos = 6) {
      const [x0, y0] = [x, y];
      for (let i = 1; i <= pasos; i++) {
        await enviar("touchMove", [
          { x: x0 + ((aX - x0) * i) / pasos, y: y0 + ((aY - y0) * i) / pasos, id: 0 },
        ]);
        await pagina.waitForTimeout(16);
      }
      [x, y] = [aX, aY];
    },
    async subir() {
      await enviar("touchEnd", []);
    },
    /** Apoya un segundo dedo sin levantar el primero. */
    async otroDedo(bX: number, bY: number) {
      await enviar("touchStart", [
        { x, y, id: 0 },
        { x: bX, y: bY, id: 1 },
      ]);
    },
    /** El sistema se queda con el gesto (una llamada, un aviso…). */
    async interrumpir() {
      await enviar("touchCancel", []);
    },
    async tocar(aX: number, aY: number) {
      await this.bajar(aX, aY);
      await pagina.waitForTimeout(60);
      await this.subir();
    },
  };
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

/** Una llamada a la API desde la página, con la identidad de quien la tiene abierta. */
export const api = (pagina: Page, metodo: "GET" | "POST" | "PUT", ruta: string, cuerpo?: object) =>
  pagina.evaluate(
    async ([m, r, c]) => {
      const res = await fetch(`/desarrollo/api${r}`, {
        method: m,
        ...(c && { headers: { "content-type": "application/json" }, body: c }),
      });
      return { estado: res.status, cuerpo: await res.json() };
    },
    [metodo, ruta, cuerpo && JSON.stringify(cuerpo)] as const,
  );

/** Sube un pantallazo a una tarea desde la página, con la identidad de quien la tiene abierta. */
export async function subirPantallazo(pagina: Page, id: number, imagen: Buffer): Promise<number> {
  const r = await pagina.evaluate(
    async ([ruta, base64]) => {
      const bytes = Uint8Array.from(atob(base64 as string), (c) => c.charCodeAt(0));
      const res = await fetch(`/desarrollo/api${ruta}`, {
        method: "POST",
        headers: { "content-type": "image/png" },
        body: bytes,
      });
      return { estado: res.status, cuerpo: await res.json() };
    },
    [`/tareas/${id}/pantallazos`, imagen.toString("base64")] as const,
  );
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
  return r.cuerpo.id;
}

/**
 * Una tarea nueva en «Para prueba», en su ronda 1; `pagina` es de administración. La da de alta `creadora` (por
 * defecto, la misma administración): solo quien la propuso, o la administración, envía su ficha.
 */
export async function crearEnPrueba(
  pagina: Page,
  titulo: string,
  creadora: Page = pagina,
): Promise<number> {
  const paso = async (ruta: string, cuerpo: object) => {
    const r = await api(pagina, "POST", ruta, cuerpo);
    expect(r.estado, `${ruta}: ${JSON.stringify(r.cuerpo)}`).toBeLessThan(300);
    return r.cuerpo;
  };
  const alta = await api(creadora, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo,
    descripcion: "Tarea preparada para la prueba.",
  });
  expect(alta.estado, JSON.stringify(alta.cuerpo)).toBe(201);
  const { id } = alta.cuerpo as { id: number };
  await paso(`/tareas/${id}/planificar`, { fechaPrevista: "2027-01-20", motivo: "Entrega" });
  await paso(`/tareas/${id}/vinculos`, { tipo: "issue", numero: 60 });
  await paso(`/tareas/${id}/vinculos`, { tipo: "pr", numero: 70 });
  await paso(`/tareas/${id}/mover`, { a: "prueba" });
  return id;
}

/** Todo lo guardado de una tarea, como texto, para comprobar que un rechazo no cambia nada. */
export const guardado = (id: number | string): string =>
  [
    ["tareas", "id"],
    ["rondas", "tarea_id"],
    ["movimientos", "tarea_id"],
    ["pantallazos", "tarea_id"],
  ]
    .map(([tabla, clave]) =>
      consulta(
        `select json_agg(t order by t::text) from desarrollo.${tabla} t where t.${clave} = ${id}`,
      ),
    )
    .join("\n");
