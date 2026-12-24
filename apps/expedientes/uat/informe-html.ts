import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { PARTES } from "./partes";

/*
 * Al terminar `pnpm uat`, guarda el resultado de cada caso (el id va al principio del título del test)
 * en uat/.resultados/casos-resultado.json y genera uat/.resultados/ejecucion-<fecha>.html con
 * uat/datos/generar-informe.mjs. Un fallo al generar el informe no cambia el resultado de la ejecución.
 */
type ResultadoCaso = { id: string; estado: "PASA" | "FALLA"; duracionMs: number; error?: string };

const RAIZ = path.resolve(import.meta.dirname, "..");

export default class InformeHtml implements Reporter {
  private readonly resultados = new Map<string, ResultadoCaso>();

  onTestEnd(test: TestCase, result: TestResult): void {
    const id = test.title.match(/^([A-Z]*[UD]\d{2})\b/)?.[1];
    if (!id) return;
    const previo = this.resultados.get(id);
    const estado = result.status === "passed" && previo?.estado !== "FALLA" ? "PASA" : "FALLA";
    const error = result.error?.message?.split("\n").slice(0, 8).join("\n");
    this.resultados.set(id, {
      id,
      estado,
      duracionMs: (previo?.duracionMs ?? 0) + result.duration,
      ...(estado === "FALLA" && (error ?? previo?.error) ? { error: error ?? previo?.error } : {}),
    });
  }

  onEnd(): void {
    if (this.resultados.size === 0) return;
    const ruta = path.join(RAIZ, "uat", ".resultados", "casos-resultado.json");
    const ids = [...this.resultados.keys()];
    const partes = PARTES.filter((p) => ids.some((id) => new RegExp(p.prefijoId).test(id))).map(
      (p) => p.nombre,
    );
    try {
      fs.mkdirSync(path.dirname(ruta), { recursive: true });
      fs.writeFileSync(ruta, JSON.stringify([...this.resultados.values()], null, 2));
      for (const parte of partes) {
        const salida = execFileSync(
          process.execPath,
          [
            path.join(RAIZ, "uat", "datos", "generar-informe.mjs"),
            "--parte",
            parte,
            "--resultados",
            ruta,
          ],
          { cwd: RAIZ, encoding: "utf8" },
        );
        console.log(`Informe HTML (${parte}): ${salida.trim()}`);
      }
    } catch (e) {
      console.error(`No se pudo generar el informe HTML de la UAT: ${e}`);
    }
  }
}
