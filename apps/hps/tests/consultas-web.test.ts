import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ESTADOS_HPS, GRADOS_POR_TIPO, PRESETS_WEB } from "../src/web/consultas.js";

const WEB = resolve(import.meta.dirname, "../src/web");

describe("web de consultas (rail + tabla)", () => {
  it("los presets de la web coinciden con los del servidor, sin duplicados", async () => {
    const { PRESETS } = await import("../src/server/consultas.js");
    expect(PRESETS_WEB.map((p) => p.id)).toEqual(PRESETS);
    const numeros = PRESETS_WEB.map((p) => p.numero);
    expect(new Set(numeros).size).toBe(PRESETS_WEB.length);
    for (const p of PRESETS_WEB) {
      expect(p.etiqueta.trim().length).toBeGreaterThan(0);
      expect(p.descripcion.trim().length).toBeGreaterThan(0);
    }
  });

  it("los grados del formulario son los certificados en tbhpsgrado", () => {
    expect({
      nacional: GRADOS_POR_TIPO.nacional.valores,
      otan: GRADOS_POR_TIPO.otan.valores,
      ue: GRADOS_POR_TIPO.ue.valores,
      esa: GRADOS_POR_TIPO.esa.valores,
    }).toEqual({
      nacional: ["Secreto", "Reservado", "Confidencial"],
      otan: ["Secreto", "Confidencial"],
      ue: ["Reservado", "Confidencial"],
      esa: ["Confidencial"],
    });
  });

  it("los estados del formulario son los que admite el servidor", async () => {
    const { ESQUEMA } = await import("../src/server/personal.js");
    expect(ESTADOS_HPS).toHaveLength(9);
    for (const estado of ESTADOS_HPS)
      expect([estado, ESQUEMA.safeParse({ estado }).success]).toEqual([estado, true]);
  });

  it("la página está conectada al enrutador y al menú de secciones", () => {
    const app = readFileSync(resolve(WEB, "App.tsx"), "utf8");
    expect(app).toMatch(/path="\/consultas" element=\{<PaginaConsultas \/>\}/);
    const secciones = readFileSync(resolve(WEB, "secciones.ts"), "utf8");
    const entrada = secciones.slice(secciones.indexOf('"Consultas especializadas"'));
    expect(entrada.slice(0, 200)).toMatch(/ruta: "\/consultas"/);
  });

  it("los valores de semáforo solo usan variantes de badge existentes", () => {
    const css = [
      readFileSync(resolve(WEB, "styles.css"), "utf8"),
      readFileSync(resolve(import.meta.dirname, "../../../paquetes/ui/src/comun.css"), "utf8"),
    ].join("\n");
    for (const clase of ["b-grn", "b-amb", "b-red", "b-gry", "b-blu"]) {
      expect(css).toMatch(new RegExp(`\\.${clase}\\b`));
    }
    const pagina = readFileSync(resolve(WEB, "PaginaConsultas.tsx"), "utf8");
    for (const clase of pagina.matchAll(/b-(grn|amb|red|gry|blu)/g)) {
      expect(css).toMatch(new RegExp(`\\.b-${clase[1]}\\b`));
    }
  });
});
