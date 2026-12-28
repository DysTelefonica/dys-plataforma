import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generarPanel, jsonIncrustable } from "../src/cli/panel.js";
import { SCRIPT_PANEL } from "../src/cli/panel-cliente.js";
import type { Database } from "../src/server/db.js";
import { type Informe, informeSchema } from "../src/shared/informe.js";
import { abrirBancoCli, type BancoCli, sembrarMundo, VARIABLES_UI } from "./cli-ayudas.js";
import { atajos, crearBaseDeDatos } from "./tablero-ayudas.js";

const PELIGROSOS = [
  "</script><img src=x onerror=alert(1)>",
  '"><script>alert(1)</script>',
  "<!-- comentario -->",
  "línea\u2028separada\u2029aquí",
  "&amp; <b>negrita</b> & 'comillas' \"dobles\"",
];

let bd: BdTemporal<Kysely<Database>>;
let a: BancoCli;
let todo: { id: string; secreto: string };

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  a = await abrirBancoCli(bd);
  todo = await a.cliente("ia-todo", ["leer", "actualizar", "administrar"]);
  await sembrarMundo(a);
});
afterAll(async () => {
  await a.cerrarCli();
  await bd.cerrar();
});

const leerPanel = (nombre: string) => readFileSync(join(a.carpeta, nombre), "utf8");
const abrirDatos = (html: string): { informe: Informe; secciones: string[] } => {
  const m = /<script type="application\/json" id="datos">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(m?.[1] ?? "null");
};

describe("panel: los textos de las tareas se incrustan como datos", () => {
  it("jsonIncrustable no deja `<`, `>`, `&` ni separadores de línea sin escapar y se lee igual", () => {
    for (const texto of PELIGROSOS) {
      const js = jsonIncrustable({ texto });
      expect(js).not.toMatch(/[<>&\u2028\u2029]/);
      expect(JSON.parse(js)).toEqual({ texto });
    }
  });

  it("un panel de tareas con etiquetas, </script> y U+2028 en el título conserva los datos y no abre ningún HTML", async () => {
    const ay = atajos(a.banco);
    for (const titulo of PELIGROSOS) {
      await ay.alta("admin", { titulo, descripcion: "Texto.", solicitantes: ["Persona Prueba01"] });
    }
    const r = await a.cli(
      ["panel", "--salida", "peligros.html", "--titulo", "Panel </title><script>alert(1)</script>"],
      todo,
    );
    expect(r.codigo).toBe(0);
    const html = leerPanel("peligros.html");
    // Solo hay dos <script>: el de los datos y el del programa; el título con etiquetas salió escapado.
    expect(html.match(/<script/g)).toHaveLength(2);
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>negrita</b>");
    expect(html).toContain(
      "<title>Panel &#60;/title&#62;&#60;script&#62;alert(1)&#60;/script&#62;</title>",
    );
    expect(html).not.toMatch(/[\u2028\u2029]/);
    const titulos = abrirDatos(html).informe.loQueFalta.propuestas.map((t) => t.titulo);
    for (const t of PELIGROSOS) expect(titulos).toContain(t);
  });
});

