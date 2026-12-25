/*
 * Estilos del panel. Las variables de diseño (`--bg`, `--ink`, `--pri`…) las pone `generarPanel` delante, copiadas
 * de @dys/ui en la compilación: el panel se ve como las aplicaciones y no carga nada de fuera.
 */
export const ESTILOS_PANEL = `
*{box-sizing:border-box}
html{font-size:17px}
body{margin:0;background:var(--bg);color:var(--ink);font-family:"Segoe UI",system-ui,-apple-system,Arial,sans-serif;line-height:1.45}
header.cabecera{background:var(--navy);color:#fff;padding:14px 24px}
header.cabecera h1{margin:0;font-size:1.5rem}
header.cabecera .foto{margin-top:4px;font-size:.95rem;color:#dbe6fb}
.aviso{background:var(--amb-t);color:var(--amb);border-bottom:1px solid var(--amb-b);padding:8px 24px;font-size:.95rem}
.controles{display:flex;flex-wrap:wrap;gap:14px 22px;align-items:flex-end;background:var(--surface);border-bottom:1px solid var(--line);padding:12px 24px}
.controles label,.controles legend{font-size:.85rem;color:var(--muted);display:block}
.controles fieldset{border:0;margin:0;padding:0}
.controles .apps{display:flex;flex-wrap:wrap;gap:6px}
.controles .apps label{display:inline-flex;gap:5px;align-items:center;border:1px solid var(--line);border-radius:999px;padding:3px 10px;color:var(--ink);background:var(--bg)}
.controles .filtros{display:contents}
.controles .acciones{display:flex;gap:8px;margin-left:auto}
input,select,button{font:inherit;color:var(--ink)}
input[type=date],select{border:1px solid var(--line);border-radius:8px;padding:5px 8px;background:#fff}
button{border:1px solid var(--pri);background:var(--pri);color:#fff;border-radius:8px;padding:6px 14px;cursor:pointer}
button.sec{background:#fff;color:var(--pri)}
button:focus-visible,input:focus-visible,select:focus-visible,tr.fila:focus-visible{outline:3px solid var(--blu-b);outline-offset:1px}
main{padding:18px 24px 40px;max-width:1280px;margin:0 auto}
section.seccion{background:var(--surface);border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--sh);padding:16px 20px;margin-bottom:18px}
section.seccion h2{margin:0 0 10px;font-size:1.25rem}
section.seccion h3{margin:14px 0 6px;font-size:1.05rem}
.nota{color:var(--muted);font-size:.9rem;margin:8px 0 0}
.cifras{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.cifra{border:1px solid var(--line);border-radius:var(--r);padding:10px 14px;background:var(--bg)}
.cifra b{display:block;font-size:2rem;line-height:1.1}
.cifra span{color:var(--muted);font-size:.9rem}
.cifra.hecha{background:var(--grn-t);border-color:var(--grn-b);color:var(--grn)}
.cifra.curso{background:var(--blu-t);border-color:var(--blu-b);color:var(--blu)}
.cifra.retraso{background:var(--red-t);border-color:var(--red-b);color:var(--red)}
.cifra.falta{background:var(--amb-t);border-color:var(--amb-b);color:var(--amb)}
table{border-collapse:collapse;width:100%;font-size:.95rem}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th button{all:unset;cursor:pointer;font-weight:600;color:var(--ink)}
th button:hover{text-decoration:underline}
th button:focus-visible{outline:3px solid var(--blu-b)}
td.num,th.num{text-align:right}
tr.fila{cursor:pointer}
tr.fila:hover{background:var(--blu-t)}
.etiqueta{display:inline-block;border-radius:999px;padding:1px 9px;font-size:.82rem;border:1px solid var(--line);background:var(--bg)}
.etiqueta.retraso{background:var(--red-t);border-color:var(--red-b);color:var(--red)}
.grafico svg{width:100%;height:auto;display:block}
.leyenda{display:flex;flex-wrap:wrap;gap:12px;font-size:.85rem;color:var(--muted);margin-top:6px}
.leyenda i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.vacio{color:var(--muted);font-style:italic}
.detalle-fondo{position:fixed;inset:0;background:rgba(15,27,51,.45);display:none;align-items:flex-start;justify-content:flex-end;z-index:10}
.detalle-fondo.abierto{display:flex}
.detalle{background:#fff;width:min(520px,100%);height:100%;overflow:auto;padding:20px 24px;box-shadow:var(--sh)}
.detalle h3{margin:12px 0 8px;font-size:1.2rem}
.detalle dl{display:grid;grid-template-columns:150px 1fr;gap:6px 12px;margin:12px 0}
.detalle dt{color:var(--muted)}
.detalle dd{margin:0;overflow-wrap:anywhere}
.pie{color:var(--muted);font-size:.85rem;text-align:center;padding:8px}
body.pres{font-size:1.25rem}
body.pres .filtros,body.pres .pie{display:none}
body.pres section.seccion{display:none;min-height:60vh}
body.pres section.seccion.actual{display:block}
body.pres .cifra b{font-size:3.4rem}
@media print{
  html{font-size:12px}
  body{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .controles,.detalle-fondo{display:none !important}
  header.cabecera{background:#fff;color:#000;border-bottom:2px solid #000;padding:6px 0}
  header.cabecera .foto{color:#000}
  main{padding:8px 0;max-width:none}
  section.seccion,body.pres section.seccion{display:block !important;box-shadow:none;break-inside:avoid;margin-bottom:10px;min-height:0}
  tr{break-inside:avoid}
}
`;
