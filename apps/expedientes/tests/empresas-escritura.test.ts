import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { createDb } from "../src/server/db.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import { sembrar } from "../src/server/seed-datos.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta, edición y baja de las empresas (`tbsuministradores`, Gestor de entidades), fixture primero: los datos son los
 * de uat/datos/preparacion-empresas.sql (la misma preparación que la UAT) y cada regla se prueba con su caso feliz,
 * sus tristes (comprobando que no se escribe nada) y sus límites. Los mensajes son los literales de
 * classes/SuministradorOperaciones.cls (Registrar :32, :36, :55 y :75, MotivoEliminarNoOK :208), copiados aquí a
 * propósito para no depender de la implementación, y el de «en uso» es el de la web (L4 (2) de
 * odd/tasks/fase3-catalogos.md: qué aplicación y cuántas filas).
 */

const E = {
  editar: 99700001,
  borrar: 99700002,
  otra: 99700003,
  enExpedientes: 99700004,
  hpsUsuario: 99700005,
  hpsEmpresa: 99700006,
  histUsuario: 99700007,
  histEmpresa: 99700008,
  sica: 99700009,
  subUsuario: 99700010,
  subTramitadora: 99700011,
  solUsuario: 99700012,
  solTramitadora: 99700013,
  riesgos: 99700014,
  varias: 99700015,
  sinCambios: 99700016,
  familia: 99700017,
  control: 99700018,
  sinNemotecnicoA: 99700019,
  sinNemotecnicoB: 99700020,
  juridica: 99700021,
  vinculoYJuridica: 99700022,
  soloReparto: 99700029,
} as const;

const SOLO_TRAMITADORES = "Solo las personas tramitadoras pueden modificar las entidades.";
const SOLO_LECTURA = "Solo lectura: estás viendo como otra persona";
const SIN_CAMBIOS = "No hay cambios que guardar";
const NO_ENCONTRADO = "No se ha encontrado ese registro.";
const FALTA_NOMBRE = "Falta el campo Nombre";
const FALTA_CIF = "Falta el campo CIF";
const CIF_REPETIDO = "Ese CIF de Suministrador ya está registrado";
const NEMOTECNICO_REPETIDO = "Ese Nemotécnico de Suministrador ya está registrado";
const enUso = (detalle: string) =>
  `Esta empresa está en uso y no se puede eliminar: se usa ${detalle}.`;

/** Una empresa nueva: los CIF «UATN-…» se retiran al terminar cada prueba. */
const NUEVA = { nombre: "UAT alta", cif: "UATN-0001" };
/** La fila 01 del fixture, tal como el formulario la manda. */
const ORIGINAL = {
  nombre: "UAT emp libre editar",
  cif: "UATE-0001",
  nemotecnico: "UATE01",
  direccion: "Calle Ficticia 1",
  cp: "28001",
  ciudad: "Madrid",
  tramitadoraHps: "No",
};
const FAMILIA = {
  nombre: "UAT emp familia E2E",
  cif: "UATE-0017",
  nemotecnico: "UATE17",
  tramitadoraHps: "No",
};

let bd: BdTemporal;
let app: FastifyInstance;
let tramitadora: { cookie: string };
/** Expedientes avisados a E2E (el puerto de aviso del app de la prueba solo anota la llamada). */
let avisos: number[] = [];
let avisoFalla = false;
const puertoAviso: PuertoAvisoCambioE2E = {
  async avisar({ expediente }) {
    avisos.push(expediente);
    if (avisoFalla) throw new Error("E2E no responde");
  },
};

/** Aplica el fixture único de la parte (el de la UAT) a una base ya migrada y sembrada. */
async function aplicarFixture(url: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    const ruta = join(import.meta.dirname, "..", "uat", "datos", "preparacion-empresas.sql");
    await cliente.query(readFileSync(ruta, "utf8"));
  } finally {
    await cliente.end();
  }
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await aplicarFixture(bd.url);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  avisos = [];
  avisoFalla = false;
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    avisoCambioE2E: puertoAviso,
  });
  tramitadora = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
  // Lo que las pruebas dan de alta (CIF «UATN-…») y las filas editables, a su valor del fixture.
  await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE cif LIKE 'UATN-%' AND idsuministrador < 99700000`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nombre = 'UAT emp libre editar',
    cif = 'UATE-0001', nemotecnico = 'UATE01', direccion = 'Calle Ficticia 1', cp = '28001',
    ciudad = 'Madrid', tramitadorahps = 'No' WHERE idsuministrador = ${E.editar}`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = NULL
    WHERE idsuministrador IN (${E.sinNemotecnicoA}, ${E.sinNemotecnicoB})`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nombre = 'UAT emp familia E2E',
    cif = 'UATE-0017', nemotecnico = 'UATE17', direccion = NULL, cp = NULL, ciudad = NULL,
    tramitadorahps = 'No' WHERE idsuministrador = ${E.familia}`.execute(bd.db);
});

type Cabeceras = Record<string, string>;
const RUTA = "/api/entidades/empresas";
const alta = (cuerpo: unknown, headers: Cabeceras = tramitadora) =>
  app.inject({ method: "POST", url: RUTA, headers, payload: cuerpo as object });
const edita = (id: number | string, cuerpo: unknown, headers: Cabeceras = tramitadora) =>
  app.inject({ method: "PUT", url: `${RUTA}/${id}`, headers, payload: cuerpo as object });
const baja = (id: number | string, headers: Cabeceras = tramitadora) =>
  app.inject({ method: "DELETE", url: `${RUTA}/${id}`, headers });

