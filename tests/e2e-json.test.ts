import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cargarFamiliaE2E,
  generarJsonE2E,
  hashE2E,
  payloadCanonicoE2E,
  serializarJsonE2E,
  type ValorJsonE2E,
} from "../src/server/e2e-json/index.js";
import { crearBd } from "./pg.js";

/**
 * Paridad con el legacy: referencia generada por Automatización con el VBA de 00_EXPEDIENTES
 * (https://github.com/DysTelefonica/expedientes-web/issues/42#issuecomment-7839871246, copia en
 * odd/referencia-paridad-42.md). Datos sintéticos. Los bytes se guardan en gzip+base64 porque el
 * CRLF de `JSONGenerado` no sobrevive a la normalización de finales de línea de git.
 */
const SHA256 = {
  seed: "ffe2a1adcd1f15188c42e187e02cb94cd95f41f4d18de5f290a07941c816cae3",
  json: "634954262d00a83b552aef02a108b633973eb860f977c8f330a09092cab14e9f",
  payload: "c72663851d6e68612eb637215bd694d531f10a6a3ae5f89316b3b92857b129d6",
};

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

function leerFixture(nombre: string, esperado: string): Buffer {
  const bytes = gunzipSync(
    Buffer.from(
      readFileSync(new URL(`./fixtures/e2e/${nombre}.gz.b64`, import.meta.url), "utf8").trim(),
      "base64",
    ),
  );
  expect(sha256(bytes)).toBe(esperado);
  return bytes;
}

type Fila = Record<string, unknown>;
type Semilla = {
  usuarios: Fila[];
  lookups: Record<string, Fila[]>;
  expedientes: (Fila & { colecciones: Record<string, Fila | Fila[]> })[];
};

/** Instante del `Now` de la referencia: 12:50:11 hora de Madrid (UTC+1 en diciembre). */
const META = { generadoEn: new Date("2026-12-18T11:50:11Z"), usuario: "usuario-prueba", ordinal: 36 };
/** El Access los asignó al generar (`AssignMissingOrdinals`); en la siembra eran nulos. */
const ORDINALES = [102, 103, 104];

const LOOKUPS = {
  comerciales: "tbcomerciales",
  lugares: "tblugaresejecucion",
  pecal: "tbpecal",
  racs: "tbracs",
  suministradores: "tbsuministradores",
};
const COLECCIONES = {
  anualidades: "tbexpedientesanualidades",
  comerciales: "tbexpedientescomerciales",
  lugaresEjecucion: "tbexpedienteslugaresejecucion",
  pecal: "tbexpedientespecal",
  racs: "tbexpedientesracs",
  responsables: "tbexpedientesresponsables",
  suministradores: "tbexpedientessuministradores",
  modificados: "tbexpedientesmodificados",
  hitos: "tbexpedienteshitos",
};

const bd = await crearBd();
const semilla = JSON.parse(leerFixture("seed-data", SHA256.seed).toString("utf8")) as Semilla;
const jsonReferencia = leerFixture("json-generado", SHA256.json);
const payloadReferencia = leerFixture("payload-canonico", SHA256.payload);

async function insertar(tabla: string, fila: Fila) {
  const columnas = Object.keys(fila).map((c) => c.toLowerCase());
  await sql`INSERT INTO ${sql.table(`expedientes_legacy.${tabla}`)}
    (${sql.join(columnas.map((c) => sql.id(c)))})
    VALUES (${sql.join(Object.values(fila).map((v) => sql`${v}`))})`.execute(bd.db);
}

