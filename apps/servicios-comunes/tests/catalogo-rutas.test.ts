import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cargarCatalogos } from "../src/server/catalogos.js";
import { ErrorConfiguracion, loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import type { Catalogo } from "../src/shared/catalogo.js";
import { entorno } from "./ayudas.js";
import { abrirBanco } from "./maquinas-ayudas.js";
import { type Banco, crearBanco, crearBaseDeDatos, type Quien } from "./tablero-ayudas.js";

/** Un catálogo inventado de tres funciones. */
const inventado = (app: string, extra: Partial<Catalogo> = {}): Catalogo => ({
  app,
  nombre: `Aplicación ${app}`,
  version: "2027-001",
  fecha: "2027-01-02",
  huella: "0".repeat(64),
  areas: [{ id: "general", nombre: "General" }],
  funciones: ["001", "002", "003"].map((n) => ({
    id: `INV-${n}`,
    area: "general",
    nombre: `Función ${n}`,
    descripcion: "Una descripción.",
    donde: "En el menú.",
    quien: "Todas las personas.",
    uso: "normal",
  })),
  ...extra,
});

const AHORA = new Date("2027-01-10T09:00:00.000Z");
const NO_EXISTE = { error: "El catálogo no existe." };
const ACTOR = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };

let bd: BdTemporal<Kysely<Database>>;
let carpeta: string;
let b: Banco;
let cerrar: () => Promise<void>;

const escribirCatalogo = (clave: string, datos: unknown) =>
  writeFile(
    join(carpeta, `${clave}.json`),
    typeof datos === "string" ? datos : JSON.stringify(datos),
  );

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "catalogo-"));
  for (const clave of ["alfa", "beta", "gamma"]) await escribirCatalogo(clave, inventado(clave));
  bd = await crearBaseDeDatos();
  // gamma tiene fichero, pero no está activa.
  ({ banco: b, cerrar } = await crearBanco(bd, {
    carpetaCatalogos: carpeta,
    env: { CATALOGOS: "alfa,beta" },
    ahora: () => AHORA,
  }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`TRUNCATE desarrollo.catalogo_participantes, desarrollo.catalogo_suplantaciones CASCADE`.execute(
    bd.db,
  );
});

const foto = async () => ({
  participantes: await bd.db
    .selectFrom("desarrollo.catalogo_participantes")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .execute(),
  respuestas: await bd.db
    .selectFrom("desarrollo.catalogo_respuestas")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .orderBy("funcion_id")
    .execute(),
  suplantaciones: await bd.db
    .selectFrom("desarrollo.catalogo_suplantaciones")
    .selectAll()
    .orderBy("id")
    .execute(),
});
const VACIA = { participantes: [], respuestas: [], suplantaciones: [] };

const responder = (quien: Quien, app: string, funcion: string, cuerpo: object, extra = {}) =>
  b.pedir(quien, "PUT", `/api/catalogos/${app}/respuestas/${funcion}`, cuerpo, extra);

