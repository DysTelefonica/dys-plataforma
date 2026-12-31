#!/usr/bin/env node
/*
 * Genera el informe HTML de una ejecución de la UAT: uat/.resultados/ejecucion-<fecha>.html.
 *
 * Une los casos (`casos-<parte>.json`), el resultado de cada caso y sus evidencias de
 * `uat/.resultados/evidencias/`. Las capturas se enlazan con rutas relativas (no se incrustan): el informe
 * pesa unos KB y se abre desde la carpeta uat/.resultados/.
 *
 * Uso:
 *   node uat/datos/generar-informe.mjs [--parte ficha | --parte busqueda-tecnica,informe-tarea,informes-excel]
 *     [--casos uat/datos/casos-ficha.json]
 *     [--resultados uat/.resultados/casos-resultado.json] [--md <ruta>/ejecucion-<fecha>.md]
 *     [--fecha AAAA-MM-DD] [--salida uat/.resultados/ejecucion-<fecha>.html]
 *
 * El resultado de cada caso sale de `--resultados` (lo escribe `pnpm uat` al terminar) o, si no se
 * indica, de la tabla del informe `--md`. Las observaciones salen siempre del `.md`, si existe.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR_DATOS = path.dirname(fileURLToPath(import.meta.url));
/** Informes y evidencias se escriben en uat/.resultados (no versionado); los casos y el registro de partes viven en uat/datos y uat. */
const DIR_UAT = path.join(DIR_DATOS, "..", ".resultados");
/** Partes certificables: registro único `uat/partes.json`. */
const PARTES = JSON.parse(fs.readFileSync(path.join(DIR_DATOS, "..", "partes.json"), "utf8"));

function argumentos(argv) {
  const opciones = {};
  for (let i = 0; i < argv.length; i++) {
    const clave = argv[i];
    if (!clave.startsWith("--")) throw new Error(`Argumento no reconocido: ${clave}`);
    const valor = argv[i + 1];
    if (valor === undefined || valor.startsWith("--"))
      throw new Error(`Falta el valor de ${clave}`);
    opciones[clave.slice(2)] = valor;
    i++;
  }
  return opciones;
}

const hoyEnMadrid = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());

