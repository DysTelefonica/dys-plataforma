import ExcelJS from "exceljs";
import {
  type CompiledQuery,
  type DatabaseConnection,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import { describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { libroDeResultados } from "../src/server/resultados-catalogo.js";
import { guardarRespuestaSchema } from "../src/shared/catalogo.js";
import { inventado } from "./catalogo-inventado.js";

describe("comentarios del catálogo", () => {
  it.each(["\u202e", "\u200b", "\u2066", "\u200d"])("comprueba el texto %j", (marca) => {
    expect(
      guardarRespuestaSchema.safeParse({ decision: null, comentario: `Texto${marca}de prueba` })
        .success,
    ).toBe(false);
  });
  it.each(["Información: áéíóú ñ", "Primera línea\nSegunda\tcolumna", "Familia 👩‍👩‍👧‍👦"])(
    "conserva %s",
    (comentario) => {
      expect(guardarRespuestaSchema.parse({ decision: "queda", comentario }).comentario).toBe(
        comentario,
      );
    },
  );
});

it("el libro conserva los textos de las respuestas como texto", async () => {
  const textos = ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "'Texto", "Una respuesta."];
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () =>
        new (class extends DummyDriver {
          override async acquireConnection(): Promise<DatabaseConnection> {
            return {
              executeQuery: async <R>(consulta: CompiledQuery) => {
                const rows = consulta.sql.includes('"catalogo_participantes"')
                  ? [{ usuario_id: "prueba", nombre: "Persona Prueba01", terminado_en: null }]
                  : textos.map((comentario, n) => ({
                      usuario_id: "prueba",
                      funcion_id: `INV-${String(n + 1).padStart(3, "0")}`,
                      decision: "queda",
                      comentario,
                      version: "2027-001",
                    }));
                return { rows: rows as R[] };
              },
              streamQuery: (await super.acquireConnection()).streamQuery,
            };
          }
        })(),
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  const catalogo = inventado("alfa");
  const funcion = catalogo.funciones[0];
  if (!funcion) throw new Error("Falta la función de prueba.");
  catalogo.funciones = textos.map((_, n) => ({
    ...funcion,
    id: `INV-${String(n + 1).padStart(3, "0")}`,
  }));
  const { libro, filas } = await libroDeResultados(db, "alfa", catalogo);
  const leido = new ExcelJS.Workbook();
  await leido.xlsx.load(libro as unknown as Parameters<typeof leido.xlsx.load>[0]);
  expect(filas).toBe(textos.length);
  const hoja = leido.worksheets[0];
  if (!hoja) throw new Error("Falta la hoja de prueba.");
  textos.forEach((texto, n) => {
    const celda = hoja.getRow(n + 3).getCell(6);
    expect(celda.value).toBe(texto);
    expect(celda.type).toBe(ExcelJS.ValueType.String);
    expect(celda.formula).toBeUndefined();
  });
  await db.destroy();
});
