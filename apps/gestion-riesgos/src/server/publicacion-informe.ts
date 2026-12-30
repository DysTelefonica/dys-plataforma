/**
 * Self-contained HTML publication report for Phase 5B (`GR-115`).
 * Phase 6A will add read-only report endpoints; this module only renders the report that the publication stores.
 */

export type AccionInformePublicacion = {
  codigo: string | null;
  accion: string | null;
  fechaInicio: string | null;
  fechaFinPrevista: string | null;
  fechaFinReal: string | null;
};

export type PlanInformePublicacion = {
  codigo: string | null;
  acciones: readonly AccionInformePublicacion[];
};

export type RiesgoInformePublicacion = {
  idRiesgo: number;
  codigo: string;
  descripcion: string | null;
  estado: string | null;
  valoracion: string | null;
  priorizacion: number | null;
  planesPm: readonly PlanInformePublicacion[];
  planesPc: readonly PlanInformePublicacion[];
};

export type DatosInformePublicacion = {
  generadoEn: string;
  proyecto: {
    proyecto: string | null;
    nombreProyecto: string | null;
    codigoDocumento: string | null;
    juridica: string | null;
    cliente: string | null;
    responsableCalidad: string | null;
  };
  edicion: {
    edicion: number;
    fechaEdicion: string | null;
    fechaPublicacion: string | null;
    elaborado: string | null;
    revisado: string | null;
    aprobado: string | null;
    comentarios: string | null;
    modoCierre: boolean;
  };
  publicable: boolean;
  riesgos: readonly RiesgoInformePublicacion[];
};

const ENTIDADES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escaparHtml(valor: unknown): string {
  return String(valor ?? "").replace(/[&<>"']/g, (c) => ENTIDADES[c] ?? c);
}

function textoOguion(valor: string | number | null | undefined): string {
  const texto = valor == null ? "" : String(valor).trim();
  return texto === "" ? "—" : escaparHtml(texto);
}

function filaDato(etiqueta: string, valor: string | number | null | undefined): string {
  return `<tr><th>${escaparHtml(etiqueta)}</th><td>${textoOguion(valor)}</td></tr>`;
}

function renderPlan(plan: PlanInformePublicacion): string {
  const filas =
    plan.acciones.length === 0
      ? `<tr><td colspan="5">Sin acciones registradas.</td></tr>`
      : plan.acciones
          .map(
            (a) =>
              `<tr><td>${textoOguion(a.codigo)}</td><td>${textoOguion(a.accion)}</td><td>${textoOguion(a.fechaInicio)}</td><td>${textoOguion(a.fechaFinPrevista)}</td><td>${textoOguion(a.fechaFinReal)}</td></tr>`,
          )
          .join("");
  return `<div class="plan"><h4>${textoOguion(plan.codigo)}</h4><table><thead><tr><th>Código</th><th>Acción</th><th>Inicio</th><th>Fin previsto</th><th>Fin real</th></tr></thead><tbody>${filas}</tbody></table></div>`;
}

function renderRiesgo(riesgo: RiesgoInformePublicacion): string {
  const planesPm =
    riesgo.planesPm.length === 0
      ? "<p>Sin planes de mitigación.</p>"
      : riesgo.planesPm.map(renderPlan).join("");
  const planesPc =
    riesgo.planesPc.length === 0
      ? "<p>Sin planes de contingencia.</p>"
      : riesgo.planesPc.map(renderPlan).join("");
  return `<section class="riesgo"><h3>${escaparHtml(riesgo.codigo)}</h3>
<p>${textoOguion(riesgo.descripcion)}</p>
<dl><dt>Estado</dt><dd>${textoOguion(riesgo.estado)}</dd><dt>Valoración</dt><dd>${textoOguion(riesgo.valoracion)}</dd><dt>Priorización</dt><dd>${textoOguion(riesgo.priorizacion)}</dd></dl>
<h4>Planes de mitigación</h4>${planesPm}
<h4>Planes de contingencia</h4>${planesPc}</section>`;
}

/** Builds the self-contained UTF-8 HTML report stored when publishing an edition. */
export function construirInformePublicacionHtml(datos: DatosInformePublicacion): string {
  const inventario =
    datos.riesgos.length === 0
      ? `<tr><td colspan="5">La edición no tiene riesgos registrados.</td></tr>`
      : datos.riesgos
          .map(
            (r) =>
              `<tr><td>${escaparHtml(r.codigo)}</td><td>${textoOguion(r.descripcion)}</td><td>${textoOguion(r.estado)}</td><td>${textoOguion(r.valoracion)}</td><td>${textoOguion(r.priorizacion)}</td></tr>`,
          )
          .join("");

  const fichas = datos.riesgos.map(renderRiesgo).join("\n");

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Informe de Gestión de Riesgos - Edición ${escaparHtml(datos.edicion.edicion)}</title>
<style>
body{font-family:"Segoe UI",Arial,sans-serif;margin:0 auto;max-width:1100px;padding:24px;color:#0f1b33;background:#fff}
h1{font-size:22pt;margin:0 0 8px}h2{font-size:15pt;margin:28px 0 8px;border-bottom:2px solid #0066ff;padding-bottom:4px}
h3{font-size:13pt;margin:20px 0 4px}h4{font-size:11pt;margin:12px 0 4px}
table{border-collapse:collapse;width:100%;margin:8px 0 16px}
th,td{border:1px solid #d5dbe6;padding:6px 8px;text-align:left;vertical-align:top;font-size:10pt}
thead th{background:#eef1f6}
.small{font-size:9pt;color:#5a6478}
</style>
</head>
<body>
<h1>Informe de Gestión de Riesgos</h1>
<p class="small">${textoOguion(datos.proyecto.nombreProyecto ?? datos.proyecto.proyecto)} · ${textoOguion(datos.proyecto.proyecto)} · Edición ${escaparHtml(datos.edicion.edicion)}</p>
<h2>Datos generales</h2>
<table>
<tbody>
${filaDato("Proyecto", datos.proyecto.proyecto)}
${filaDato("Nombre del proyecto", datos.proyecto.nombreProyecto)}
${filaDato("Código de documento", datos.proyecto.codigoDocumento)}
${filaDato("Jurídica", datos.proyecto.juridica)}
${filaDato("Cliente", datos.proyecto.cliente)}
${filaDato("Responsable de Calidad", datos.proyecto.responsableCalidad)}
${filaDato("Edición", datos.edicion.edicion)}
${filaDato("Fecha de edición", datos.edicion.fechaEdicion)}
${filaDato("Fecha de publicación", datos.edicion.fechaPublicacion)}
${filaDato("Elaborado", datos.edicion.elaborado)}
${filaDato("Revisado", datos.edicion.revisado)}
${filaDato("Aprobado", datos.edicion.aprobado)}
${filaDato("Comentarios", datos.edicion.comentarios)}
${filaDato("Modo cierre", datos.edicion.modoCierre ? "Sí" : "No")}
${filaDato("Publicable", datos.publicable ? "Sí" : "No")}
</tbody>
</table>
<h2>Inventario de riesgos</h2>
<table>
<thead><tr><th>Código</th><th>Descripción</th><th>Estado</th><th>Valoración</th><th>Priorización</th></tr></thead>
<tbody>${inventario}</tbody>
</table>
<h2>Fichas de riesgo</h2>
${fichas}
<p class="small">Informe generado el ${escaparHtml(datos.generadoEn)}.</p>
</body>
</html>
`;
}
