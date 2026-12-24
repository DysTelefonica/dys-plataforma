import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compararEsquemas, type Esquema, leerEsquema } from "./contrato-legacy.js";
import { type BdTemporal, crearBd } from "./pg.js";

const REFERENCIA = new URL("./fixtures/esquema-legacy.json", import.meta.url);

describe("contrato de expedientes_legacy (contrato PostgreSQL pactado con SANEAMIENTO)", () => {
  let bd: BdTemporal;
  let actual: Esquema;
  beforeAll(async () => {
    bd = await crearBd();
    actual = await leerEsquema(bd);
    if (process.env.ACTUALIZAR_ESQUEMA_LEGACY === "1") {
      writeFileSync(REFERENCIA, `${JSON.stringify(actual, null, 2)}\n`);
    }
  });
  afterAll(async () => {
    await bd?.cerrar();
  });

  const referencia = (): Esquema => JSON.parse(readFileSync(REFERENCIA, "utf8"));
  const copia = (): Esquema => structuredClone(referencia());

  it("la base migrada coincide con la referencia certificada", () => {
    expect(compararEsquemas(referencia(), actual)).toEqual([]);
  });

  it("rechaza una columna eliminada", () => {
    const ref = referencia();
    const roto = copia();
    roto.tbexpedientes?.columnas.splice(1, 1);
    const nombre = ref.tbexpedientes?.columnas[1]?.nombre;
    const r = compararEsquemas(ref, roto);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain(`tbexpedientes.${nombre}: la columna se ha eliminado o renombrado`);
    expect(r[0]).toContain("contrato PostgreSQL pactado con SANEAMIENTO");
  });

  it("rechaza una tabla eliminada, un tipo, una nulabilidad o un defecto cambiados", () => {
    const roto = copia();
    delete roto.tbcpv;
    const col = roto.tbestados?.columnas[1];
    if (!col) throw new Error("tbestados sin columnas");
    col.tipo = "text";
    col.nulo = !col.nulo;
    col.defecto = "'x'::text";
    const r = compararEsquemas(referencia(), roto).join("\n");
    expect(r).toContain("tbcpv: la tabla se ha eliminado o renombrado");
    expect(r).toContain("el tipo era");
    expect(r).toContain("NULL y ahora");
    expect(r).toContain("el valor por defecto era");
  });

  it("rechaza un cambio de clave primaria o de identidad", () => {
    const roto = copia();
    if (!roto.tbcpv) throw new Error("falta tbcpv");
    roto.tbcpv.clavePrimaria = ["cpv"];
    const id = roto.tbcpv.columnas[0];
    if (!id) throw new Error("tbcpv sin columnas");
    id.identidad = false;
    const r = compararEsquemas(referencia(), roto).join("\n");
    expect(r).toContain("tbcpv: la clave primaria era");
    expect(r).toContain("cambia la columna de identidad");
  });

  it("rechaza un cambio en las claves foráneas", () => {
    const roto = copia();
    const fk = roto.tbexpedientesracs?.clavesForaneas[0];
    if (!fk) throw new Error("tbexpedientesracs sin clave foránea");
    fk.definicion = fk.definicion.replace(" ON DELETE CASCADE", "");
    const r = compararEsquemas(referencia(), roto);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("tbexpedientesracs: las claves foráneas eran");
    expect(r[0]).toContain("contrato PostgreSQL pactado con SANEAMIENTO");
  });

  it("rechaza una columna NOT NULL sin valor por defecto", () => {
    const roto = copia();
    roto.tbestados?.columnas.push({
      nombre: "nueva",
      tipo: "integer",
      nulo: false,
      defecto: null,
      identidad: false,
      noOdbc: false,
    });
    const r = compararEsquemas(referencia(), roto);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("tbestados.nueva: columna NOT NULL sin valor por defecto");
    expect(r[0]).toContain("contrato PostgreSQL pactado con SANEAMIENTO");
  });

  it("rechaza una columna nueva con un tipo que Access no lee por ODBC", () => {
    const roto = copia();
    roto.tbestados?.columnas.push({
      nombre: "extra",
      tipo: "jsonb",
      nulo: true,
      defecto: null,
      identidad: false,
      noOdbc: true,
    });
    const r = compararEsquemas(referencia(), roto);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("tbestados.extra: el tipo jsonb no se puede leer por ODBC");
  });

  it("una columna nullable o con defecto solo pide actualizar la referencia", () => {
    const roto = copia();
    roto.tbestados?.columnas.push(
      { nombre: "nota", tipo: "text", nulo: true, defecto: null, identidad: false, noOdbc: false },
      { nombre: "n", tipo: "integer", nulo: false, defecto: "0", identidad: false, noOdbc: false },
    );
    const r = compararEsquemas(referencia(), roto);
    expect(r).toHaveLength(1);
    expect(r[0]).toContain("tests/fixtures/esquema-legacy.json en el mismo PR");
    expect(r[0]).toContain("contrato PostgreSQL pactado con SANEAMIENTO");
  });
});
