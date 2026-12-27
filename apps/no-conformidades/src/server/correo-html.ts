import { TITULOS_ESTADO } from "../shared/estado.js";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria.js";
import type { FichaNc } from "../shared/ficha-proyecto.js";

/*
 * El cuerpo de los correos, con el diseño del Access (modHtmlNC.bas y HTML.bas): tablas y estilos en línea, que es lo que
 * entiende Outlook. Lo que escribe una persona va siempre escapado; el Access lo pone tal cual.
 */

const AZUL = "#1F3864";
const FONDO = "#EEF1F4";
const BANDA = "#F3F6FB";
const ETIQUETA = "#F7F9FC";
const BORDE = "#DCE3EE";
const GRIS = "#5A6577";
const TABLA = 'width="100%" cellpadding="0" cellspacing="0" border="0"';

const ENTIDADES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapar = (texto: string) => texto.replace(/[&<>"']/g, (c) => ENTIDADES[c] ?? c);
/** El valor, con sus saltos de línea, o una raya gris si está vacío. */
const valor = (texto: string) =>
  texto.trim() === ""
    ? '<span style="color:#8A94A3;">—</span>'
    : escapar(texto).replace(/\r\n?|\n/g, "<br>");
/** De AAAA-MM-DD a dd/mm/aaaa. */
const fecha = (dia: string | null) => (dia ?? "").split("-").reverse().join("/");

const enMarco = (arriba: number, contenido: string) =>
  `<table role="presentation" ${TABLA}><tr><td style="padding:${arriba}px 28px 0 28px;">${contenido}</td></tr></table>`;
const titulo = (texto: string, abajo = 8) =>
  `<h2 style="margin:0 0 ${abajo}px 0;font-size:15px;color:${AZUL};">${texto}</h2>`;

type Par = [etiqueta: string, valor: string];

function banda(codigo: string, subtitulo: string, estado: string, datos: Par[]): string {
  const cerrada = /cerrad/i.test(estado) && !/pend/i.test(estado);
  const [fondo, borde, texto] = cerrada
    ? ["#E3F4E8", "#2E7D46", "#1D5A31"]
    : ["#FFF1D6", "#E0A33B", "#7A4A00"];
  const celdas = datos.map(
    ([etiqueta, dato]) =>
      `<td width="${Math.floor(100 / datos.length)}%" valign="top" style="padding-right:8px;"><p style="margin:0;font-size:12px;color:${GRIS};">${etiqueta}</p><p style="margin:2px 0 0 0;font-size:14px;font-weight:bold;">${valor(dato)}</p></td>`,
  );
  return `<table role="presentation" ${TABLA}><tr><td bgcolor="${BANDA}" style="background-color:${BANDA};padding:20px 28px;border-bottom:1px solid ${BORDE};">
<table role="presentation" ${TABLA}><tr>
<td valign="middle"><h1 style="margin:0;font-size:24px;line-height:30px;font-weight:bold;color:${AZUL};">${escapar(codigo)}</h1>${subtitulo && `<p style="margin:2px 0 0 0;font-size:14px;line-height:20px;color:#3D4757;">${escapar(subtitulo)}</p>`}</td>
<td valign="middle" align="right"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${fondo}" style="background-color:${fondo};border:1px solid ${borde};padding:5px 12px;font-size:13px;font-weight:bold;color:${texto};">${valor(estado)}</td></tr></table></td>
</tr></table>
<table role="presentation" ${TABLA} style="margin-top:14px;"><tr>${celdas.join("\n")}</tr></table>
</td></tr></table>`;
}

const seccion = (nombre: string, texto: string) =>
  enMarco(
    16,
    `${titulo(nombre, 4)}<p style="margin:0;font-size:14px;line-height:21px;">${valor(texto)}</p>`,
  );

/** De dos en dos. */
function detalle(pares: Par[]): string {
  const celdas = ([etiqueta, dato]: Par) =>
    `<th scope="row" align="left" width="20%" bgcolor="${ETIQUETA}" style="background-color:${ETIQUETA};font-weight:normal;color:${GRIS};padding:8px 10px;border:1px solid ${BORDE};">${etiqueta}</th><td width="30%" style="font-weight:bold;padding:8px 10px;border:1px solid ${BORDE};">${valor(dato)}</td>`;
  const vacias = `<td width="20%" bgcolor="${ETIQUETA}" style="background-color:${ETIQUETA};border:1px solid ${BORDE};">&nbsp;</td><td width="30%" style="border:1px solid ${BORDE};">&nbsp;</td>`;
  const filas: string[] = [];
  for (let i = 0; i < pares.length; i += 2) {
    const [uno, otro] = [pares[i], pares[i + 1]];
    if (uno) filas.push(`<tr>${celdas(uno)}${otro ? celdas(otro) : vacias}</tr>`);
  }
  return enMarco(
    16,
    `${titulo("Detalle")}<table ${TABLA} style="border-collapse:collapse;font-size:13px;line-height:19px;border:1px solid ${BORDE};">${filas.join("\n")}</table>`,
  );
}

/** Solo si requiere control; «Pendiente» si todavía no tiene nada. */
function panelControl(requiere: string, eficacia: FichaNc["eficacia"]): string {
  if (requiere !== "Sí") return "";
  const datos: Par[] = [
    ["F. prevista", fecha(eficacia?.prevista ?? null)],
    ["Control", eficacia?.control ?? ""],
    ["Fecha", fecha(eficacia?.fecha ?? null)],
    ["Resultado", eficacia?.resultado ?? ""],
  ];
  const dentro = datos.every(([, dato]) => dato.trim() === "")
    ? '<p style="margin:0;color:#3D4757;">Pendiente: sin fecha prevista, control, fecha ni resultado.</p>'
    : `<table role="presentation" ${TABLA} style="font-size:13px;line-height:19px;">${datos
        .map(
          ([etiqueta, dato]) =>
            `<tr><td width="25%" valign="top" style="color:${GRIS};padding:2px 8px 2px 0;">${etiqueta}</td><td valign="top" style="font-weight:bold;padding:2px 0;">${valor(dato)}</td></tr>`,
        )
        .join("\n")}</table>`;
  return enMarco(
    16,
    `<table role="presentation" ${TABLA}><tr><td bgcolor="${ETIQUETA}" style="background-color:${ETIQUETA};border-left:4px solid ${AZUL};padding:12px 14px;font-size:13px;line-height:19px;"><h3 style="margin:0 0 4px 0;font-size:14px;color:${AZUL};">Control de eficacia</h3>${dentro}</td></tr></table>`,
  );
}

function accion({ numero, texto, tareas }: FichaNc["acciones"][number]): string {
  const cabecera = `background-color:${AZUL};color:#FFFFFF;padding:8px;border:1px solid ${AZUL};`;
  const celda = `padding:8px;border:1px solid ${BORDE};`;
  const centrada = (dato: string) => `<td align="center" style="${celda}">${valor(dato)}</td>`;
  const filas = tareas.map(
    (t) =>
      `<tr>${centrada(String(t.numero ?? ""))}<td style="${celda}">${valor(t.texto)}</td>${centrada(fecha(t.inicio))}${centrada(fecha(t.finPrevisto))}${centrada(fecha(t.finReal))}</tr>`,
  );
  const columna = (nombre: string, ancho?: number) =>
    `<th scope="col" align="${ancho ? "center" : "left"}"${ancho ? ` width="${ancho}"` : ""} style="${cabecera}">${nombre}</th>`;
  const tabla =
    filas.length === 0
      ? `<p style="margin:0;font-size:13px;color:${GRIS};">Sin tareas registradas</p>`
      : `<table ${TABLA} style="border-collapse:collapse;font-size:13px;line-height:19px;border:1px solid ${BORDE};"><thead><tr bgcolor="${AZUL}">${columna("Nº", 40)}${columna("Tarea")}${columna("F. inicio", 92)}${columna("F. fin prev.", 92)}${columna("F. fin real", 92)}</tr></thead><tbody>${filas.join("\n")}</tbody></table>`;
  return enMarco(20, `${titulo(`Acción ${numero ?? ""}: ${escapar(texto)}`)}${tabla}`);
}

/** HTML.bas:135-189. */
export function cuerpoProyecto(nc: FichaNc): string {
  const g = nc.general;
  const riesgos = g.riesgos.map((r) => r.codigo).join("|");
  return [
    banda(nc.codigo, g.tipo, TITULOS_ESTADO[nc.estado], [
      ["F. apertura", fecha(g.apertura)],
      ["F. prev. cierre", fecha(g.cierrePrevisto)],
      ["Técnico", g.jefeProyecto],
      ["Resp. Calidad", g.responsableCalidad],
    ]),
    seccion("Descripción", g.descripcion),
    seccion("Causa y análisis", g.causa),
    detalle([
      ...(nc.original ? [["Vinculada", nc.original.codigo] satisfies Par] : []),
      ["Entidad resp.", g.entidadResponsable],
      ["Detectado por", g.detectadoPor],
      ["Expediente", g.expediente],
      ["Jurídica", g.juridica],
      ...(g.vehiculo === "" || g.vehiculo === "N/A"
        ? []
        : [["Vehículo", g.vehiculo] satisfies Par]),
      ...(riesgos === "" ? [] : [["Riesgos asociados", riesgos] satisfies Par]),
      ["Requiere C.E.", g.requiereControl],
      ["F. cierre", fecha(g.cierre)],
    ]),
    panelControl(g.requiereControl, nc.eficacia),
    ...nc.acciones.map(accion),
  ].join("\n");
}

export const numeroAuditoria = (nc: FichaNcAuditoria) => nc.numero.padStart(2, "0");

/** HTML.bas:341-382 y 654-733: sus acciones, solo si las requiere. */
export function cuerpoAuditoria(nc: FichaNcAuditoria): string {
  const g = nc.general;
  return [
    banda(`NC Auditoría ${numeroAuditoria(nc)}`, nc.auditoria, TITULOS_ESTADO[nc.estado], [
      ["F. apertura", fecha(g.apertura)],
      ["F. prev. cierre", fecha(g.cierrePrevisto)],
      ["Responsable implant.", g.responsable],
      ["Tipo", g.tipo],
    ]),
    seccion("Descripción", g.descripcion),
    seccion("Causa y análisis", g.causa),
    detalle([
      ["Número", nc.numero],
      ["Requiere AC", g.requiereAccion],
      ...(g.requiereAccion === "No" ? [["Motivo no AC", g.motivoNoAccion] satisfies Par] : []),
      ["Punto norma", g.puntoNorma],
      ["Requiere C.E.", g.requiereControl],
      ["F. cierre", fecha(g.cierre)],
    ]),
    panelControl(g.requiereControl, nc.eficacia),
    ...(g.requiereAccion === "Sí" ? nc.acciones.map(accion) : []),
  ].join("\n");
}

/** Quién lo manda (HTML.bas:861). */
export const enviador = (persona: { nombre: string; correo: string }) =>
  `<p style="margin:16px 28px 0 28px;font-size:13px;"><a href="mailto:${escapar(persona.correo)}">correo enviado por No Conformidades en nombre de: ${escapar(persona.nombre)}</a></p>`;
export const tituloAlta = (texto: string) =>
  `<h2 style="margin:12px 28px;font-size:18px;color:${AZUL};">${escapar(texto)}</h2>`;
/** En pruebas, a quién habría ido (FuncionesGenerales.bas:3034-3063). */
export const avisoPruebas = (para: string, copia: string) =>
  `<p style="margin:16px 28px 0 28px;padding:10px 14px;border:1px solid #E0A33B;background-color:#FFF1D6;font-size:13px;"><b>AVISO DE PERIODO DE PRUEBAS:</b> Este correo ha sido redirigido para pruebas.<br>En producción,${para && ` se habría enviado a: <b>${escapar(para)}</b>`}${copia && ` con copia a: <b>${escapar(copia)}</b>`}</p>`;

/** La página entera (modHtmlNC.bas:38-76). */
export const pagina = (nombre: string, contenido: string) =>
  `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${escapar(nombre)}</title></head>
<body style="margin:0;padding:0;background-color:${FONDO};">
<table role="presentation" ${TABLA} bgcolor="${FONDO}" style="background-color:${FONDO};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="680" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="width:680px;background-color:#FFFFFF;border:1px solid #D5DBE3;font-family:'Segoe UI',Arial,sans-serif;color:#1A2230;">
<tr><td bgcolor="${AZUL}" style="background-color:${AZUL};padding:12px 28px;font-size:15px;line-height:20px;font-weight:bold;color:#FFFFFF;">Notificación de No Conformidades</td></tr>
<tr><td style="padding:0 0 24px 0;">
${contenido}
</td></tr></table>
</td></tr></table>
</body></html>
`;
