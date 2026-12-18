import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generarJsonE2E,
  serializarJsonE2E,
  type ValorJsonE2E,
} from "../src/server/e2e-json/index.js";
import { crearBd } from "./pg.js";

/**
 * Paridad de números con el legacy: fixture `ext1` de DysTelefonica/Expedientes, rama
 * `test/parity-web-42`, commit 7eb5b90 (odd/contraste-paridad-42.md, L22 de odd/tasks/e2e-exportador.md).
 * Datos sintéticos. Los bytes van en gzip+base64 porque git normaliza el CRLF de `JSONGenerado`.
 */
const SHA256 = {
  entrada: "454f410feab6f25f2e47f9dcf1ab4a852a98f6fb2f681569e21cb3817feb44c0",
  json: "55fbae000faf5a47bfc252b1fac8ade942e9b9f7fafc07a7b8b2d372d6772cbb",
};
const HASH_REFERENCIA = "0153277574";
/** `generatedAt` de la referencia: 14:15:30 hora de Madrid (UTC+1 en diciembre). */
const META = { generadoEn: new Date("2026-12-18T13:15:30Z"), usuario: "usuario-prueba", ordinal: 36 };
const ID = 938221;

function leerFixture(nombre: string, esperado: string): Buffer {
  const bytes = gunzipSync(
    Buffer.from(
      readFileSync(new URL(`./fixtures/e2e/${nombre}.gz.b64`, import.meta.url), "utf8").trim(),
      "base64",
    ),
  );
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(esperado);
  return bytes;
}

type Fila = Record<string, unknown>;
type Entrada = {
  expedientes: (Fila & { colecciones: Record<string, Fila[]> })[];
};

const COLECCIONES = {
  anualidades: "tbexpedientesanualidades",
  hitos: "tbexpedienteshitos",
};

const bd = await crearBd();
const entrada = JSON.parse(leerFixture("ext1-input", SHA256.entrada).toString("utf8")) as Entrada;
const jsonReferencia = leerFixture("ext1-json-generado", SHA256.json);

async function insertar(tabla: string, fila: Fila) {
  const columnas = Object.keys(fila).map((c) => c.toLowerCase());
  await sql`INSERT INTO ${sql.table(`expedientes_legacy.${tabla}`)}
    (${sql.join(columnas.map((c) => sql.id(c)))})
    VALUES (${sql.join(Object.values(fila).map((v) => sql`${v}`))})`.execute(bd.db);
}

beforeAll(async () => {
  await sql`CREATE SCHEMA lanzadera_legacy`.execute(bd.db);
  await sql`CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (
      id integer PRIMARY KEY, correousuario varchar(255), nombre varchar(255))`.execute(bd.db);
  await insertar("tbestados", { IDEstado: 1, Estado: "Adjudicado" });
  for (const e of entrada.expedientes) {
    const { key: _key, colecciones, ...cabecera } = e;
    // El Access asignó 102 al generar (`AssignMissingOrdinals`).
    await insertar("tbexpedientes", { ...cabecera, OrdinalE2E: 102 });
    for (const [clave, tabla] of Object.entries(COLECCIONES)) {
      for (const fila of colecciones[clave] ?? []) await insertar(tabla, fila);
    }
  }
});

afterAll(async () => {
  await bd.cerrar();
});

describe("paridad de números con el JSONGenerado y el HashDetectado del legacy (ext1)", () => {
  it("el JSON es idéntico byte a byte al que guarda el Access, con notación científica incluida", async () => {
    const r = await generarJsonE2E(bd.db, [ID], META);
    const bytes = Buffer.from(r.json, "utf8");
    expect(bytes.length).toBe(jsonReferencia.length);
    expect(bytes.equals(jsonReferencia)).toBe(true);
  });

  it("el HashDetectado es 0153277574", async () => {
    const r = await generarJsonE2E(bd.db, [ID], META);
    expect(r.hash).toBe(HASH_REFERENCIA);
  });
});

describe("texto de un número (CStr de un Double de VBA, observado en ext1)", () => {
  const una = (valor: ValorJsonE2E) =>
    serializarJsonE2E([{ x: valor }], { ...META, ordinal: 1 })
      .split("\r\n")
      .find((l) => l.startsWith('   "x": '))
      ?.slice(8)
      .replace(/,$/, "");

  const OBSERVADOS: [number, string][] = [
    [1e15, "1E+15"],
    [1.5e20, "1.5E+20"],
    [-1e15, "-1E+15"],
    [1.23e16, "1.23E+16"],
    [1e100, "1E+100"],
    [1e30, "1E+30"],
    [999999999999999, "999999999999999"],
    [100000000000000, "100000000000000"],
    [123456789012345, "123456789012345"],
    [0.0001, "0.0001"],
    [0.00099, "0.00099"],
    [1e-10, "0.0000000001"],
    [-0.0001, "-0.0001"],
    [1.5e-7, "0.00000015"],
    [1e-15, "0.000000000000001"],
    [1e-20, "1E-20"],
    [1.5e-30, "1.5E-30"],
    [1e-100, "1E-100"],
    [0, "0"],
    [12345.6789, "12345.6789"],
    [0.001, "0.001"],
    [0.000123456, "0.000123456"],
  ];

  it.each(OBSERVADOS)("%s se escribe %s", (n, texto) => {
    expect(una(n)).toBe(texto);
  });

  it("redondea a 15 cifras significativas y quita los ceros finales", () => {
    expect(una(0.1 + 0.2)).toBe("0.3");
    expect(una(1 / 3)).toBe("0.333333333333333");
    expect(una(1234567890123456)).toBe("1.23456789012346E+15");
    expect(una(999999999999999.9)).toBe("1E+15");
  });

  it("rechaza los valores entre 1E-20 y 1E-15, que la referencia no cubre, y los no finitos", () => {
    expect(() => una(1e-17)).toThrow(/no contrasta/);
    expect(() => una(1.5e-16)).toThrow(/no contrasta/);
    expect(() => una(Number.NaN)).toThrow();
    expect(() => una(Number.POSITIVE_INFINITY)).toThrow();
  });
});
