import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FullResult, Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { CASOS } from "./casos.js";

const escapar = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/** Página local con una fila por criterio: qué se pide, si pasa y las capturas que lo prueban. */
export default class Informe implements Reporter {
  private resultados = new Map<string, { pasa: boolean; error?: string }>();
  onTestEnd(prueba: TestCase, r: TestResult): void {
    const id = /^UAT-\d+/.exec(prueba.title)?.[0];
    if (id) this.resultados.set(id, { pasa: r.status === "passed", error: r.error?.message });
  }
  onEnd(_r: FullResult): void {
    const base = join(import.meta.dirname, ".resultados");
    const carpeta = join(base, "capturas");
    const fotos = existsSync(carpeta) ? readdirSync(carpeta).sort() : [];
    const filas = CASOS.map((c) => {
      const r = this.resultados.get(c.id);
      const estado = !r ? "NO EJECUTADO" : r.pasa ? "PASA" : "FALLA";
      const suyas = fotos.filter((f) => /^UAT-\d+/.exec(f)?.[0] === c.id);
      return `<section class="${estado === "PASA" ? "ok" : "ko"}"><h2>${c.id} · ${escapar(c.titulo)} <b>${estado}</b></h2>
<p>${escapar(c.criterio)}</p>${r?.error ? `<pre>${escapar(r.error)}</pre>` : ""}
${suyas.map((f) => `<a href="capturas/${f}"><img src="capturas/${f}" alt="${escapar(c.titulo)}"></a>`).join("")}</section>`;
    });
    const pasan = CASOS.filter((c) => this.resultados.get(c.id)?.pasa).length;
    writeFileSync(
      join(base, "informe.html"),
      `<!doctype html><html lang="es"><meta charset="utf-8"><title>UAT de la Lanzadera</title><style>
body{font:16px/1.5 "Segoe UI",sans-serif;margin:0 auto;max-width:1100px;padding:24px;background:#eef1f6;color:#0b1f44}
section{background:#fff;border-radius:10px;padding:16px;margin:16px 0;border-left:6px solid #0a6b3d}section.ko{border-color:#b3261e}
h2{font-size:18px;margin:0}h2 b{float:right;color:#0a6b3d}.ko h2 b{color:#b3261e}img{max-width:100%;border:1px solid #ccd3df;border-radius:6px;margin-top:10px}pre{white-space:pre-wrap;color:#b3261e}
</style><h1>UAT de la Lanzadera</h1><p>${pasan} de ${CASOS.length} criterios pasan · ${new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" })} · Chromium · datos inventados</p>${filas.join("\n")}</html>`,
    );
  }
}