describe("quién puede responder", () => {
  it.each<[Quien, string[]]>([
    ["admin", ["alfa", "beta"]],
    ["alfa", ["alfa"]],
    // Entra en alfa sin ser tramitador: no tiene papel en el tablero, pero responde.
    ["otroPermiso", ["alfa"]],
    ["beta", ["beta"]],
    ["sinAcceso", []],
    ["sinPapel", []],
  ])("%s ve los catálogos de %j", async (quien, claves) => {
    const res = await b.pedir(quien, "GET", "/api/catalogos");
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { clave: string }) => c.clave)).toEqual(claves);
  });

  it("tener solo los avisos de calidad no da entrada", async () => {
    const pase = { permisos: [{ clave: "alfa", permisos: ["EsUsuarioCalidadAvisos"] }] };
    const res = await b.pedir("sinPapel", "GET", "/api/catalogos", undefined, { pase });
    expect(res.json()).toEqual([]);
  });

  it("una aplicación a la que no se entra responde igual que una que no existe o no está activa", async () => {
    for (const [quien, app] of [
      ["beta", "alfa"],
      ["sinAcceso", "alfa"],
      ["admin", "gamma"],
      ["admin", "inventada"],
    ] as const) {
      for (const res of [
        await b.pedir(quien, "GET", `/api/catalogos/${app}`),
        await responder(quien, app, "INV-001", { decision: "queda" }),
        await b.pedir(quien, "PUT", `/api/catalogos/${app}/terminado`, { terminado: true }),
      ]) {
        expect(res.statusCode, `${quien} ${app}`).toBe(404);
        expect(res.json(), `${quien} ${app}`).toEqual(NO_EXISTE);
      }
    }
    expect(await foto()).toEqual(VACIA);
  });

  it("una máquina, con todos los alcances, ni lee ni responde", async () => {
    const m = await abrirBanco(bd, { carpetaCatalogos: carpeta, env: { CATALOGOS: "alfa" } });
    try {
      const { token } = await m.darDeAlta("ia-catalogo", ["leer", "actualizar", "administrar"]);
      for (const [method, url, payload] of [
        ["GET", "/api/catalogos", undefined],
        ["GET", "/api/catalogos/alfa", undefined],
        ["PUT", "/api/catalogos/alfa/respuestas/INV-001", { decision: "queda" }],
        ["PUT", "/api/catalogos/alfa/terminado", { terminado: true }],
      ] as const) {
        const res = await m.banco.app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}` },
          ...(payload && { payload }),
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
      expect(await foto()).toEqual(VACIA);
    } finally {
      await m.cerrar();
    }
  });
});

describe("responder", () => {
  it("sin respuestas devuelve el cuestionario entero, sin la huella", async () => {
    const res = await b.pedir("alfa", "GET", "/api/catalogos/alfa");
    const { app: _app, huella: _huella, ...visible } = inventado("alfa");
    expect(res.json()).toEqual({ ...visible, respuestas: {}, terminado: false });
  });

  it("guarda la decisión y el comentario, y repetir el guardado deja una sola fila", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "nose" });
    for (let i = 0; i < 2; i++) {
      const res = await responder("alfa", "alfa", "INV-001", {
        decision: "queda",
        comentario: "  Se usa\na diario.  ",
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ decision: "queda", comentario: "Se usa\na diario." });
    }
    expect(await foto()).toEqual({
      participantes: [
        {
          aplicacion: "alfa",
          usuario_id: "2",
          nombre: "Persona Prueba03",
          terminado_en: null,
          terminado_version: null,
        },
      ],
      respuestas: [
        {
          aplicacion: "alfa",
          usuario_id: "2",
          funcion_id: "INV-001",
          decision: "queda",
          comentario: "Se usa\na diario.",
          version: "2027-001",
          actualizada_en: AHORA,
        },
      ],
      suplantaciones: [],
    });
    const leido = (await b.pedir("alfa", "GET", "/api/catalogos/alfa")).json();
    expect(leido.respuestas).toEqual({
      "INV-001": { decision: "queda", comentario: "Se usa\na diario." },
    });
  });

  it("sin decisión ni comentario borra la respuesta", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda" });
    await responder("alfa", "alfa", "INV-002", { decision: null, comentario: "Dudas." });
    const res = await responder("alfa", "alfa", "INV-001", { decision: null });
    expect(res.json()).toEqual({ decision: null, comentario: "" });
    expect((await foto()).respuestas.map((r) => r.funcion_id)).toEqual(["INV-002"]);
  });

  it("cada persona y cada aplicación tienen sus respuestas aparte", async () => {
    await responder("admin", "alfa", "INV-001", { decision: "queda" });
    await responder("admin", "beta", "INV-001", { decision: "depreca" });
    await responder("alfa", "alfa", "INV-001", { decision: "nose" });
    const de = async (quien: Quien, app: string) =>
      (await b.pedir(quien, "GET", `/api/catalogos/${app}`)).json().respuestas["INV-001"].decision;
    expect(await de("admin", "alfa")).toBe("queda");
    expect(await de("admin", "beta")).toBe("depreca");
    expect(await de("alfa", "alfa")).toBe("nose");
  });

  it.each<[string, string, unknown]>([
    ["una función que no existe", "INV-999", { decision: "queda" }],
    ["una decisión que no existe", "INV-001", { decision: "otra" }],
    ["sin decisión", "INV-001", { comentario: "x" }],
    ["un comentario demasiado largo", "INV-001", { decision: null, comentario: "x".repeat(2001) }],
    ["un carácter de control", "INV-001", { decision: null, comentario: "a\u0000b" }],
    ["un campo de más", "INV-001", { decision: "queda", usuarioId: "1" }],
  ])("rechaza %s con 400 y no guarda nada", async (_caso, funcion, cuerpo) => {
    const res = await responder("alfa", "alfa", funcion, cuerpo as object);
    expect(res.statusCode).toBe(400);
    expect(await foto()).toEqual(VACIA);
  });

  it("admite un comentario de 2000 caracteres", async () => {
    const comentario = "x".repeat(2000);
    const res = await responder("alfa", "alfa", "INV-001", { decision: null, comentario });
    expect(res.statusCode).toBe(200);
  });
});

describe("«He terminado» y el progreso", () => {
  it("se marca y se desmarca sin perder las respuestas", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda" });
    // Un comentario sin decisión no cuenta como respondida.
    await responder("alfa", "alfa", "INV-002", { decision: null, comentario: "Dudas." });
    const resumen = async () => (await b.pedir("alfa", "GET", "/api/catalogos")).json()[0];
    const marcar = (terminado: boolean) =>
      b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", { terminado });

    expect((await marcar(true)).json()).toEqual({ terminado: true });
    expect(await resumen()).toEqual({
      clave: "alfa",
      nombre: "Aplicación alfa",
      totalFunciones: 3,
      respondidas: 1,
      terminado: true,
    });
    expect((await b.pedir("alfa", "GET", "/api/catalogos/alfa")).json().terminado).toBe(true);
    expect((await foto()).participantes[0]).toMatchObject({
      terminado_en: AHORA,
      terminado_version: "2027-001",
    });

    expect((await marcar(false)).json()).toEqual({ terminado: false });
    expect(await resumen()).toMatchObject({ respondidas: 1, terminado: false });
    expect((await foto()).respuestas).toHaveLength(2);
  });

  it("rechaza un cuerpo sin «terminado»", async () => {
    const res = await b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", {});
    expect(res.statusCode).toBe(400);
    expect(await foto()).toEqual(VACIA);
  });

  it("la respuesta a una función retirada se conserva, pero ni se enseña ni cuenta", async () => {
    await responder("alfa", "alfa", "INV-003", { decision: "queda" });
    const otra = await mkdtemp(join(tmpdir(), "catalogo-"));
    const { funciones } = inventado("alfa");
    await writeFile(
      join(otra, "alfa.json"),
      JSON.stringify(inventado("alfa", { version: "2027-002", funciones: funciones.slice(0, 2) })),
    );
    const n = await crearBanco(bd, { carpetaCatalogos: otra, env: { CATALOGOS: "alfa" } });
    try {
      const leido = (await n.banco.pedir("alfa", "GET", "/api/catalogos/alfa")).json();
      expect(leido.version).toBe("2027-002");
      expect(leido.respuestas).toEqual({});
      const [resumen] = (await n.banco.pedir("alfa", "GET", "/api/catalogos")).json();
      expect(resumen).toMatchObject({ totalFunciones: 2, respondidas: 0 });
      expect((await foto()).respuestas).toHaveLength(1);
    } finally {
      await n.cerrar();
      await rm(otra, { recursive: true, force: true });
    }
  });
});

describe("registro", () => {
  const PRIVADO = "comentario-privado";
  const url = "/api/catalogos/alfa/respuestas/INV-001";
  const actuar = {
    pase: { suplantacion: { ...ACTOR, modo: "actuar" as const } },
    cabeceras: { "x-confirmar-actuar": "1" },
  };

  /** Lo que queda en el registro al hacer `pedir` sobre una aplicación con el registro encendido. */
  async function registroDe(pedir: (banco: Banco) => Promise<void>): Promise<string[]> {
    const lineas: string[] = [];
    const sink = { write: (l: string) => void lineas.push(l) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      version: "test",
      level: "DEBUG",
      stdout: sink,
      stderr: sink,
    });
    const n = await crearBanco(bd, {
      carpetaCatalogos: carpeta,
      env: { CATALOGOS: "alfa" },
      logger,
    });
    try {
      await pedir(n.banco);
    } finally {
      await n.cerrar();
    }
    expect(lineas.join("")).toContain("/api/catalogos/");
    for (const dato of [PRIVADO, "Persona Prueba"]) expect(lineas.join("")).not.toContain(dato);
    return lineas;
  }

  it("al guardar lleva los identificadores de las dos personas, nunca el nombre ni el comentario", async () => {
    const lineas = await registroDe(async (banco) => {
      const cuerpo = { decision: "queda", comentario: PRIVADO };
      expect((await banco.pedir("alfa", "PUT", url, cuerpo, actuar)).statusCode).toBe(200);
    });
    const auditada = lineas.find((l) => l.includes("catalogo.responder")) ?? "";
    for (const dato of ['"sujeto_id":"2"', '"actor_id":"900"', '"funcion_id":"INV-001"']) {
      expect(auditada).toContain(dato);
    }
  });

  it("al rechazar la petición, tampoco", async () => {
    await registroDe(async (banco) => {
      for (const [ruta, cuerpo, estado] of [
        [url, { decision: PRIVADO, comentario: PRIVADO }, 400],
        [url, { decision: "queda", [PRIVADO]: "x" }, 400],
        ["/api/catalogos/otra/respuestas/INV-001", { decision: null, comentario: PRIVADO }, 404],
      ] as const) {
        expect((await banco.pedir("alfa", "PUT", ruta, cuerpo, actuar)).statusCode).toBe(estado);
      }
    });
  });

  it("si falla PostgreSQL, que cita la fila entera en su error, tampoco", async () => {
    const tabla = sql`desarrollo.catalogo_respuestas`;
    await sql`ALTER TABLE ${tabla} ADD CONSTRAINT falla CHECK (version = '')`.execute(bd.db);
    try {
      const lineas = await registroDe(async (banco) => {
        const cuerpo = { decision: "queda", comentario: PRIVADO };
        const res = await banco.pedir("alfa", "PUT", url, cuerpo, actuar);
        expect(res.statusCode).toBe(500);
        expect(res.body).not.toContain(PRIVADO);
      });
      expect(lineas.join("")).toContain("23514");
    } finally {
      await sql`ALTER TABLE ${tabla} DROP CONSTRAINT falla`.execute(bd.db);
    }
    // Ni la respuesta ni quien participa: el fallo lo deshace todo.
    expect(await foto()).toEqual(VACIA);
  });
});

describe("suplantación", () => {
  const con = (modo: "ver" | "actuar") => ({ pase: { suplantacion: { ...ACTOR, modo } } });

  it("«Ver como» lee, pero no responde", async () => {
    const leer = await b.pedir("alfa", "GET", "/api/catalogos/alfa", undefined, con("ver"));
    expect(leer.statusCode).toBe(200);
    const res = await responder("alfa", "alfa", "INV-001", { decision: "queda" }, con("ver"));
    expect(res.statusCode).toBe(403);
    expect(await foto()).toEqual(VACIA);
  });

  it("«Actuar como» confirmado guarda la respuesta del sujeto y deja constancia de las dos personas", async () => {
    const extra = { ...con("actuar"), cabeceras: { "x-confirmar-actuar": "1" } };
    const res = await responder("alfa", "alfa", "INV-001", { decision: "queda" }, extra);
    expect(res.statusCode).toBe(200);
    await b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", { terminado: true }, extra);
    const { respuestas, suplantaciones } = await foto();
    expect(respuestas.map((r) => r.usuario_id)).toEqual(["2"]);
    const comun = {
      aplicacion: "alfa",
      usuario_id: "2",
      actor_id: "900",
      actor_nombre: "Persona Prueba09",
      hecho_en: AHORA,
    };
    expect(suplantaciones.map(({ id: _id, ...s }) => s)).toEqual([
      { ...comun, accion: "responder", funcion_id: "INV-001" },
      { ...comun, accion: "terminar", funcion_id: null },
    ]);
  });
});

describe("CATALOGOS", () => {
  const claves = (CATALOGOS?: string) => loadConfig(entorno({ CATALOGOS })).catalogos;

  it("sin valor no hay ninguno; con varios, se separan por comas", () => {
    expect(claves()).toEqual([]);
    expect(claves("")).toEqual([]);
    expect(claves("alfa, beta")).toEqual(["alfa", "beta"]);
  });

  it.each(["alfa,alfa", "../otra", "Alfa"])("rechaza %s", (valor) => {
    expect(() => claves(valor)).toThrow(ErrorConfiguracion);
    expect(() => claves(valor)).toThrow("CATALOGOS");
  });

  it.each([
    ["expedientes", 143],
    ["nc", 142],
  ])("carga el publicado de %s sin tocar el código", (clave, funciones) => {
    expect(cargarCatalogos([clave]).get(clave)?.funciones).toHaveLength(funciones);
  });

  it("no arranca con un catálogo que falta o no es válido, y dice cuál sin citar su contenido", async () => {
    await escribirCatalogo("roto", "{ texto-del-fichero");
    await escribirCatalogo("mal", { ...inventado("mal"), version: "" });
    await escribirCatalogo("ajeno", inventado("alfa"));
    for (const [clave, motivo] of [
      ["ninguno", "no se puede leer"],
      ["roto", "no es JSON válido"],
      ["mal", "no cumple el esquema: version"],
      ["ajeno", "es de otra aplicación"],
    ] as const) {
      const cargar = () => cargarCatalogos([clave], carpeta);
      expect(cargar, clave).toThrow(ErrorConfiguracion);
      expect(cargar, clave).toThrow(`catalogo/${clave}.json ${motivo}`);
      expect(cargar, clave).not.toThrow("texto-del-fichero");
    }
  });
});