beforeAll(async () => {
  // Lanzadera no está en la réplica: la persona de cada responsable vive en su propio esquema.
  await sql`CREATE SCHEMA lanzadera_legacy`.execute(bd.db);
  await sql`CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (
      id integer PRIMARY KEY, correousuario varchar(255), nombre varchar(255))`.execute(bd.db);
  for (const u of semilla.usuarios) {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
      VALUES (${u.ID}, ${u.CorreoUsuario}, ${u.Nombre})`.execute(bd.db);
  }
  await insertar("tbestados", { IDEstado: 1, Estado: "Adjudicado" });
  for (const [clave, tabla] of Object.entries(LOOKUPS)) {
    for (const fila of semilla.lookups[clave] ?? []) await insertar(tabla, fila);
  }
  for (const [i, e] of semilla.expedientes.entries()) {
    const { key: _key, colecciones, ...cabecera } = e;
    await insertar("tbexpedientes", { ...cabecera, OrdinalE2E: ORDINALES[i] });
    for (const [clave, tabla] of Object.entries(COLECCIONES)) {
      for (const fila of [colecciones[clave] ?? []].flat()) await insertar(tabla, fila);
    }
  }
});

afterAll(async () => {
  await bd.cerrar();
});

const IDS = [938208, 938209, 938210];

describe("paridad con el JSONGenerado y el HashDetectado del legacy", () => {
  it("el JSON de la familia es idéntico byte a byte al que guarda E2EQueue_EnqueueFamilySnapshot", async () => {
    const miembros = await cargarFamiliaE2E(bd.db, IDS);
    const json = serializarJsonE2E(miembros, META);
    const bytes = Buffer.from(json, "utf8");
    expect(sha256(bytes)).toBe(SHA256.json);
    expect(bytes.equals(jsonReferencia)).toBe(true);
  });

  it("el payload canónico es idéntico byte a byte al de la referencia", async () => {
    const miembros = await cargarFamiliaE2E(bd.db, IDS);
    expect(Buffer.from(payloadCanonicoE2E(miembros), "utf8").equals(payloadReferencia)).toBe(true);
  });

  it("el hash del payload es 0342645357", () => {
    expect(hashE2E(payloadReferencia.toString("utf8"))).toBe("0342645357");
  });

  it("con aritmética entera exacta saldría 0363685483: por eso se emula el Double del VBA", () => {
    let h = 216613626n;
    for (const b of payloadReferencia) h = ((h + BigInt(b)) * 16777619n) % 1000000007n;
    expect(String(h).padStart(10, "0")).toBe("0363685483");
  });

  it("generarJsonE2E devuelve JSON, payload y hash a la vez", async () => {
    const r = await generarJsonE2E(bd.db, IDS, META);
    expect(r.json).toBe(jsonReferencia.toString("utf8"));
    expect(r.payloadCanonico).toBe(payloadReferencia.toString("utf8"));
    expect(r.hash).toBe("0342645357");
  });

  it("los miembros salen por Nz(OrdinalE2E, 2147483647) y luego IDExpediente", async () => {
    // Último test: reasigna los ordinales de la semilla.
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL
      WHERE idexpediente IN (938208, 938209)`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 7
      WHERE idexpediente = 938210`.execute(bd.db);
    const miembros = await cargarFamiliaE2E(bd.db, [938209, 938210, 938208]);
    expect(miembros.map((m) => m.idexpediente)).toEqual([938210, 938208, 938209]);
  });
});

describe("serialización de valores (reglas de JsonConverter.ConvertToJson)", () => {
  const una = (valor: ValorJsonE2E) =>
    serializarJsonE2E([{ x: valor }], { ...META, ordinal: 1 })
      .split("\r\n")
      .find((l) => l.startsWith('   "x": '))
      ?.slice(8)
      .replace(/,$/, "");

  it("escapa comillas, barra invertida, CR, LF, TAB, \\b, \\f y controles; no la barra ni lo no ASCII", () => {
    expect(una('a"b\\c/d\re\nf\tg\bh\fi\u001fj\u0000 ñÁ¡€')).toBe(
      '"a\\"b\\\\c/d\\re\\nf\\tg\\bh\\fi\\u001Fj\\u0000 ñÁ¡€"',
    );
  });

  it("deja las comillas simples sin duplicar", () => {
    expect(una("O'Brien 's'")).toBe("\"O'Brien 's'\"");
  });

  it("emite como número, sin comillas, un texto de 16 a 100 caracteres de [0-9.Ee]", () => {
    expect(una("1234567890123456")).toBe("1234567890123456");
    expect(una("123456789012345")).toBe('"123456789012345"');
    expect(una("12345678901234x6")).toBe('"12345678901234x6"');
  });

  it("escribe los números con punto y hasta 15 cifras significativas", () => {
    expect(una(1234.56)).toBe("1234.56");
    expect(una(0.125)).toBe("0.125");
    expect(una(12345678.9)).toBe("12345678.9");
    expect(una(0)).toBe("0");
    expect(una(2147483647)).toBe("2147483647");
    expect(una(0.1 + 0.2)).toBe("0.3");
    expect(una(-5.5)).toBe("-5.5");
  });

  it("rechaza un número que el VBA escribiría en notación científica", () => {
    expect(() => una(1e15)).toThrow(/notación científica/);
    expect(() => una(0.000001)).toThrow(/notación científica/);
    expect(() => una(Number.NaN)).toThrow();
  });

  it("deja nulo como null y una colección vacía como [ CRLF sangría ]", () => {
    expect(una(null)).toBe("null");
    const t = serializarJsonE2E([{ x: [] }], { ...META, ordinal: 1 });
    expect(t).toContain('   "x": [\r\n   ]');
  });

  it("sangra con un espacio por nivel y CRLF, y escribe meta en el orden del legacy", () => {
    const t = serializarJsonE2E([], {
      generadoEn: new Date("2026-07-01T10:00:05Z"),
      usuario: "u",
      ordinal: 5,
    });
    expect(t).toBe(
      [
        "{",
        ' "meta": {',
        '  "apiVersion": "1.0",',
        '  "generatedAt": "2026-07-01T12:00:05.000Z",',
        '  "generator": "ExportadorJSON v1.0",',
        '  "user": "u",',
        '  "totalExpedientes": 0,',
        '  "IDExportacion": 5,',
        '  "IDBatch": 5',
        " },",
        ' "data": [',
        " ]",
        "}",
      ].join("\r\n"),
    );
  });
});

describe("hash canónico", () => {
  it("quita las claves excluidas en cualquier nivel y sin distinguir mayúsculas, y no deja sangría", () => {
    const miembros = [
      { IDExpediente: 1, OrdinalE2E: 2, a: "x", hijos: [{ HashActual: "h", b: 1, META: {} }] },
    ];
    expect(payloadCanonicoE2E(miembros)).toBe('[{"a":"x","hijos":[{"b":1}]}]');
  });

  it("da 10 dígitos con ceros a la izquierda y trabaja sobre los bytes UTF-8", () => {
    expect(hashE2E("")).toBe("0216613626");
    expect(hashE2E("ñ")).not.toBe(hashE2E("n"));
    expect(hashE2E("abc")).toMatch(/^\d{10}$/);
  });
});
