import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TIPOS_REGISTRO } from "../src/server/seed-datos.js";
import {
  esIdTipoValido,
  IDS_TIPOS_CERTIFICADOS,
  OPCIONES_MODO_CORRESPONDENCIA,
  obtenerCampoDeTipo,
  obtenerTipo,
  TIPOS_CERTIFICADOS,
  TIPOS_POR_ID,
} from "../src/shared/tipos.js";

const IDENTIFICADOR_SQL = /^[a-z][a-z0-9_]*$/;

describe("static allowlist of the 21 certified record types", () => {
  it("contains exactly 21 types with IDs 1..13 and 15..22, and excludes ID 14", () => {
    expect(TIPOS_CERTIFICADOS).toHaveLength(21);
    expect(IDS_TIPOS_CERTIFICADOS).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22,
    ]);
    expect(esIdTipoValido(14)).toBe(false);
    expect(obtenerTipo(14)).toBeUndefined();
    expect(TIPOS_POR_ID.has(14)).toBe(false);
    expect(esIdTipoValido(0)).toBe(false);
    expect(esIdTipoValido(23)).toBe(false);
    expect(esIdTipoValido(1.5)).toBe(false);
  });

  it("is deeply frozen so runtime code cannot mutate SQL identifiers", () => {
    expect(Object.isFrozen(TIPOS_CERTIFICADOS)).toBe(true);
    expect(Object.isFrozen(IDS_TIPOS_CERTIFICADOS)).toBe(true);
    expect(Object.isFrozen(OPCIONES_MODO_CORRESPONDENCIA)).toBe(true);
    for (const tipo of TIPOS_CERTIFICADOS) {
      expect(Object.isFrozen(tipo)).toBe(true);
      expect(Object.isFrozen(tipo.campos)).toBe(true);
      for (const campo of tipo.campos) {
        expect(Object.isFrozen(campo)).toBe(true);
        if (campo.opcionesEstaticas) {
          expect(Object.isFrozen(campo.opcionesEstaticas)).toBe(true);
        }
      }
    }
  });

  it("uses only safe lowercase ASCII SQL identifiers across all tables and columns", () => {
    const tablas = new Set<string>();
    for (const tipo of TIPOS_CERTIFICADOS) {
      expect(tipo.tabla).toMatch(IDENTIFICADOR_SQL);
      expect(tipo.pk).toMatch(IDENTIFICADOR_SQL);
      expect(tipo.asunto).toMatch(IDENTIFICADOR_SQL);
      expect(tipo.notas).toMatch(IDENTIFICADOR_SQL);
      expect(tipo.fecha).toMatch(IDENTIFICADOR_SQL);
      if (tipo.subtipo !== null) expect(tipo.subtipo).toMatch(IDENTIFICADOR_SQL);
      expect(tablas.has(tipo.tabla)).toBe(false);
      tablas.add(tipo.tabla);

      const columnas = new Set<string>();
      for (const campo of tipo.campos) {
        expect(campo.columna).toMatch(IDENTIFICADOR_SQL);
        expect(columnas.has(campo.columna)).toBe(false);
        columnas.add(campo.columna);
      }
    }
  });

  it("matches TIPOS_REGISTRO in seed-datos.ts for every table, PK, asunto, notas, fecha and subtipo", () => {
    expect(TIPOS_CERTIFICADOS).toHaveLength(TIPOS_REGISTRO.length);
    for (const semilla of TIPOS_REGISTRO) {
      const def = obtenerTipo(semilla.idtiporegistro);
      expect(def, `missing type ${semilla.idtiporegistro}`).toBeDefined();
      expect(def?.tabla).toBe(semilla.nombretabla);
      expect(def?.pk).toBe(semilla.nombreid);
      expect(def?.asunto).toBe(semilla.nombrecampoasunto);
      expect(def?.notas).toBe(semilla.nombrecamponotas);
      expect(def?.fecha).toBe(semilla.nombrecampofecha);
      expect(def?.subtipo).toBe(semilla.nombrecamposubtiporegistro);
      expect(def?.nombreFormulario).toBe(semilla.nombreformulario);
    }
  });

  it("matches every table and column declared in 0001_seguridad_legacy.ts DDL", () => {
    const ddl = readFileSync(
      resolve(import.meta.dirname, "../src/server/migrations/replica/0001_seguridad_legacy.ts"),
      "utf8",
    );

    const columnasPorTabla = new Map<string, Set<string>>();
    const regexTabla = /CREATE TABLE seguridad_legacy\.([a-z0-9_]+) \(\\n([^"']+)\\n\)/g;
    for (const match of ddl.matchAll(regexTabla)) {
      const tabla = match[1];
      const cuerpo = match[2];
      if (!tabla || !cuerpo) continue;
      const cols = new Set<string>();
      for (const linea of cuerpo.split("\\n")) {
        const colMatch = /^\s*"?([a-z0-9_ó]+)"?\s+/i.exec(linea);
        if (colMatch?.[1]) cols.add(colMatch[1]);
      }
      columnasPorTabla.set(tabla, cols);
    }

    for (const tipo of TIPOS_CERTIFICADOS) {
      const cols = columnasPorTabla.get(tipo.tabla);
      expect(cols, `table ${tipo.tabla} not found in replica DDL`).toBeDefined();
      expect(cols?.has(tipo.pk), `missing pk ${tipo.pk} in ${tipo.tabla}`).toBe(true);
      expect(cols?.has(tipo.asunto), `missing asunto ${tipo.asunto} in ${tipo.tabla}`).toBe(true);
      expect(cols?.has(tipo.notas), `missing notas ${tipo.notas} in ${tipo.tabla}`).toBe(true);
      expect(cols?.has(tipo.fecha), `missing fecha ${tipo.fecha} in ${tipo.tabla}`).toBe(true);
      if (tipo.subtipo) {
        expect(cols?.has(tipo.subtipo), `missing subtipo ${tipo.subtipo} in ${tipo.tabla}`).toBe(
          true,
        );
      }
      for (const campo of tipo.campos) {
        expect(cols?.has(campo.columna), `missing extra ${campo.columna} in ${tipo.tabla}`).toBe(
          true,
        );
      }
    }
  });

  it("includes static delivery modes for ID 13 correspondence and list fields for ID 22 normativas", () => {
    const corr = obtenerTipo(13);
    expect(corr).toBeDefined();
    if (!corr) return;
    const entrada = obtenerCampoDeTipo(corr, "modoentradacorrespondencia");
    const salida = obtenerCampoDeTipo(corr, "modosalidacorrespondencia");
    expect(entrada?.tipo).toBe("lista");
    expect(entrada?.opcionesEstaticas).toEqual(["Correo Postal", "Mano", "Buzón"]);
    expect(salida?.tipo).toBe("lista");
    expect(salida?.opcionesEstaticas).toEqual(["Correo Postal", "Mano", "Buzón"]);

    const normativas = obtenerTipo(22);
    expect(normativas).toBeDefined();
    if (!normativas) return;
    expect(obtenerCampoDeTipo(normativas, "clasificacionauditoria")?.tipo).toBe("lista");
    expect(obtenerCampoDeTipo(normativas, "soportenormativa")?.tipo).toBe("lista");
  });
});
