import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leer = (nombre: string) => readFileSync(new URL(`../${nombre}`, import.meta.url), "utf8");
const comun = leer("comun.css");
const letra = leer("letra.css");

/* La tipografía corporativa: dos pesos servidos por la puerta y una única definición de la familia del texto. */

describe("@font-face", () => {
  const reglas = letra.match(/@font-face\s*{[^}]*}/g) ?? [];

  it("hay una regla por peso, 400 y 500, y ninguna más", () => {
    expect(reglas).toHaveLength(2);
    const pesos = reglas.map((r: string) => /font-weight:\s*(\d+)/.exec(r)?.[1]);
    expect(pesos.sort()).toEqual(["400", "500"]);
  });

  it("cada una carga su fichero de la puerta, en woff2, y no bloquea el texto", () => {
    for (const peso of ["400", "500"]) {
      const regla = reglas.find((r: string) => r.includes(`font-weight: ${peso}`)) ?? "";
      expect(regla).toContain('font-family: "Telefonica Sans"');
      expect(regla).toContain(`src: url("/-/letra/telefonica-sans-${peso}.woff2") format("woff2")`);
      expect(regla).toContain("font-display: swap");
      // Solo la puerta: sin una copia local que obligue a llevar el fichero al repositorio.
      expect(regla).not.toMatch(/local\(/);
    }
  });
});

describe("los grosores que no existen", () => {
  it("600, 700 y 800 usan el medio: el navegador no engorda la letra", () => {
    expect(letra).toContain("font-weight: 500 800;");
  });
});

describe("la familia del texto", () => {
  it("se define una vez, con la de antes como respaldo y detrás de la corporativa", () => {
    const definiciones = letra.match(/--letra:[^;]*;/g) ?? [];
    expect(definiciones).toHaveLength(1);
    expect(definiciones[0]?.replace(/\s+/g, " ")).toBe(
      '--letra: "Telefonica Sans", "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;',
    );
  });

  it("el cuerpo de comun.css la usa y las hojas de las aplicaciones no la repiten", () => {
    expect(comun).toContain("var(--letra)");
    expect(comun).not.toContain('"Segoe UI"');
    expect(comun).toMatch(/@import\s+["']\.\/letra\.css["']/);
  });
});
