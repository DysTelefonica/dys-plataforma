import { createHash } from "node:crypto";
import type { Informe } from "../shared/informe.js";
import { SCRIPT_PANEL } from "./panel-cliente.js";
import { ESTILOS_PANEL } from "./panel-estilos.js";
import { AVISO_DATOS_INTERNOS } from "./texto.js";

/*
 * El panel de reunión: un solo HTML sin servidor, sin conexión y sin nada de fuera. Los datos van incrustados en
 * un bloque JSON que no se ejecuta, con `<`, `>`, `&` y los separadores de línea de Unicode escapados, y el
 * programa del panel solo los lee y dibuja con `textContent`. La política CSP deja ejecutar únicamente ese
 * programa (por su huella) y nada más.
 */

export const SECCIONES_PANEL = [
  "resumen",
  "hecho",
  "encurso",
  "falta",
  "retrasadas",
  "evolucion",
  "aplicaciones",
  "personas",
] as const;
export type SeccionPanel = (typeof SECCIONES_PANEL)[number];
/** Lo que lleva un panel sin `--secciones` (las de la dirección; «personas» solo con nombres). */
export const SECCIONES_POR_DEFECTO: readonly SeccionPanel[] = [
  "resumen",
  "hecho",
  "encurso",
  "falta",
  "retrasadas",
  "evolucion",
  "aplicaciones",
];

export type OpcionesPanel = {
  titulo: string;
  secciones: readonly SeccionPanel[];
  /** El contenido de `@dys/ui/variables.css`. */
  variablesCss: string;
};

const escaparHtml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** JSON seguro dentro de un `<script>`: ni `</script>`, ni `<!--`, ni separadores de línea de Unicode. */
export function jsonIncrustable(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const huella = (texto: string) =>
  `'sha256-${createHash("sha256").update(texto, "utf8").digest("base64")}'`;

/** La fecha y hora de la foto, en Madrid, como se lee en la cabecera. */
export function fotoLegible(iso: string): string {
  // Por partes: el texto de `dateStyle` cambia según la versión de ICU de cada Node.
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("es-ES", {
      timeZone: "Europe/Madrid",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.day} de ${p.month} de ${p.year}, ${p.hour}:${p.minute} (hora de Madrid)`;
}

export function generarPanel(informe: Informe, o: OpcionesPanel): string {
  const datos = jsonIncrustable({ informe, secciones: o.secciones });
  const estilos = `${o.variablesCss}\n${ESTILOS_PANEL}`;
  const csp = [
    "default-src 'none'",
    `script-src ${huella(SCRIPT_PANEL)}`,
    `style-src ${huella(estilos)}`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const titulo = escaparHtml(o.titulo);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${titulo}</title>
<style>${estilos}</style>
</head>
<body>
<header class="cabecera">
<h1>${titulo}</h1>
<div class="foto">Foto de los datos: <time datetime="${escaparHtml(informe.generadoEn)}">${escaparHtml(fotoLegible(informe.generadoEn))}</time> · periodo del ${escaparHtml(informe.periodo.desde)} al ${escaparHtml(informe.periodo.hasta)}</div>
</header>
<div class="aviso" role="note">${escaparHtml(AVISO_DATOS_INTERNOS)}</div>
<div class="controles">
<div class="filtros" id="filtros"></div>
<div class="acciones"><button type="button" id="btn-pres">Presentar</button><button type="button" class="sec" id="btn-imprimir">Imprimir o guardar en PDF</button></div>
</div>
<main id="contenido"><noscript><p>Este panel necesita JavaScript activado en el navegador.</p></noscript></main>
<div class="pie">Panel generado con el CLI de desarrollo. Los datos son una foto: no se actualizan solos.</div>
<div class="detalle-fondo" id="detalle-fondo"><div class="detalle" id="detalle" role="dialog" aria-modal="true" aria-labelledby="detalle-titulo"></div></div>
<script type="application/json" id="datos">${datos}</script>
<script>${SCRIPT_PANEL}</script>
</body>
</html>
`;
}