type Fila = {
  idsuministrador: number;
  nombre: string | null;
  cif: string;
  descripcion: string | null;
  tramitadorahps: string | null;
  nemotecnico: string | null;
  direccion: string | null;
  cp: string | null;
  ciudad: string | null;
  consorciopropio: string | null;
};
async function fila(id: number): Promise<Fila | undefined> {
  const { rows } = await sql<Fila>`SELECT * FROM expedientes_legacy.tbsuministradores
    WHERE idsuministrador = ${id}`.execute(bd.db);
  return rows[0];
}
async function porCif(cif: string): Promise<Fila[]> {
  const { rows } = await sql<Fila>`SELECT * FROM expedientes_legacy.tbsuministradores
    WHERE cif = ${cif}`.execute(bd.db);
  return rows;
}
const cuantos = async (tabla: string, donde = sql`true`) =>
  (
    await sql<{
      n: number;
    }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)} WHERE ${donde}`.execute(bd.db)
  ).rows[0]?.n;

/** Todo lo que estas operaciones podrían tocar: las empresas, sus vínculos, las seis tablas de otras aplicaciones y la E2E. */
async function instantanea(): Promise<string> {
  const tablas = [
    "expedientes_legacy.tbsuministradores",
    "expedientes_legacy.tbexpedientessuministradores",
    "expedientes_legacy.tbjuridicas",
    "expedientes_legacy.tbexpedientes",
    "expedientes_legacy.tbexpedientesconentidades",
    "expedientes_legacy.tbe2eenlaces",
    "expedientes_legacy.tbe2ecola",
    "expedientes_legacy.tbultimocambio",
    "hpst_legacy.tbusuarios",
    "hpst_legacy.tbusuarioshistoricos",
    "hpst_legacy.tbusuariossica",
    "hpst_legacy.tbusuariossubcontratas",
    "solicitudes_hps_legacy.tbsolicitudes",
    "gestion_riesgos_legacy.tbproyectosedicionessuministradores",
  ];
  const partes: unknown[] = [];
  for (const tabla of tablas) {
    partes.push((await sql`SELECT * FROM ${sql.table(tabla)} ORDER BY 1`.execute(bd.db)).rows);
  }
  return JSON.stringify(partes);
}

/** La petición se rechaza con ese estado y mensaje y no se escribe nada en ninguna tabla ni se avisa a E2E. */
async function rechaza(
  operacion: () => Promise<LightMyRequestResponse>,
  estado: number,
  mensaje: string | RegExp,
) {
  const antes = await instantanea();
  const res = await operacion();
  expect(avisos, "no avisa a E2E").toEqual([]);
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
}

describe("alta (POST)", () => {
  it("feliz: da de alta con todos los campos por identity, responde 201 y deja la descripción y el consorcio propio vacíos", async () => {
    const res = await alta({
      nombre: "UAT alta completa",
      cif: "UATN-0002",
      nemotecnico: "UATN02",
      direccion: "Calle Ficticia 2",
      cp: "28002",
      ciudad: "Madrid",
      tramitadoraHps: "Sí",
    });
    expect(res.statusCode, res.body).toBe(201);
    const { id, ...resto } = res.json();
    expect(id).toBeGreaterThan(0);
    expect(resto).toEqual({
      nombre: "UAT alta completa",
      cif: "UATN-0002",
      nemotecnico: "UATN02",
      direccion: "Calle Ficticia 2",
      cp: "28002",
      ciudad: "Madrid",
      tramitadoraHps: "Sí",
      descripcion: null,
    });
    expect(await fila(id)).toEqual({
      idsuministrador: id,
      nombre: "UAT alta completa",
      cif: "UATN-0002",
      descripcion: null,
      tramitadorahps: "Sí",
      nemotecnico: "UATN02",
      direccion: "Calle Ficticia 2",
      cp: "28002",
      ciudad: "Madrid",
      consorciopropio: null,
    });
    expect(avisos).toEqual([]);
  });

  it("feliz: solo nombre y CIF guarda el resto a NULL y TramitadoraHPS «No»", async () => {
    const res = await alta(NUEVA);
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(res.json().id)).toMatchObject({
      nombre: "UAT alta",
      cif: "UATN-0001",
      nemotecnico: null,
      direccion: null,
      cp: null,
      ciudad: null,
      tramitadorahps: "No",
    });
  });

  it("recorta nombre, CIF y demás campos antes de guardar y comparar (S4)", async () => {
    const res = await alta({
      nombre: "  UAT recortada \t",
      cif: "  UATN-0003  ",
      nemotecnico: " UATN03 ",
      direccion: "  Calle  ",
      cp: " 28003 ",
      ciudad: " Madrid ",
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(res.json().id)).toMatchObject({
      nombre: "UAT recortada",
      cif: "UATN-0003",
      nemotecnico: "UATN03",
      direccion: "Calle",
      cp: "28003",
      ciudad: "Madrid",
    });
    // El CIF recortado es el que cuenta para el duplicado.
    await rechaza(() => alta({ nombre: "UAT otra", cif: "UATN-0003" }), 409, CIF_REPETIDO);
  });

  it("TramitadoraHPS: «Sí» y «No» se respetan (sin distinguir mayúsculas); cualquier otro valor, ausente o vacío se guarda como «No»", async () => {
    const casos: [string | null | undefined, string][] = [
      ["Sí", "Sí"],
      ["sí", "Sí"],
      ["SÍ", "Sí"],
      ["No", "No"],
      ["no", "No"],
      ["quizás", "No"],
      ["Si", "No"],
      [" Sí ", "No"],
      ["", "No"],
      [null, "No"],
      [undefined, "No"],
    ];
    for (const [i, [entrada, esperado]] of casos.entries()) {
      const res = await alta({
        nombre: `UAT trámite ${i}`,
        cif: `UATN-T${i}`,
        tramitadoraHps: entrada,
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().tramitadoraHps, String(entrada)).toBe(esperado);
      expect((await fila(res.json().id))?.tramitadorahps, String(entrada)).toBe(esperado);
    }
  });

  it("límite: nemotécnico vacío (ausente, vacío, espacios o nulo) se guarda NULL, no se comprueba y varias empresas pueden no tenerlo", async () => {
    const entradas = [undefined, "", "   ", null];
    for (const [i, nemotecnico] of entradas.entries()) {
      const res = await alta({ nombre: `UAT sin nem ${i}`, cif: `UATN-N${i}`, nemotecnico });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().nemotecnico).toBeNull();
      expect((await fila(res.json().id))?.nemotecnico).toBeNull();
    }
  });

  it("límite: apóstrofo, comillas y punto y coma en nombre, CIF y nemotécnico se guardan tal cual y repetirlos da el duplicado, no un 500 (el legacy rompía la consulta con la comilla)", async () => {
    const cuerpo = {
      nombre: 'UAT O\'Brien; "Hnos"',
      cif: "UATN-O'1;2",
      nemotecnico: "O'N1;",
    };
    const res = await alta(cuerpo);
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(res.json().id)).toMatchObject(cuerpo);
    const repetido = await alta({ ...cuerpo, nombre: "UAT O'Brien otra", nemotecnico: undefined });
    expect(repetido.statusCode, repetido.body).toBe(409);
    expect(repetido.json().error).toBe("Ese CIF de Suministrador ya está registrado");
    const nem = await alta({ nombre: "UAT O'Brien otra", cif: "UATN-O'3", nemotecnico: "o'n1;" });
    expect(nem.statusCode, nem.body).toBe(409);
    expect(nem.json().error).toBe("Ese Nemotécnico de Suministrador ya está registrado");
    expect((await porCif("UATN-O'1;2")).length).toBe(1);
    expect((await porCif("UATN-O'3")).length).toBe(0);
  });

  it("límite: el CIF y el nemotécnico distintos solo por espacios interiores o por la letra son distintos de los existentes", async () => {
    const res = await alta({ nombre: "UAT casi", cif: "UATE 0003", nemotecnico: "UATE03X" });
    expect(res.statusCode, res.body).toBe(201);
    await baja(res.json().id);
  });

  it("triste: nombre vacío, de espacios o con solo tabuladores → «Falta el campo Nombre» y no escribe", async () => {
    for (const nombre of ["", "   ", "\t\n"]) {
      await rechaza(() => alta({ nombre, cif: "UATN-0004" }), 409, FALTA_NOMBRE);
    }
  });

  it("triste: CIF vacío o de espacios → «Falta el campo CIF» y no escribe; si faltan los dos, el primero es el nombre", async () => {
    for (const cif of ["", "   "]) {
      await rechaza(() => alta({ nombre: "UAT sin CIF", cif }), 409, FALTA_CIF);
    }
    await rechaza(() => alta({ nombre: "", cif: "" }), 409, FALTA_NOMBRE);
  });

  it("triste: sin el campo nombre o sin el campo CIF, o con campos que el formulario no tiene (descripción, consorcio propio), es un cuerpo no válido (400)", async () => {
    await rechaza(() => alta({ cif: "UATN-0005" }), 400, /^Parámetros no válidos/);
    await rechaza(() => alta({ nombre: "UAT sin CIF" }), 400, /^Parámetros no válidos/);
    await rechaza(
      () => alta({ ...NUEVA, descripcion: "no se edita" }),
      400,
      /^Parámetros no válidos/,
    );
    await rechaza(() => alta({ ...NUEVA, consorcioPropio: "Sí" }), 400, /^Parámetros no válidos/);
    await rechaza(() => alta({ ...NUEVA, nombre: "a\u0000b" }), 400, /^Parámetros no válidos/);
  });

  it("triste: CIF repetido (igual, en otra capitalización o con espacios alrededor) → «Ese CIF de Suministrador ya está registrado» y no escribe", async () => {
    for (const cif of ["UATE-0003", "uate-0003", " UATE-0003 "]) {
      await rechaza(() => alta({ nombre: "UAT dup CIF", cif }), 409, CIF_REPETIDO);
    }
  });

  it("triste: nemotécnico repetido (igual o en otra capitalización) → «Ese Nemotécnico de Suministrador ya está registrado» y no escribe", async () => {
    for (const nemotecnico of ["UATE03", "uate03", " uAtE03 "]) {
      await rechaza(
        () => alta({ nombre: "UAT dup nem", cif: "UATN-0006", nemotecnico }),
        409,
        NEMOTECNICO_REPETIDO,
      );
    }
  });

  it("triste: si repiten el CIF y el nemotécnico, el mensaje es el del CIF (se comprueba primero)", async () => {
    await rechaza(
      () => alta({ nombre: "UAT dup", cif: "UATE-0003", nemotecnico: "UATE03" }),
      409,
      CIF_REPETIDO,
    );
  });

  it("límite: 255 caracteres caben en nombre, CIF, nemotécnico, código postal y ciudad; la dirección no tiene tope", async () => {
    const t = (c: string) => c.repeat(255);
    const res = await alta({
      nombre: t("n"),
      cif: `UATN-${"c".repeat(250)}`,
      nemotecnico: t("m"),
      cp: t("p"),
      ciudad: t("u"),
      direccion: "d".repeat(2000),
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await fila(res.json().id))?.direccion).toHaveLength(2000);
  });

  it("límite: 256 caracteres en un campo con tope → 400 con su mensaje y no escribe", async () => {
    const largo = "x".repeat(256);
    const mensaje = (c: string) => `${c} no puede tener más de 255 caracteres.`;
    await rechaza(() => alta({ nombre: largo, cif: "UATN-L1" }), 400, mensaje("El nombre"));
    await rechaza(
      () => alta({ nombre: "UAT larga", cif: `UATN-${"c".repeat(251)}` }),
      400,
      mensaje("El CIF"),
    );
    await rechaza(
      () => alta({ nombre: "UAT larga", cif: "UATN-L2", nemotecnico: largo }),
      400,
      mensaje("El nemotécnico"),
    );
    await rechaza(
      () => alta({ nombre: "UAT larga", cif: "UATN-L3", cp: largo }),
      400,
      mensaje("El código postal"),
    );
    await rechaza(
      () => alta({ nombre: "UAT larga", cif: "UATN-L4", ciudad: largo }),
      400,
      mensaje("La ciudad"),
    );
  });

  it("límite: un emoji cuenta un carácter (como `varchar(255)`) y 255 emojis caben", async () => {
    const res = await alta({ nombre: "😀".repeat(255), cif: "UATN-EMOJI" });
    expect(res.statusCode, res.body).toBe(201);
  });

  it("concurrencia: dos altas con el mismo CIF a la vez terminan una en 201 y la otra en 409 con el mensaje del CIF", async () => {
    const [a, b] = await Promise.all([
      alta({ nombre: "UAT carrera A", cif: "UATN-CARRERA" }),
      alta({ nombre: "UAT carrera B", cif: "UATN-CARRERA" }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    const perdedora = a.statusCode === 409 ? a : b;
    expect(perdedora.json().error).toBe(CIF_REPETIDO);
    expect(await porCif("UATN-CARRERA")).toHaveLength(1);
  });

  it("concurrencia (L11): varias altas con el mismo nemotécnico a la vez terminan una en 201 y las demás en 409 con el mensaje del nemotécnico", async () => {
    const respuestas = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        alta({ nombre: `UAT carrera nem ${i}`, cif: `UATN-NEM${i}`, nemotecnico: "UATN-CARRERA" }),
      ),
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    for (const r of respuestas.filter((x) => x.statusCode === 409)) {
      expect(r.json().error).toBe(NEMOTECNICO_REPETIDO);
    }
    expect(
      await cuantos(
        "expedientes_legacy.tbsuministradores",
        sql`lower(nemotecnico) = 'uatn-carrera'`,
      ),
    ).toBe(1);
  });
});

describe("edición (PUT)", () => {
  it("feliz: cambia todos los campos, responde 200, respeta la descripción y el consorcio propio y no toca ninguna otra empresa", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    const nuevo = {
      nombre: "UAT emp editada",
      cif: "UATN-ED1",
      nemotecnico: "UATN-ED",
      direccion: "Otra calle",
      cp: "41001",
      ciudad: "Sevilla",
      tramitadoraHps: "Sí",
    };
    const res = await edita(E.editar, nuevo);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: E.editar, ...nuevo, descripcion: "Descripción interna" });
    expect(await fila(E.editar)).toEqual({
      idsuministrador: E.editar,
      nombre: "UAT emp editada",
      cif: "UATN-ED1",
      descripcion: "Descripción interna",
      tramitadorahps: "Sí",
      nemotecnico: "UATN-ED",
      direccion: "Otra calle",
      cp: "41001",
      ciudad: "Sevilla",
      consorciopropio: "Sí",
    });
    // Solo cambia la tabla de empresas y no se avisa a E2E: la empresa no está en ningún expediente.
    const despues = JSON.parse(await instantanea()) as unknown[][];
    expect(despues.slice(1)).toEqual(antes.slice(1));
    expect(
      (despues[0] as { idsuministrador: number }[]).filter(
        (f, i) => JSON.stringify(f) !== JSON.stringify((antes[0] as unknown[])[i]),
      ),
    ).toHaveLength(1);
    expect(avisos).toEqual([]);
  });

  it("feliz: vaciar los campos opcionales (vacío, espacios o nulo) los guarda a NULL; TramitadoraHPS raro, a «No»", async () => {
    const res = await edita(E.editar, {
      ...ORIGINAL,
      nemotecnico: "",
      direccion: "   ",
      cp: null,
      ciudad: "",
      tramitadoraHps: "quizás",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      nemotecnico: null,
      direccion: null,
      cp: null,
      ciudad: null,
      tramitadoraHps: "No",
    });
    expect(await fila(E.editar)).toMatchObject({
      nemotecnico: null,
      direccion: null,
      cp: null,
      ciudad: null,
      tramitadorahps: "No",
      descripcion: "Descripción interna",
      consorciopropio: "Sí",
    });
  });

  it("feliz: recorta los campos (S4) y el CIF puede cambiar solo de capitalización", async () => {
    const res = await edita(E.editar, {
      ...ORIGINAL,
      nombre: "  UAT emp libre editar  ",
      cif: " uate-0001 ",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(E.editar))?.cif).toBe("uate-0001");
  });

  it("límite: el nemotécnico puede cambiar solo de capitalización (no choca con la propia fila)", async () => {
    const res = await edita(E.editar, { ...ORIGINAL, nemotecnico: "uate01" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(E.editar))?.nemotecnico).toBe("uate01");
  });

  it("límite: dos empresas sin nemotécnico conviven; vaciarlo en otra no choca con ellas", async () => {
    const res = await edita(E.editar, { ...ORIGINAL, nemotecnico: "" });
    expect(res.statusCode, res.body).toBe(200);
    expect(
      await cuantos("expedientes_legacy.tbsuministradores", sql`nemotecnico IS NULL`),
    ).toBeGreaterThanOrEqual(3);
    // Y se puede poner a una de las que no lo tenían.
    const otra = await edita(E.sinNemotecnicoA, {
      nombre: "UAT emp sin nemotécnico A",
      cif: "UATE-0019",
      nemotecnico: "UATN-A",
    });
    expect(otra.statusCode, otra.body).toBe(200);
    await sql`UPDATE expedientes_legacy.tbsuministradores SET nemotecnico = NULL
      WHERE idsuministrador = ${E.sinNemotecnicoA}`.execute(bd.db);
  });

  it("triste: sin cambios (ni con espacios alrededor) → «No hay cambios que guardar» y no escribe", async () => {
    const igual = {
      nombre: "UAT emp sin cambios",
      cif: "UATE-0016",
      nemotecnico: "UATE16",
      direccion: "Calle Ficticia 16",
      cp: "08001",
      ciudad: "Barcelona",
      tramitadoraHps: "Sí",
    };
    await rechaza(() => edita(E.sinCambios, igual), 409, SIN_CAMBIOS);
    await rechaza(
      () => edita(E.sinCambios, { ...igual, nombre: "  UAT emp sin cambios ", cp: " 08001" }),
      409,
      SIN_CAMBIOS,
    );
  });

  it("triste: nombre o CIF vacíos → los mensajes del legacy y no escribe", async () => {
    await rechaza(() => edita(E.editar, { ...ORIGINAL, nombre: "  " }), 409, FALTA_NOMBRE);
    await rechaza(() => edita(E.editar, { ...ORIGINAL, cif: "" }), 409, FALTA_CIF);
  });

  it("triste: CIF de otra empresa (en cualquier capitalización) → «Ese CIF de Suministrador ya está registrado» y no escribe", async () => {
    await rechaza(() => edita(E.editar, { ...ORIGINAL, cif: "UATE-0003" }), 409, CIF_REPETIDO);
    await rechaza(() => edita(E.editar, { ...ORIGINAL, cif: "uate-0003" }), 409, CIF_REPETIDO);
  });

  it("triste: nemotécnico de otra empresa (en cualquier capitalización) → «Ese Nemotécnico de Suministrador ya está registrado» y no escribe", async () => {
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, nemotecnico: "UATE03" }),
      409,
      NEMOTECNICO_REPETIDO,
    );
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, nemotecnico: "uate03" }),
      409,
      NEMOTECNICO_REPETIDO,
    );
  });

  it("triste: campos que el formulario no tiene (descripción, consorcio propio) → 400 y no escribe", async () => {
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, descripcion: "cambio" }),
      400,
      /^Parámetros no válidos/,
    );
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, consorcioPropio: "No" }),
      400,
      /^Parámetros no válidos/,
    );
  });

  it("límite: 256 caracteres en un campo con tope → 400; 255 caben", async () => {
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, ciudad: "c".repeat(256) }),
      400,
      "La ciudad no puede tener más de 255 caracteres.",
    );
    const res = await edita(E.editar, { ...ORIGINAL, ciudad: "c".repeat(255) });
    expect(res.statusCode, res.body).toBe(200);
  });

  it("triste: una empresa que no existe → 404 y un id no válido → 400", async () => {
    await rechaza(() => edita(99799999, ORIGINAL), 404, NO_ENCONTRADO);
    await rechaza(() => edita("abc", ORIGINAL), 400, "Parámetros no válidos: id.");
    await rechaza(() => edita(0, ORIGINAL), 400, "Parámetros no válidos: id.");
  });

  it("S6, el último gana: dos ediciones seguidas dejan la segunda", async () => {
    expect((await edita(E.editar, { ...ORIGINAL, ciudad: "Primera" })).statusCode).toBe(200);
    expect((await edita(E.editar, { ...ORIGINAL, ciudad: "Segunda" })).statusCode).toBe(200);
    expect((await fila(E.editar))?.ciudad).toBe("Segunda");
  });

  it("S6, concurrencia: dos ediciones a la vez terminan las dos en 200 y la fila queda con los campos de una sola de ellas", async () => {
    const a = { ...ORIGINAL, ciudad: "Ciudad A", direccion: "Calle A", cp: "11111" };
    const b = { ...ORIGINAL, ciudad: "Ciudad B", direccion: "Calle B", cp: "22222" };
    const [ra, rb] = await Promise.all([edita(E.editar, a), edita(E.editar, b)]);
    expect([ra.statusCode, rb.statusCode]).toEqual([200, 200]);
    const guardada = await fila(E.editar);
    const letra = guardada?.ciudad === "Ciudad A" ? a : b;
    expect(guardada).toMatchObject({
      ciudad: letra.ciudad,
      direccion: letra.direccion,
      cp: letra.cp,
    });
  });

  it("concurrencia (L11): dos ediciones de empresas distintas al mismo nemotécnico terminan una en 200 y la otra en 409 con el mensaje del nemotécnico", async () => {
    const [ra, rb] = await Promise.all([
      edita(E.sinNemotecnicoA, {
        nombre: "UAT emp sin nemotécnico A",
        cif: "UATE-0019",
        nemotecnico: "UATN-RENOMBRA",
      }),
      edita(E.sinNemotecnicoB, {
        nombre: "UAT emp sin nemotécnico B",
        cif: "UATE-0020",
        nemotecnico: "uatn-renombra",
      }),
    ]);
    expect([ra.statusCode, rb.statusCode].sort()).toEqual([200, 409]);
    expect((ra.statusCode === 409 ? ra : rb).json().error).toBe(NEMOTECNICO_REPETIDO);
    expect(
      await cuantos(
        "expedientes_legacy.tbsuministradores",
        sql`lower(nemotecnico) = 'uatn-renombra'`,
      ),
    ).toBe(1);
  });

  describe("S9: aviso a E2E por familia al renombrar (ResyncCatalogo «suministrador»)", () => {
    it("renombrar una empresa en expedientes enlazados avisa una vez por cada familia (99706 y 99707; 99708 no está enlazado)", async () => {
      const res = await edita(E.familia, { ...FAMILIA, nombre: "UAT emp familia renombrada" });
      expect(res.statusCode, res.body).toBe(200);
      expect(avisos).toEqual([99706, 99707]);
    });

    it("cambiar solo el nemotécnico también avisa", async () => {
      const res = await edita(E.familia, { ...FAMILIA, nemotecnico: "UATE17B" });
      expect(res.statusCode, res.body).toBe(200);
      expect(avisos).toEqual([99706, 99707]);
    });

    it("cambiar solo la capitalización del nombre también avisa (defecto del legacy corregido, L7)", async () => {
      const res = await edita(E.familia, { ...FAMILIA, nombre: "UAT EMP FAMILIA E2E" });
      expect(res.statusCode, res.body).toBe(200);
      expect(avisos).toEqual([99706, 99707]);
    });

    it("cambiar solo el CIF, la dirección, el código postal, la ciudad o TramitadoraHPS no avisa", async () => {
      for (const cambio of [
        { cif: "UATN-F1" },
        { direccion: "Otra calle" },
        { cp: "99999" },
        { ciudad: "Lugo" },
        { tramitadoraHps: "Sí" },
      ]) {
        const res = await edita(E.familia, { ...FAMILIA, ...cambio });
        expect(res.statusCode, res.body).toBe(200);
        expect(avisos, JSON.stringify(cambio)).toEqual([]);
        await edita(E.familia, FAMILIA);
        avisos = [];
      }
    });

    it("la empresa de control solo avisa por su propio expediente; una sin expedientes no avisa", async () => {
      const control = await edita(E.control, {
        nombre: "UAT emp control renombrada",
        cif: "UATE-0018",
        nemotecnico: "UATE18",
      });
      expect(control.statusCode, control.body).toBe(200);
      expect(avisos).toEqual([99709]);
      avisos = [];
      const libre = await edita(E.editar, { ...ORIGINAL, nombre: "UAT emp sin uso renombrada" });
      expect(libre.statusCode, libre.body).toBe(200);
      expect(avisos).toEqual([]);
      await edita(E.control, {
        nombre: "UAT emp control E2E",
        cif: "UATE-0018",
        nemotecnico: "UATE18",
      });
    });

    it("un fallo del aviso no deshace lo guardado y la respuesta sigue siendo 200", async () => {
      avisoFalla = true;
      const res = await edita(E.familia, { ...FAMILIA, nombre: "UAT emp con fallo" });
      expect(res.statusCode, res.body).toBe(200);
      expect(avisos).toEqual([99706, 99707]);
      expect((await fila(E.familia))?.nombre).toBe("UAT emp con fallo");
    });

    it("una edición rechazada (CIF repetido) no avisa ni escribe", async () => {
      await rechaza(
        () => edita(E.familia, { ...FAMILIA, nombre: "UAT otra", cif: "UATE-0003" }),
        409,
        CIF_REPETIDO,
      );
    });

    it("no escribe la caché de entidades (Opción B), ni la cola E2E, ni el último cambio, ni los vínculos de expedientes", async () => {
      const antes = JSON.parse(await instantanea()) as unknown[][];
      await edita(E.familia, { ...FAMILIA, nombre: "UAT emp familia renombrada" });
      const despues = JSON.parse(await instantanea()) as unknown[][];
      expect(despues.slice(1)).toEqual(antes.slice(1));
    });
  });
});

describe("baja (DELETE)", () => {
  it("feliz: una empresa sin uso en ninguna aplicación se borra (204), solo ella, y repetirlo da 404", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    const res = await baja(E.borrar);
    expect(res.statusCode, res.body).toBe(204);
    expect(res.body).toBe("");
    expect(await fila(E.borrar)).toBeUndefined();
    const despues = JSON.parse(await instantanea()) as unknown[][];
    expect(despues.slice(1)).toEqual(antes.slice(1));
    expect(despues[0]).toEqual(
      (antes[0] as { idsuministrador: number }[]).filter((f) => f.idsuministrador !== E.borrar),
    );
    await rechaza(() => baja(E.borrar), 404, NO_ENCONTRADO);
    // Se vuelve a crear para las demás pruebas (mismo id).
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, tramitadorahps, nemotecnico)
      VALUES (${E.borrar}, 'UAT emp libre borrar', 'UATE-0002', 'No', 'UATE02')`.execute(bd.db);
  });

  it("L11: una empresa que solo figura en TbExpedientesJuridicas.IDSuministrador no está en uso: se borra y la fila del reparto no se toca", async () => {
    const reparto = sql<{
      n: number;
    }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientesjuridicas
      WHERE idsuministrador = ${E.soloReparto}`;
    expect((await reparto.execute(bd.db)).rows[0]?.n).toBe(1);
    const res = await baja(E.soloReparto);
    expect(res.statusCode, res.body).toBe(204);
    expect(await fila(E.soloReparto)).toBeUndefined();
    expect((await reparto.execute(bd.db)).rows[0]?.n).toBe(1);
    // Se vuelve a crear para las demás pruebas (mismo id).
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, tramitadorahps, nemotecnico)
      VALUES (${E.soloReparto}, 'UAT emp solo en reparto de jurídicas', 'UATE-0029', 'No', 'UATE29')`.execute(
      bd.db,
    );
  });

  it("feliz: la que no tiene nemotécnico ni nada más también se borra", async () => {
    const nueva = await alta({ ...NUEVA, cif: "UATN-B1" });
    expect((await baja(nueva.json().id)).statusCode).toBe(204);
  });

  const EN_USO: [string, number, string][] = [
    ["Expedientes (3 vínculos)", E.enExpedientes, enUso("en Expedientes (3 filas)")],
    [
      "Expedientes: TbJuridicas.IDSuministrador (1 fila)",
      E.juridica,
      enUso("en Expedientes (1 fila)"),
    ],
    [
      "Expedientes: un vínculo y una jurídica suman (2 filas)",
      E.vinculoYJuridica,
      enUso("en Expedientes (2 filas)"),
    ],
    ["HPS: TbUsuarios.IDEmpresaUsuario", E.hpsUsuario, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuarios.IDEmpresaHPS", E.hpsEmpresa, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosHistoricos.IDEmpresaUsuario", E.histUsuario, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosHistoricos.IDEmpresaHPS", E.histEmpresa, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosSICA.IDEmpresaTramitadora", E.sica, enUso("en HPS (1 fila)")],
    ["HPS: TbUsuariosSubcontratas.IDEmpresaUsuario", E.subUsuario, enUso("en HPS (1 fila)")],
    [
      "HPS: TbUsuariosSubcontratas.IDEmpresaTramitadora",
      E.subTramitadora,
      enUso("en HPS (1 fila)"),
    ],
    ["Solicitudes HPS: IDEmpresaUsuario", E.solUsuario, enUso("en Solicitudes HPS (1 fila)")],
    [
      "Solicitudes HPS: IDEmpresaTramitadora",
      E.solTramitadora,
      enUso("en Solicitudes HPS (1 fila)"),
    ],
    ["Gestión de Riesgos", E.riesgos, enUso("en Gestión de Riesgos (1 fila)")],
    [
      "varias aplicaciones (una fila con la empresa en las dos columnas cuenta una vez)",
      E.varias,
      enUso(
        "en Expedientes (2 filas), en HPS (3 filas), en Solicitudes HPS (2 filas) y en Gestión de Riesgos (1 fila)",
      ),
    ],
  ];

  it.each(EN_USO)(
    "triste, en uso en %s: 409 con el mensaje de la aplicación y las filas, y no desaparece nada",
    async (_caso, id, mensaje) => {
      const vinculos = await cuantos("expedientes_legacy.tbexpedientessuministradores");
      await rechaza(() => baja(id), 409, mensaje);
      expect(await fila(id)).toBeDefined();
      expect(await cuantos("expedientes_legacy.tbexpedientessuministradores")).toBe(vinculos);
    },
  );

  it("L11: borrar una empresa solo usada por una jurídica falla y la jurídica sigue apuntándola", async () => {
    const juridica = sql`idsuministrador = ${E.juridica}`;
    expect(await cuantos("expedientes_legacy.tbjuridicas", juridica)).toBe(1);
    await rechaza(() => baja(E.juridica), 409, enUso("en Expedientes (1 fila)"));
    expect(await fila(E.juridica)).toBeDefined();
    expect(await cuantos("expedientes_legacy.tbjuridicas", juridica)).toBe(1);
  });

  it("L4 (4): borrar una empresa en uso falla y no desaparece ningún vínculo con los expedientes", async () => {
    const donde = (id: number) => sql`idsuministrador = ${id}`;
    expect(
      await cuantos("expedientes_legacy.tbexpedientessuministradores", donde(E.enExpedientes)),
    ).toBe(3);
    const res = await baja(E.enExpedientes);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error).toBe(enUso("en Expedientes (3 filas)"));
    expect(
      await cuantos("expedientes_legacy.tbexpedientessuministradores", donde(E.enExpedientes)),
    ).toBe(3);
    expect(await cuantos("expedientes_legacy.tbexpedientessuministradores", donde(E.varias))).toBe(
      2,
    );
  });

  it("defensa en profundidad: el DELETE directo de una empresa que usa otra aplicación lo rechaza la clave ajena (NO ACTION)", async () => {
    for (const id of [
      E.hpsUsuario,
      E.hpsEmpresa,
      E.histUsuario,
      E.histEmpresa,
      E.sica,
      E.subUsuario,
      E.subTramitadora,
      E.solUsuario,
      E.solTramitadora,
      E.riesgos,
    ]) {
      await expect(
        sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${id}`.execute(
          bd.db,
        ),
        String(id),
      ).rejects.toMatchObject({ code: "23503" });
      expect(await fila(id), String(id)).toBeDefined();
    }
  });

  it("por eso la comprobación va antes: la clave de Expedientes es en cascada y un DELETE directo borraría los vínculos en silencio (se deshace)", async () => {
    const cliente = new pg.Client({ connectionString: bd.url });
    await cliente.connect();
    try {
      await cliente.query("BEGIN");
      await cliente.query(
        `DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${E.enExpedientes}`,
      );
      const { rows } = await cliente.query(
        `SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientessuministradores WHERE idsuministrador = ${E.enExpedientes}`,
      );
      expect(rows[0].n).toBe(0);
      await cliente.query("ROLLBACK");
    } finally {
      await cliente.end();
    }
    expect(
      await cuantos(
        "expedientes_legacy.tbexpedientessuministradores",
        sql`idsuministrador = ${E.enExpedientes}`,
      ),
    ).toBe(3);
  });

  it("S10: una referencia confirmada mientras se borra no se pierde (se bloquea la fila antes de contar y se cuenta lo confirmado)", async () => {
    const id = 99700090;
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif)
      VALUES (${id}, 'UAT emp carrera', 'UATN-S10')`.execute(bd.db);
    const otra = new pg.Client({ connectionString: bd.url });
    await otra.connect();
    try {
      // Otra aplicación enlaza la empresa (HPS) y todavía no ha confirmado: su FK toma un bloqueo sobre la fila.
      await otra.query("BEGIN");
      await otra.query(
        `INSERT INTO hpst_legacy.tbusuarios (id, idempresausuario) VALUES (99716001, ${id})`,
      );
      const borrado = baja(id);
      // Esperar a que la baja esté bloqueada en el FOR UPDATE antes de confirmar la otra transacción.
      let bloqueada = false;
      for (let i = 0; i < 100 && !bloqueada; i++) {
        const { rows } = await otra.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        bloqueada = rows.length > 0;
        if (!bloqueada) await new Promise((r) => setTimeout(r, 50));
      }
      expect(bloqueada, "la baja espera el bloqueo de la fila").toBe(true);
      await otra.query("COMMIT");
      const res = await borrado;
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().error).toBe(enUso("en HPS (1 fila)"));
      expect(await fila(id)).toBeDefined();
    } finally {
      await otra.query("ROLLBACK").catch(() => {});
      await otra.end();
      await sql`DELETE FROM hpst_legacy.tbusuarios WHERE id = 99716001`.execute(bd.db);
      await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${id}`.execute(
        bd.db,
      );
    }
  });

  it("triste: una empresa que no existe → 404 y un id no válido → 400", async () => {
    await rechaza(() => baja(99799999), 404, NO_ENCONTRADO);
    await rechaza(() => baja("abc"), 400, "Parámetros no válidos: id.");
  });

  it("no se comprueba ni se cuenta agedys_legacy.tbsuministradoressap ni nada más: las únicas lecturas son las siete tablas de L4", async () => {
    // Una empresa libre se borra aunque exista un proveedor SAP con su id en otro esquema (que ni siquiera existe aquí).
    const nueva = await alta({ ...NUEVA, cif: "UATN-B2" });
    expect((await baja(nueva.json().id)).statusCode).toBe(204);
  });
});

describe("permisos y suplantación", () => {
  it("un técnico recibe 403 en las tres operaciones y no se escribe nada", async () => {
    const tecnico = await sesionDe(app, CONSULTA);
    await rechaza(() => alta(NUEVA, tecnico), 403, SOLO_TRAMITADORES);
    await rechaza(
      () => edita(E.editar, { ...ORIGINAL, ciudad: "Otra" }, tecnico),
      403,
      SOLO_TRAMITADORES,
    );
    await rechaza(() => baja(E.borrar, tecnico), 403, SOLO_TRAMITADORES);
  });

  it("sin sesión: 401 en las tres operaciones y no se escribe nada", async () => {
    const sesion = "Sesión no iniciada.";
    const origen = { "sec-fetch-site": "same-origin" };
    await rechaza(() => alta(NUEVA, origen), 401, sesion);
    await rechaza(() => edita(E.editar, ORIGINAL, origen), 401, sesion);
    await rechaza(() => baja(E.borrar, origen), 401, sesion);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const admin = await sesionDe(app, ADMIN1);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: sujeto.id, motivo: "Revisar las empresas", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers: admin,
        payload: { motivo: "Corregir una empresa" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return admin;
  }

  it("«Ver como» una tramitadora: 403 de solo lectura en las tres operaciones y no se escribe nada", async () => {
    const admin = await suplantar("ver");
    await rechaza(() => alta(NUEVA, admin), 403, SOLO_LECTURA);
    await rechaza(() => edita(E.editar, { ...ORIGINAL, ciudad: "Otra" }, admin), 403, SOLO_LECTURA);
    await rechaza(() => baja(E.borrar, admin), 403, SOLO_LECTURA);
    expect((await app.inject({ method: "GET", url: RUTA, headers: admin })).statusCode).toBe(200);
  });

  it("«Actuar como» sin confirmar da 428 y no escribe; confirmando, escribe", async () => {
    const admin = await suplantar("actuar");
    await rechaza(() => alta(NUEVA, admin), 428, /X-Confirmar-Actuar/);
    const res = await alta(NUEVA, { ...admin, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(201);
  });
});

describe("lectura (PRESERVE)", () => {
  it("la lista de Empresas sigue filtrando por nombre o CIF y ahora trae también los campos del formulario", async () => {
    const res = await app.inject({
      method: "GET",
      url: `${RUTA}?q=uate-0016`,
      headers: tramitadora,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().filas).toEqual([
      {
        id: E.sinCambios,
        nombre: "UAT emp sin cambios",
        descripcion: "Sin tocar",
        cif: "UATE-0016",
        nemotecnico: "UATE16",
        direccion: "Calle Ficticia 16",
        cp: "08001",
        ciudad: "Barcelona",
        tramitadoraHps: "Sí",
      },
    ]);
  });

  it("GET /api/suministradores (la lista de la pestaña de empresas del expediente) sigue igual", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/suministradores?q=UATE-0016",
      headers: tramitadora,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      empresas: [
        {
          id: E.sinCambios,
          nombre: "UAT emp sin cambios",
          nemotecnico: "UATE16",
          cif: "UATE-0016",
          propia: false,
        },
      ],
      truncada: false,
    });
  });

  it("los catálogos simples siguen usando su ruta: un POST a Ejércitos sigue respondiendo 201 con nombre y descripción", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/entidades/ejercitos",
      headers: tramitadora,
      payload: { nombre: "UAT ejército preserve", descripcion: "d" },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(Object.keys(res.json()).sort()).toEqual(["descripcion", "id", "nombre"]);
    await app.inject({
      method: "DELETE",
      url: `/api/entidades/ejercitos/${res.json().id}`,
      headers: tramitadora,
    });
  });
});

describe("falla cerrado: no se puede comprobar el uso en otra aplicación", () => {
  let bd2: BdTemporal;
  let app2: FastifyInstance;
  let stderr: string[];
  const ROL = `t_web_${Math.random().toString(16).slice(2, 10)}`;

  const errores = () =>
    stderr
      .map((l) => JSON.parse(l) as StructuredLogEvent)
      .filter((e) => e.event.code === "empresa.baja.uso_no_comprobable");

  /** Una app sobre una base aparte, con el rol de la web dado (por defecto, el administrador de la base de pruebas). */
  async function crearApp(db = bd2.db): Promise<FastifyInstance> {
    return buildApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      avisoCambioE2E: puertoAviso,
      logger: createLogger({
        serviceName: "expedientes-web",
        environment: "test",
        stdout: { write: () => {} },
        stderr: { write: (l) => stderr.push(l) },
      }),
    });
  }

  beforeEach(async () => {
    stderr = [];
    bd2 = await crearBd();
    await sembrar(bd2.db);
    await aplicarFixture(bd2.url);
    await sembrarUsuarios(bd2.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  });
  afterEach(async () => {
    await app2.close();
    await bd2.cerrar();
    const admin = new pg.Client({ connectionString: inject("pgAdminUrl") });
    await admin.connect();
    await admin.query(`DROP ROLE IF EXISTS ${ROL}`);
    await admin.end();
  });

  const empresaLibre = async () =>
    (
      await sql`SELECT 1 FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${E.borrar}`.execute(
        bd2.db,
      )
    ).rows.length;

  it("si falta una de las tablas, la baja se rechaza con 503, no borra nada y deja un ERROR; el alta y la edición siguen funcionando", async () => {
    await sql`DROP TABLE hpst_legacy.tbusuariossica`.execute(bd2.db);
    app2 = await crearApp();
    const cookie = await sesionDe(app2, TRAMITADORA);

    const res = await app2.inject({
      method: "DELETE",
      url: `${RUTA}/${E.borrar}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(503);
    expect(res.json().error).toBe(
      "No se ha podido comprobar si la empresa se usa en HPS. No se ha eliminado nada; inténtelo más tarde o avise al administrador.",
    );
    expect(await empresaLibre()).toBe(1);
    const fallos = errores();
    expect(fallos).toHaveLength(1);
    expect(fallos[0]?.log.level).toBe("ERROR");
    expect(fallos[0]?.details).toMatchObject({
      tabla: "hpst_legacy.tbusuariossica",
      aplicacion: "HPS",
    });
    expect(fallos[0]?.error?.code).toBe("42P01");

    const nueva = await app2.inject({ method: "POST", url: RUTA, headers: cookie, payload: NUEVA });
    expect(nueva.statusCode, nueva.body).toBe(201);
    const edicion = await app2.inject({
      method: "PUT",
      url: `${RUTA}/${E.editar}`,
      headers: cookie,
      payload: { ...ORIGINAL, ciudad: "Otra" },
    });
    expect(edicion.statusCode, edicion.body).toBe(200);
  });

  it("si falta una tabla, una empresa que ya se sabe en uso por Expedientes también se rechaza (la comprobación no se salta)", async () => {
    await sql`DROP TABLE gestion_riesgos_legacy.tbproyectosedicionessuministradores`.execute(
      bd2.db,
    );
    app2 = await crearApp();
    const cookie = await sesionDe(app2, TRAMITADORA);
    const vinculos = await cuantosEn(bd2, "expedientes_legacy.tbexpedientessuministradores");
    const res = await app2.inject({
      method: "DELETE",
      url: `${RUTA}/${E.enExpedientes}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(503);
    expect(errores()).toHaveLength(1);
    expect(await cuantosEn(bd2, "expedientes_legacy.tbexpedientessuministradores")).toBe(vinculos);
  });

  it("si el rol de la web no puede leer una tabla (falta el GRANT SELECT), la baja se rechaza con 503, no borra nada y deja un ERROR", async () => {
    // El rol de la web: todo en sus esquemas y SELECT en las otras aplicaciones, salvo en Solicitudes HPS.
    await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD 'x'`).execute(bd2.db);
    for (const sentencia of [
      `GRANT USAGE ON SCHEMA expedientes, expedientes_legacy, hpst_legacy, solicitudes_hps_legacy, gestion_riesgos_legacy TO ${ROL}`,
      `GRANT ALL ON ALL TABLES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT ALL ON ALL SEQUENCES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT SELECT ON ALL TABLES IN SCHEMA hpst_legacy, gestion_riesgos_legacy TO ${ROL}`,
    ]) {
      await sql.raw(sentencia).execute(bd2.db);
    }
    const url = new URL(bd2.url);
    url.username = ROL;
    url.password = "x";
    const dbRol = createDb(url.href);
    app2 = await crearApp(dbRol);
    try {
      const cookie = await sesionDe(app2, TRAMITADORA);
      const res = await app2.inject({
        method: "DELETE",
        url: `${RUTA}/${E.borrar}`,
        headers: cookie,
      });
      expect(res.statusCode, res.body).toBe(503);
      expect(res.json().error).toBe(
        "No se ha podido comprobar si la empresa se usa en Solicitudes HPS. No se ha eliminado nada; inténtelo más tarde o avise al administrador.",
      );
      expect(await empresaLibre()).toBe(1);
      expect(errores()).toHaveLength(1);
      expect(errores()[0]?.error?.code).toBe("42501");
      expect(errores()[0]?.details).toMatchObject({
        tabla: "solicitudes_hps_legacy.tbsolicitudes",
      });
      // Con el GRANT, la misma baja funciona.
      await sql
        .raw(`GRANT SELECT ON solicitudes_hps_legacy.tbsolicitudes TO ${ROL}`)
        .execute(bd2.db);
      const ok = await app2.inject({
        method: "DELETE",
        url: `${RUTA}/${E.borrar}`,
        headers: cookie,
      });
      expect(ok.statusCode, ok.body).toBe(204);
    } finally {
      await app2.close();
      await dbRol.destroy();
      app2 = await crearApp();
    }
  });
});

async function cuantosEn(base: BdTemporal, tabla: string): Promise<number | undefined> {
  return (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)}`.execute(base.db)
  ).rows[0]?.n;
}
