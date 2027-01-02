import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { CASOS } from "./casos.js";

const BASE = join(import.meta.dirname, ".resultados");
const EVIDENCIAS = join(BASE, "evidencias");

const escapar = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

export default class Informe implements Reporter {
  private resultados = new Map<string, { pasa: boolean; error?: string }>();

  onBegin(): void {
    rmSync(BASE, { recursive: true, force: true });
    mkdirSync(EVIDENCIAS, { recursive: true });
  }

  onTestEnd(prueba: TestCase, r: TestResult): void {
    const id = prueba.title.split(" ")[0] ?? "";
    this.resultados.set(id, { pasa: r.status === "passed", error: r.error?.message });
  }

  async onEnd(): Promise<{ status: "failed" } | undefined> {
    const ficheros = readdirSync(EVIDENCIAS).sort();
    const filas = CASOS.map((c) => {
      const r = this.resultados.get(c.id);
      const estado = !r ? "NO EJECUTADO" : r.pasa ? "PASA" : "FALLA";
      const evidencias = ficheros
        .filter((f) => f.startsWith(c.id))
        .map((f) =>
          f.endsWith(".webp")
            ? `<figure><img src="evidencias/${f}" alt=""><figcaption>${f}</figcaption></figure>`
            : `<pre>${escapar(readFileSync(join(EVIDENCIAS, f), "utf8"))}</pre>`,
        );
      return `<section class="${r?.pasa ? "ok" : "ko"}"><h2>${c.id} · ${escapar(c.titulo)} <b>${estado}</b></h2>
<p>${escapar(c.criterio)}</p>${r?.error ? `<pre>${escapar(r.error)}</pre>` : ""}${evidencias.join("")}</section>`;
    });
    const pasan = [...this.resultados.values()].filter((r) => r.pasa).length;
    const cambios = git("status", "--porcelain", "--", "..") ? " con cambios sin confirmar" : "";
    const fecha = new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" });
    // The report must survive a browser that cannot start.
    const version = await chromium.launch().then(
      async (navegador) => {
        await navegador.close();
        return navegador.version();
      },
      () => "no disponible",
    );
    writeFileSync(
      join(BASE, "informe.html"),
      `<!doctype html><html lang="es"><meta charset="utf-8"><title>UAT de AGEDYS</title><style>
body{font:16px/1.5 "Segoe UI",sans-serif;margin:0 auto;max-width:1100px;padding:24px;background:#eef1f6;color:#0f1b33}
section{background:#fff;border-radius:10px;padding:16px;margin:16px 0;border-left:6px solid #05603a}section.ko{border-color:#b42318}
h2{font-size:18px;margin:0}h2 b{float:right;color:#05603a}.ko h2 b{color:#b42318}figure{margin:10px 0}img{max-width:100%;border:1px solid #d5dbe6}pre{white-space:pre-wrap;background:#eef1f6;padding:10px}
</style><h1>UAT de AGEDYS: capacidades a la vista</h1><p>${pasan} de ${CASOS.length} criterios pasan · ${fecha} · Chromium ${version} · commit ${git("rev-parse", "HEAD")}${cambios} · datos inventados · la puerta, la Lanzadera y los servicios comunes son simulados</p>${filas.join("\n")}</html>`,
    );
    const faltan = CASOS.filter((c) => !this.resultados.has(c.id)).map((c) => c.id);
    if (faltan.length === 0) return undefined;
    console.error(`Casos declarados sin ejecutar: ${faltan.join(", ")}`);
    return { status: "failed" };
  }
}