describe("panel: lo que lleva y lo que no", () => {
  it("es un solo fichero sin nada de fuera: sin recursos externos y con una CSP restrictiva por huella", async () => {
    const r = await a.cli(["panel", "--salida", "reunion.html"], todo);
    expect(r.codigo).toBe(0);
    const html = leerPanel("reunion.html");
    // Se mira todo menos los datos de las tareas, que pueden contener cualquier texto.
    const sinDatos = html.replace(
      /<script type="application\/json" id="datos">[\s\S]*?<\/script>/,
      "",
    );
    expect(sinDatos).not.toMatch(/\s(src|href|action|srcset|poster|data)\s*=/i);
    expect(sinDatos).not.toMatch(/url\(|@import|<link|<iframe|<img|<object|<embed|<form/i);
    expect(SCRIPT_PANEL).not.toMatch(
      /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|import\(|eval\(|new Function|innerHTML|outerHTML|insertAdjacentHTML|document\.write/,
    );
    const csp = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
    const huella = createHash("sha256").update(SCRIPT_PANEL, "utf8").digest("base64");
    expect(csp).toContain(`script-src 'sha256-${huella}'`);
    expect(html).toContain(`<script>${SCRIPT_PANEL}</script>`);
    const estilos = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
    const huellaEstilos = createHash("sha256").update(estilos, "utf8").digest("base64");
    expect(csp).toContain(`style-src 'sha256-${huellaEstilos}'`);
    expect(estilos.startsWith(VARIABLES_UI)).toBe(true);
    expect(estilos).toContain("@media print");
  });

  it("no lleva token, secreto, dirección del servicio ni cabeceras; avisa de que son datos internos", async () => {
    const r = await a.cli(["panel", "--salida", "limpio.html"], todo);
    const html = leerPanel("limpio.html");
    for (const prohibido of [todo.secreto, todo.id, a.url, "127.0.0.1", "Bearer", "access_token"]) {
      expect(html, prohibido).not.toContain(prohibido);
    }
    expect(html).toContain(
      "Este fichero contiene datos internos de la empresa. No lo subas a un repositorio",
    );
    expect(r.out).toContain("AVISO: Este fichero contiene datos internos");
    expect(r.out).toContain(
      "Secciones: resumen, hecho, encurso, falta, retrasadas, evolucion, aplicaciones.",
    );
  });

  it("lleva la fecha y la hora de la foto, y las mismas cifras que el informe de la API", async () => {
    await a.cli(
      ["panel", "--salida", "cifras.html", "--desde", "2026-12-01", "--hasta", "2026-12-15"],
      todo,
    );
    const html = leerPanel("cifras.html");
    expect(html).toContain(
      '<time datetime="2026-12-15T10:00:00.000Z">15 de diciembre de 2026, 11:00 (hora de Madrid)</time>',
    );
    const salida = await a.cli(
      ["informe", "--json", "--desde", "2026-12-01", "--hasta", "2026-12-15"],
      todo,
    );
    const api = informeSchema.parse(JSON.parse(salida.out));
    const dentro = abrirDatos(html).informe;
    expect(dentro).toEqual(api);
    expect(dentro.resumen.hechas).toBe(1);
  });

  it("issues y PR solo con --trazabilidad; nombres solo con --nombres; pantallazos y comentarios nunca", async () => {
    await a.cli(["comentar", "6", "--texto", "COMENTARIO-INTERNO"], todo);
    await a.cli(["adjuntar", "6", "--pantallazo", "pantalla1.png"], todo);
    await a.cli(["panel", "--salida", "p1.html"], todo);
    const sin = leerPanel("p1.html");
    expect(sin).not.toContain("repo-alfa");
    expect(sin).not.toContain("Persona Prueba0");
    expect(abrirDatos(sin).secciones).not.toContain("personas");
    await a.cli(["panel", "--salida", "p2.html", "--trazabilidad", "--nombres"], todo);
    const con = leerPanel("p2.html");
    expect(con).toContain("org-ejemplo/repo-alfa");
    expect(con).toContain("Persona Prueba01");
    expect(abrirDatos(con).secciones.at(-1)).toBe("personas");
    for (const html of [sin, con]) {
      expect(html).not.toContain("COMENTARIO-INTERNO");
      expect(html).not.toMatch(/image\/png|pantallazo/i);
    }
  });

  it("--titulo, --secciones (lista y orden) y --config se combinan; la opción manda sobre el fichero", async () => {
    await writeFile(
      join(a.carpeta, "panel.json"),
      JSON.stringify({
        titulo: "Desde el fichero",
        aplicacion: ["beta"],
        secciones: ["retrasadas", "resumen"],
      }),
    );
    const r = await a.cli(
      ["panel", "--salida", "cfg.html", "--config", "panel.json", "--titulo", "Desde la opción"],
      todo,
    );
    expect(r.codigo).toBe(0);
    const html = leerPanel("cfg.html");
    expect(html).toContain("<title>Desde la opción</title>");
    expect(abrirDatos(html).secciones).toEqual(["retrasadas", "resumen"]);
    expect(abrirDatos(html).informe.aplicaciones.map((x) => x.clave)).toEqual(["beta"]);
    const mala = await a.cli(
      ["panel", "--salida", "x.html", "--secciones", "resumen,grafcos"],
      todo,
    );
    expect(mala.codigo).toBe(2);
    expect(mala.err).toContain("La sección «grafcos» no existe.");
    expect(mala.err).toContain("Las secciones son:");
    await writeFile(join(a.carpeta, "mal.json"), JSON.stringify({ titulo: "x", sorpresa: 1 }));
    expect(
      (await a.cli(["panel", "--salida", "x.html", "--config", "mal.json"], todo)).codigo,
    ).toBe(2);
  });

  it("el mismo informe da el mismo HTML", () => {
    const informe = informeSchema.parse({
      version: 1,
      generadoEn: "2026-12-15T10:00:00.000Z",
      hoy: "2026-12-15",
      periodo: { desde: "2026-12-01", hasta: "2026-12-15" },
      aplicaciones: [],
      nombresIncluidos: false,
      trazabilidadIncluida: false,
      resumen: {
        hechas: 0,
        hechasSinFicha: 0,
        enCurso: 0,
        planificadas: 0,
        propuestas: 0,
        retrasadas: 0,
        total: 0,
        descartadas: 0,
        creadas: 0,
        sinAsignar: 0,
      },
      hecho: [],
      enCurso: [],
      loQueFalta: { planificadas: [], propuestas: [] },
      retrasadas: [],
      semanas: [],
      porAplicacion: [],
      porSolicitante: null,
      porResolutor: null,
    });
    const o = { titulo: "T", secciones: ["resumen"] as const, variablesCss: ":root{}" };
    expect(generarPanel(informe, o)).toBe(generarPanel(informe, o));
  });
});
