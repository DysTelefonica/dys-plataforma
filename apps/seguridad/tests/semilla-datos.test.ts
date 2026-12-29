import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generarDatos, TIPOS_REGISTRO } from "../src/server/seed-datos.js";

type FormaColumna = { nombre: string; tipo: string; nulo: boolean };
type FormaTabla = { columnas: FormaColumna[] };

const ESQUEMA: Record<string, FormaTabla> = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures", "esquema-legacy.json"), "utf8"),
);

describe("datos de la semilla", () => {
  const datos = generarDatos();

  it("los correos de la semilla acaban en .test o .invalid", () => {
    const correos = Object.values(datos)
      .flat()
      .flatMap((fila) => Object.values(fila))
      .filter((valor) => typeof valor === "string" && valor.includes("@"));
    expect(correos.length).toBeGreaterThan(0);
    for (const correo of correos) {
      expect(correo).toMatch(/^[^@\s]+@[^@\s]+\.(?:test|invalid)$/);
    }
  });

  it("siembra los 21 tipos certificados sin el ID 14 y al menos un registro en cada tabla de tipo", () => {
    const ids = TIPOS_REGISTRO.map((t) => t.idtiporegistro);
    expect(ids).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22,
    ]);
    expect(ids).not.toContain(14);
    expect(datos["seguridad_legacy.tb0tiporegistros"]).toHaveLength(21);

    for (const tipo of TIPOS_REGISTRO) {
      const tabla = `seguridad_legacy.${tipo.nombretabla}`;
      const filas = datos[tabla];
      expect(filas?.length ?? 0, tabla).toBeGreaterThanOrEqual(1);
    }
  });

  it("respeta el contrato DDL (tablas, columnas, longitudes varchar y Sí/No de 2 caracteres)", () => {
    for (const [tabla, filas] of Object.entries(datos)) {
      const forma = ESQUEMA[tabla];
      expect(forma, `tabla desconocida: ${tabla}`).toBeDefined();
      const columnas = new Map(forma?.columnas.map((c) => [c.nombre, c]));
      for (const fila of filas) {
        for (const [col, valor] of Object.entries(fila)) {
          const def = columnas.get(col);
          expect(def, `${tabla}.${col} no existe en el DDL`).toBeDefined();
          if (typeof valor === "string" && def) {
            const m = /^character varying\((\d+)\)$/.exec(def.tipo);
            if (m) {
              expect(valor.length, `${tabla}.${col} supera ${m[1]} caracteres`).toBeLessThanOrEqual(
                Number(m[1]),
              );
            }
            if (def.tipo === "character varying(2)") {
              expect(["Sí", "No"]).toContain(valor);
            }
          }
        }
      }
    }
  });

  it("los adjuntos siguen la convención <2 dígitos tipo>_<5 dígitos id>.<ext>", () => {
    const adjuntos = datos["seguridad_legacy.tb0adjuntos"] ?? [];
    expect(adjuntos.length).toBeGreaterThan(0);
    for (const adj of adjuntos) {
      expect(adj.nombreadjunto).toMatch(/^\d{2}_\d{5}\.[a-z0-9]+$/);
    }
  });
});