const escapar = (texto) =>
  String(texto ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/** Filas `| U01 | título | PASA | observaciones | evidencias |` del informe Markdown. */
function leerTablaMd(ruta) {
  const filas = {};
  if (!ruta || !fs.existsSync(ruta)) return filas;
  for (const linea of fs.readFileSync(ruta, "utf8").split("\n")) {
    // Las celdas pueden llevar `\|` (una barra escapada, como en «Empresa: A\|B»).
    const m = linea.match(
      /^\|\s*([A-Z]*[UD]\d{2})\s*\|(?:[^|\\]|\\.)*\|\s*(PASA|FALLA)\s*\|\s*((?:[^|\\]|\\.)*)\|/,
    );
    if (m) filas[m[1]] = { estado: m[2], observaciones: m[3].trim().replaceAll("\\|", "|") };
  }
  return filas;
}

function commitActual() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

export function generarInforme(opciones = {}) {
  // `--parte a,b,c` reúne varias partes en un solo informe (el de cierre de una fase).
  const nombres = String(opciones.parte ?? "ficha").split(",");
  const partes = nombres.map((nombre) => {
    const datos = PARTES.find((p) => p.nombre === nombre);
    if (!datos)
      throw new Error(
        `Parte desconocida: ${nombre} (en uat/partes.json: ${PARTES.map((p) => p.nombre).join(", ")})`,
      );
    return datos;
  });
  const sufijo = partes[0].sufijo;
  const rutasCasos = opciones.casos
    ? [opciones.casos]
    : partes.map((p) => path.join(DIR_DATOS, p.casos));
  const casos = rutasCasos.flatMap((ruta) => {
    const datos = JSON.parse(fs.readFileSync(ruta, "utf8"));
    const lista = Array.isArray(datos) ? datos : (datos.casos ?? datos.cases ?? []);
    if (lista.length === 0) throw new Error(`No hay casos en ${ruta}`);
    return lista;
  });

  const fecha = opciones.fecha ?? opciones.md?.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? hoyEnMadrid();
  const rutaMd = opciones.md ?? path.join(DIR_UAT, `ejecucion${sufijo}-${fecha}.md`);
  const salida = opciones.salida ?? path.join(DIR_UAT, `ejecucion${sufijo}-${fecha}.html`);
  const tablaMd = leerTablaMd(rutaMd);

  const resultados = {};
  if (opciones.resultados) {
    for (const r of JSON.parse(fs.readFileSync(opciones.resultados, "utf8"))) resultados[r.id] = r;
  }

  const dirEvidencias = path.join(path.dirname(salida), "evidencias");
  const evidencias = fs.existsSync(dirEvidencias)
    ? fs.readdirSync(dirEvidencias).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    : [];

  let pasa = 0;
  let falla = 0;
  let sinDato = 0;
  const tarjetas = casos.map((caso) => {
    const estado = resultados[caso.id]?.estado ?? tablaMd[caso.id]?.estado ?? "SIN DATO";
    if (estado === "PASA") pasa++;
    else if (estado === "FALLA") falla++;
    else sinDato++;
    const clase = estado === "PASA" ? "ok" : estado === "FALLA" ? "ko" : "nd";
    const observaciones = tablaMd[caso.id]?.observaciones ?? "";
    const error = resultados[caso.id]?.error ?? "";
    const ficheros = evidencias.filter(
      (f) => f.startsWith(`${caso.id}-`) || f === `${caso.id}.txt`,
    );
    const bloqueEvidencias = ficheros
      .map((f) => {
        const enlace = `evidencias/${encodeURIComponent(f)}`;
        return f.endsWith(".webp")
          ? `<figure><a href="${enlace}" target="_blank"><img loading="lazy" src="${enlace}" alt="${escapar(f)}"></a><figcaption>${escapar(f)}</figcaption></figure>`
          : `<p class="txt"><a href="${enlace}" target="_blank">${escapar(f)}</a> (salida de la comprobación)</p>`;
      })
      .join("");
    return `<section class="caso" id="${escapar(caso.id)}">
<header><span class="id">${escapar(caso.id)}</span><span class="area">${escapar(caso.area)}</span><h2>${escapar(caso.titulo)}</h2><span class="res ${clase}">${escapar(estado)}</span></header>
<p class="crit">${escapar(caso.criterio)}</p>
<div class="cols"><div><h3>Pasos</h3><ol>${(caso.pasos ?? []).map((p) => `<li>${escapar(p)}</li>`).join("")}</ol></div>
<div><h3>Resultado esperado</h3><p>${escapar(caso.esperado)}</p>${observaciones ? `<h3>Observaciones</h3><p>${escapar(observaciones)}</p>` : ""}${error ? `<h3>Error</h3><pre>${escapar(error)}</pre>` : ""}<p class="ref">Referencia: ${escapar(caso.ref)}</p></div></div>
<h3>Evidencias (${ficheros.length})</h3><div class="ev">${bloqueEvidencias || "<p>Sin evidencias.</p>"}</div></section>`;
  });

  const indice = casos
    .map((c) => {
      const estado = resultados[c.id]?.estado ?? tablaMd[c.id]?.estado;
      const clase = estado === "PASA" ? "ok" : estado === "FALLA" ? "ko" : "nd";
      return `<a href="#${escapar(c.id)}" class="${clase}">${escapar(c.id)}</a>`;
    })
    .join("");
  const [anio, mes, dia] = fecha.split("-");
  const commit = opciones.commit ?? commitActual();

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>UAT: ejecución del ${dia}/${mes}/${anio}</title>
<style>
:root{color-scheme:light dark}
body{font-family:system-ui,sans-serif;margin:0;background:#f4f6f9;color:#1b2430}
header.top{background:#0b2739;color:#fff;padding:20px 32px}header.top h1{margin:0 0 8px;font-size:22px}
.tot{display:flex;flex-wrap:wrap;gap:18px;font-size:15px}.tot b{font-size:20px}
nav{position:sticky;top:0;background:#fff;border-bottom:1px solid #d7dde5;padding:8px 32px;display:flex;flex-wrap:wrap;gap:6px;z-index:2}
nav a{font:600 12px monospace;padding:3px 6px;border-radius:4px;text-decoration:none}
a.ok{background:#e3f5e8;color:#145c2b}a.ko{background:#fde4e4;color:#8a1515}a.nd{background:#eceff3;color:#4a5868}
a:focus-visible{outline:2px solid #0066cc;outline-offset:2px}
main{padding:20px 32px;max-width:1400px}
.caso{background:#fff;border:1px solid #d7dde5;border-radius:8px;padding:16px 20px;margin-bottom:18px}
.caso header{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.caso h2{font-size:17px;margin:0;flex:1}
.id{font:700 14px monospace;background:#0b2739;color:#fff;padding:2px 8px;border-radius:4px}
.area{font-size:12px;color:#5a6b7d;text-transform:uppercase}
.res{font-weight:700;padding:3px 10px;border-radius:12px;color:#fff}.res.ok{background:#1f7a3d}.res.ko{background:#b71c1c}.res.nd{background:#5a6b7d}
.crit{font-style:italic;color:#3a4a5c}.cols{display:grid;grid-template-columns:1fr 1fr;gap:20px}
h3{font-size:13px;text-transform:uppercase;color:#5a6b7d;margin:12px 0 4px}.ref{font-size:12px;color:#5a6b7d}
.ev{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
figure{margin:0;border:1px solid #d7dde5;border-radius:6px;overflow:hidden;background:#fafbfc}
figure img{width:100%;display:block}figcaption{font:12px monospace;padding:4px 8px;color:#5a6b7d}
pre{white-space:pre-wrap;font-size:12px;background:#0f1720;color:#d6e2ee;padding:10px;border-radius:6px}
@media(max-width:900px){.cols{grid-template-columns:1fr}.ev{grid-template-columns:1fr}}
@media(prefers-color-scheme:dark){body{background:#10161d;color:#e2e8ef}nav,.caso{background:#18212b;border-color:#2c3845}figure{background:#131a22;border-color:#2c3845}.crit{color:#b8c4d0}}
</style></head><body>
<header class="top"><h1>UAT: ejecución automática con Playwright</h1>
<div class="tot"><span>Casos: <b>${casos.length}</b></span><span>PASA: <b>${pasa}</b></span><span>FALLA: <b>${falla}</b></span>${sinDato ? `<span>Sin dato: <b>${sinDato}</b></span>` : ""}
<span>Fecha: ${dia}/${mes}/${anio}${commit ? ` · commit <code>${escapar(commit)}</code>` : ""} · datos sintéticos · casos de <code>${escapar(rutasCasos.map((r) => path.basename(r)).join(", "))}</code></span></div></header>
<nav aria-label="Casos">${indice}</nav>
<main>${tarjetas.join("\n")}</main>
</body></html>
`;
  fs.writeFileSync(salida, html);
  return { salida, total: casos.length, pasa, falla, sinDato };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = generarInforme(argumentos(process.argv.slice(2)));
  console.log(
    `${path.relative(process.cwd(), r.salida)}: ${r.total} casos, ${r.pasa} PASA, ${r.falla} FALLA${r.sinDato ? `, ${r.sinDato} sin dato` : ""}`,
  );
}
