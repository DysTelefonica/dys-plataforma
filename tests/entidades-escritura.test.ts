import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CONSULTA,
  crearApp,
  limpiarEstado,
  MARTA,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta, edición y baja de los catálogos (Ejércitos, CPV, Grados, Órganos, Oficinas, Comerciales, Lugares de ejecución,
 * PECAL y RAC), fixture primero:
 * los datos son los de docs/uat/preparacion-catalogos.sql (la misma preparación que la UAT) y cada regla se
 * prueba con su caso feliz, sus tristes (comprobando que no se escribe nada) y sus límites. Los mensajes son
 * los literales de classes/{Ejercito,CPV,GradoClasificacion,OrganoContratacion,OficinaPrograma,Comercial,LugarEjecucion,
 * PECAL,RAC}Operaciones.cls (Registrar y Eliminar), copiados aquí a propósito para no depender de la implementación.
 * Los cuatro últimos (los que tienen tabla de relación con los expedientes) además recalculan cadenapecal y avisan
 * a E2E por familia al renombrarse (ResyncCatalogo, ExpedienteOperaciones.cls:696-812): su sección va al final.
 */

type Catalogo = {
  clave: string;
  tabla: string;
  id: string;
  nombre: string;
  /** El nombre del campo en los mensajes del legacy («Falta el campo Ejercito»). */
  etiqueta: string;
  /** Id anterior a la primera fila del fixture: las filas son base + 1 … base + 6 (99N001-99N006). */
  base: number;
  /** El literal de «Ese nombre de … ya está registrado» si no es la etiqueta (Comerciales: «comercial», en minúscula). */
  enDuplicado?: string;
  /** Mensaje de la baja de la fila «en uso» (004). */
  enUso: string;
  /** Longitud máxima del nombre (`varchar(255)`); `null` si la columna es `text` (Lugares). */
  maxNombre: number | null;
  /** Solo RAC: tiene la columna `correo`. */
  correo?: true;
};

const LISTA_EXPEDIENTES = "\nUAT-CT-01\nUAT-CT-02";
const CATALOGOS: Catalogo[] = [
  {
    clave: "ejercitos",
    tabla: "tbejercitos",
    id: "idejercito",
    nombre: "ejercito",
    etiqueta: "Ejercito",
    base: 991000,
    enUso: `Ese Ejercito forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: 255,
  },
  {
    clave: "cpv",
    tabla: "tbcpv",
    id: "idcpv",
    nombre: "cpv",
    etiqueta: "CPV",
    base: 992000,
    enUso: `Ese CPV forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: 255,
  },
  {
    clave: "grados",
    tabla: "tbgradosclasificacion",
    id: "idgradoclasificacion",
    nombre: "gradoclasificacion",
    etiqueta: "GradoClasificacion",
    base: 993000,
    enUso: "Al menos un expediente usa este grado de clasificación",
    maxNombre: 255,
  },
  {
    clave: "organos",
    tabla: "tborganoscontratacion",
    id: "idorganocontratacion",
    nombre: "organocontratacion",
    etiqueta: "OrganoContratacion",
    base: 994000,
    enUso: "Al menos un expediente usa este OrganoContratacion",
    maxNombre: 255,
  },
  {
    clave: "oficinas",
    tabla: "tboficinasprograma",
    id: "idoficinaprograma",
    nombre: "oficinaprograma",
    etiqueta: "OficinaPrograma",
    base: 995000,
    enUso: "Al menos un expediente usa este OficinaPrograma",
    maxNombre: 255,
  },
  {
    clave: "comerciales",
    tabla: "tbcomerciales",
    id: "idcomercial",
    nombre: "comercial",
    etiqueta: "Comercial",
    enDuplicado: "comercial",
    base: 997000,
    enUso: `Ese comercial forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: 255,
  },
  {
    clave: "lugares",
    tabla: "tblugaresejecucion",
    id: "idlugarejecucion",
    nombre: "lugarejecucion",
    etiqueta: "LugarEjecucion",
    base: 998000,
    enUso: `Ese Lugar de Ejecución forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: null,
  },
  {
    clave: "pecal",
    tabla: "tbpecal",
    id: "idpecal",
    nombre: "pecal",
    etiqueta: "PECAL",
    base: 999000,
    enUso: `Esa PECAL forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: 255,
  },
  {
    clave: "racs",
    tabla: "tbracs",
    id: "idrac",
    nombre: "rac",
    etiqueta: "RAC",
    base: 9910000,
    enUso: `Ese RAC forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
    maxNombre: 255,
    correo: true,
  },
];
/** Los cinco primeros no tienen efectos al renombrarse; los cuatro últimos recalculan y avisan a E2E (S9). */
const SIMPLES = CATALOGOS.slice(0, 5);
const RELACIONES = CATALOGOS.slice(5);
/** La respuesta de un RAC lleva también su correo. */
const conCorreo = (c: Catalogo, correo: string | null = null) => (c.correo ? { correo } : {});

/** Filas del fixture (99N001…99N006). */
const FILA = { editar: 1, borrar: 2, otro: 3, enUso: 4, na: 5, sinCambios: 6 } as const;
const NA = "Es una opción Estructural que otras herramientas necesitan.No se puede borrar";
const SIN_CAMBIOS = "No hay cambios que guardar";
const SOLO_TRAMITADORES = "Solo las personas tramitadoras pueden modificar las entidades.";
const SOLO_LECTURA = "Solo lectura: estás viendo como otra persona";
const LARGO = "El nombre no puede tener más de 255 caracteres.";
const LARGO_CORREO = "El correo no puede tener más de 255 caracteres.";
const duplicado = (c: Catalogo) =>
  `Ese nombre de ${c.enDuplicado ?? c.etiqueta} ya está registrado`;
const falta = (c: Catalogo) => `Falta el campo ${c.etiqueta}`;
const ORIGINAL = { nombre: "UAT cat libre editar", descripcion: "Descripción original" };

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

async function crearAppConAviso(): Promise<FastifyInstance> {
  await sembrarUsuarios(bd.db);
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    avisoCambioE2E: puertoAviso,
  });
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  const cliente = new pg.Client({ connectionString: bd.url });
  await cliente.connect();
  try {
    const ruta = join(import.meta.dirname, "..", "docs", "uat", "preparacion-catalogos.sql");
    await cliente.query(readFileSync(ruta, "utf8"));
  } finally {
    await cliente.end();
  }
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  avisos = [];
  avisoFalla = false;
  app = await crearAppConAviso();
  tramitadora = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

type Cabeceras = Record<string, string>;
const url = (c: Catalogo, id?: number | string) =>
  `/api/entidades/${c.clave}${id === undefined ? "" : `/${id}`}`;
const alta = (c: Catalogo, cuerpo: unknown, headers: Cabeceras = tramitadora) =>
  app.inject({ method: "POST", url: url(c), headers, payload: cuerpo as object });
const edita = (
  c: Catalogo,
  id: number | string,
  cuerpo: unknown,
  headers: Cabeceras = tramitadora,
) => app.inject({ method: "PUT", url: url(c, id), headers, payload: cuerpo as object });
const baja = (c: Catalogo, id: number | string, headers: Cabeceras = tramitadora) =>
  app.inject({ method: "DELETE", url: url(c, id), headers });

type Fila = { id: number; nombre: string; descripcion: string | null };
async function fila(c: Catalogo, id: number): Promise<Fila | undefined> {
  const { rows } =
    await sql<Fila>`SELECT ${sql.ref(c.id)} AS id, ${sql.ref(c.nombre)} AS nombre, descripcion
    FROM ${sql.table(`expedientes_legacy.${c.tabla}`)} WHERE ${sql.ref(c.id)} = ${id}`.execute(
      bd.db,
    );
  return rows[0];
}
async function porNombre(c: Catalogo, nombre: string): Promise<Fila[]> {
  const { rows } =
    await sql<Fila>`SELECT ${sql.ref(c.id)} AS id, ${sql.ref(c.nombre)} AS nombre, descripcion
    FROM ${sql.table(`expedientes_legacy.${c.tabla}`)} WHERE ${sql.ref(c.nombre)} = ${nombre}`.execute(
      bd.db,
    );
  return rows;
}

/** Todo lo que estas operaciones podrían tocar: los cinco catálogos (primero) y después los expedientes, sus CPV y las cachés. */
async function instantanea(): Promise<string> {
  const tablas = [
    ...CATALOGOS.map((c) => c.tabla),
    "tbexpedientes",
    "tbexpedientescpvs",
    "tbexpedientescomerciales",
    "tbexpedienteslugaresejecucion",
    "tbexpedientespecal",
    "tbexpedientesracs",
    "tbexpedientesconentidades",
    "tbe2eenlaces",
    "tbe2ecola",
    "tbultimocambio",
  ];
  const partes: unknown[] = [];
  for (const tabla of tablas) {
    const { rows } =
      await sql`SELECT * FROM ${sql.table(`expedientes_legacy.${tabla}`)} ORDER BY 1`.execute(
        bd.db,
      );
    partes.push(rows);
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
  const avisados = avisos.length;
  const res = await operacion();
  expect(avisos.length, "no avisa a E2E").toBe(avisados);
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
}

describe.each(CATALOGOS)("catálogo $clave", (c) => {
  const id = (n: number) => c.base + n;
  const restaurar = () => edita(c, id(FILA.editar), ORIGINAL);

  describe("alta (POST)", () => {
    it("feliz: da de alta con nombre y descripción por identity y responde 201", async () => {
      const res = await alta(c, { nombre: "UAT alta feliz", descripcion: "Una descripción" });
      expect(res.statusCode, res.body).toBe(201);
      const { id: nuevo, ...resto } = res.json();
      expect(resto).toEqual({
        nombre: "UAT alta feliz",
        descripcion: "Una descripción",
        ...conCorreo(c),
      });
      expect(nuevo).toBeGreaterThan(0);
      expect(await fila(c, nuevo)).toEqual({
        id: nuevo,
        nombre: "UAT alta feliz",
        descripcion: "Una descripción",
      });
    });

    it("feliz: sin descripción (ausente, vacía, de espacios o nula) guarda NULL", async () => {
      for (const [nombre, descripcion] of [
        ["UAT alta sin descripción", undefined],
        ["UAT alta descripción vacía", ""],
        ["UAT alta descripción espacios", "   "],
        ["UAT alta descripción nula", null],
      ] as const) {
        const res = await alta(c, { nombre, descripcion });
        expect(res.statusCode, res.body).toBe(201);
        expect(res.json().descripcion).toBeNull();
        expect((await fila(c, res.json().id))?.descripcion).toBeNull();
      }
    });

    it("recorta el nombre y la descripción antes de guardar (S4)", async () => {
      const res = await alta(c, { nombre: "  UAT recortado  ", descripcion: "  texto  " });
      expect(res.statusCode, res.body).toBe(201);
      expect(await fila(c, res.json().id)).toMatchObject({
        nombre: "UAT recortado",
        descripcion: "texto",
      });
    });

    it("triste: nombre vacío → «Falta el campo»", async () => {
      await rechaza(() => alta(c, { nombre: "" }), 409, falta(c));
      await rechaza(() => alta(c, { nombre: "", descripcion: "huérfana" }), 409, falta(c));
    });

    it("triste: nombre de solo espacios → «Falta el campo» (el legacy lo aceptaba)", async () => {
      await rechaza(() => alta(c, { nombre: "     " }), 409, falta(c));
      await rechaza(() => alta(c, { nombre: " \t\n " }), 409, falta(c));
    });

    it("triste: nombre duplicado exacto → «Ese nombre de … ya está registrado»", async () => {
      await rechaza(() => alta(c, { nombre: "UAT cat otro" }), 409, duplicado(c));
    });

    it("triste: duplicado con otras mayúsculas o con espacios alrededor", async () => {
      await rechaza(() => alta(c, { nombre: "uat CAT OTRO" }), 409, duplicado(c));
      await rechaza(() => alta(c, { nombre: "  UAT cat otro  " }), 409, duplicado(c));
      await rechaza(() => alta(c, { nombre: "n/a" }), 409, duplicado(c));
    });

    it("triste: cuerpo no válido → 400 y no escribe", async () => {
      await rechaza(() => alta(c, {}), 400, /^Parámetros no válidos/);
      await rechaza(() => alta(c, { nombre: 7 }), 400, /^Parámetros no válidos/);
      await rechaza(() => alta(c, { nombre: "x", extra: 1 }), 400, /^Parámetros no válidos/);
      await rechaza(() => alta(c, { nombre: "UAT nul\u0000" }), 400, /^Parámetros no válidos/);
    });

    it("límite: apóstrofo y punto y coma se guardan tal cual (el legacy fallaba con la comilla)", async () => {
      const nombre = 'UAT O\'Neill; "Sección" 1 -- DROP';
      const res = await alta(c, { nombre, descripcion: "d'esc; ripción" });
      expect(res.statusCode, res.body).toBe(201);
      expect(await porNombre(c, nombre)).toEqual([
        { id: res.json().id, nombre, descripcion: "d'esc; ripción" },
      ]);
      const lista = await app.inject({ method: "GET", url: url(c), headers: tramitadora });
      expect(lista.json().filas.map((f: Fila) => f.nombre)).toContain(nombre);
    });

    it("límite: 255 caracteres entran (los espacios no cuentan); 256 se rechazan con un mensaje claro", async () => {
      const justo = "ñ".repeat(255);
      const res = await alta(c, { nombre: ` ${justo} ` });
      expect(res.statusCode, res.body).toBe(201);
      expect((await porNombre(c, justo)).length).toBe(1);
      if (c.maxNombre === null) {
        // `lugarejecucion` es `text`: no hay tope de 255 (el legacy lo guardaba como Memo).
        const largo = "l".repeat(256);
        const sinTope = await alta(c, { nombre: largo });
        expect(sinTope.statusCode, sinTope.body).toBe(201);
        expect((await porNombre(c, largo)).length).toBe(1);
      } else {
        await rechaza(() => alta(c, { nombre: "a".repeat(256) }), 400, LARGO);
      }
    });

    it("triste: el correo solo existe en RAC; en los demás catálogos es un cuerpo no válido", async () => {
      if (c.correo) return;
      await rechaza(
        () => alta(c, { nombre: "UAT con correo", correo: "x@y.z" }),
        400,
        /^Parámetros no válidos/,
      );
    });

    it("límite: dos altas iguales a la vez → una gana y la otra recibe el duplicado", async () => {
      for (const [a, b] of [
        ["UAT carrera exacta", "UAT carrera exacta"],
        ["UAT carrera mayúsculas", "uat CARRERA mayúsculas"],
      ] as const) {
        const [x, y] = await Promise.all([alta(c, { nombre: a }), alta(c, { nombre: b })]);
        expect([x.statusCode, y.statusCode].sort(), `${x.body} ${y.body}`).toEqual([201, 409]);
        const perdedora = x.statusCode === 409 ? x : y;
        expect(perdedora.json().error).toBe(duplicado(c));
        const { rows } = await sql`SELECT 1 FROM ${sql.table(`expedientes_legacy.${c.tabla}`)}
          WHERE lower(${sql.ref(c.nombre)}) = lower(${a})`.execute(bd.db);
        expect(rows.length).toBe(1);
      }
    });
  });

  describe("edición (PUT)", () => {
    it("feliz: cambia nombre y descripción de esa fila (por id) y no toca las demás", async () => {
      const otra = JSON.stringify(await fila(c, id(FILA.otro)));
      const res = await edita(c, id(FILA.editar), {
        nombre: "UAT editado",
        descripcion: "Nueva descripción",
      });
      expect(res.statusCode, res.body).toBe(200);
      const esperado = {
        id: id(FILA.editar),
        nombre: "UAT editado",
        descripcion: "Nueva descripción",
        ...conCorreo(c),
      };
      expect(res.json()).toEqual(esperado);
      const { correo: _, ...guardada } = esperado as typeof esperado & { correo?: null };
      expect(await fila(c, id(FILA.editar))).toEqual(guardada);
      expect(JSON.stringify(await fila(c, id(FILA.otro)))).toBe(otra);
      await restaurar();
    });

    it("feliz: vaciar la descripción la deja a NULL y cambiar solo la descripción no toca el nombre", async () => {
      const vaciar = await edita(c, id(FILA.sinCambios), {
        nombre: "UAT cat sin cambios",
        descripcion: "  ",
      });
      expect(vaciar.statusCode, vaciar.body).toBe(200);
      expect((await fila(c, id(FILA.sinCambios)))?.descripcion).toBeNull();
      const poner = await edita(c, id(FILA.sinCambios), {
        nombre: "UAT cat sin cambios",
        descripcion: "Sin tocar",
      });
      expect(poner.statusCode, poner.body).toBe(200);
      expect(await fila(c, id(FILA.sinCambios))).toEqual({
        id: id(FILA.sinCambios),
        nombre: "UAT cat sin cambios",
        descripcion: "Sin tocar",
      });
    });

    it("triste: sin cambios → «No hay cambios que guardar» (también con espacios alrededor)", async () => {
      const igual = { nombre: "UAT cat sin cambios", descripcion: "Sin tocar" };
      await rechaza(() => edita(c, id(FILA.sinCambios), igual), 409, SIN_CAMBIOS);
      await rechaza(
        () =>
          edita(c, id(FILA.sinCambios), {
            nombre: " UAT cat sin cambios ",
            descripcion: " Sin tocar ",
          }),
        409,
        SIN_CAMBIOS,
      );
    });

    it("triste: nombre vacío o de espacios → «Falta el campo»", async () => {
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "" }), 409, falta(c));
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "   " }), 409, falta(c));
    });

    it("triste: renombrar al nombre de otro id (también con otras mayúsculas) → duplicado", async () => {
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "UAT cat otro" }), 409, duplicado(c));
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "UAT CAT OTRO" }), 409, duplicado(c));
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "n/a" }), 409, duplicado(c));
    });

    it("triste: id inexistente → 404; id no numérico o cero → 400", async () => {
      const cuerpo = { nombre: "UAT nada" };
      await rechaza(() => edita(c, c.base + 900, cuerpo), 404, /^No se ha encontrado/);
      await rechaza(() => edita(c, "abc", cuerpo), 400, /^Parámetros no válidos/);
      await rechaza(() => edita(c, "0", cuerpo), 400, /^Parámetros no válidos/);
    });

    it("triste: 256 caracteres → 400 con mensaje claro y no escribe (Lugares, sin tope, los admite)", async () => {
      if (c.maxNombre === null) {
        const res = await edita(c, id(FILA.editar), { ...ORIGINAL, nombre: "b".repeat(256) });
        expect(res.statusCode, res.body).toBe(200);
        await restaurar();
        return;
      }
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "b".repeat(256) }), 400, LARGO);
    });

    it("límite: cambiar solo las mayúsculas del propio nombre es un cambio y no choca consigo mismo", async () => {
      const res = await edita(c, id(FILA.editar), { ...ORIGINAL, nombre: "UAT CAT LIBRE EDITAR" });
      expect(res.statusCode, res.body).toBe(200);
      expect((await fila(c, id(FILA.editar)))?.nombre).toBe("UAT CAT LIBRE EDITAR");
      await restaurar();
    });

    it("límite: apóstrofo y punto y coma al editar", async () => {
      const nombre = "UAT d'Artagnan; 2";
      const res = await edita(c, id(FILA.editar), { ...ORIGINAL, nombre });
      expect(res.statusCode, res.body).toBe(200);
      expect((await fila(c, id(FILA.editar)))?.nombre).toBe(nombre);
      await restaurar();
    });

    it("límite: el último gana (dos ediciones seguidas de la misma fila)", async () => {
      await edita(c, id(FILA.editar), { ...ORIGINAL, nombre: "UAT primero" });
      const segundo = await edita(c, id(FILA.editar), { ...ORIGINAL, nombre: "UAT segundo" });
      expect(segundo.statusCode, segundo.body).toBe(200);
      expect((await fila(c, id(FILA.editar)))?.nombre).toBe("UAT segundo");
      await restaurar();
    });
  });

  describe("baja (DELETE)", () => {
    it("feliz: borra la fila libre, por id y solo esa", async () => {
      const nueva = await alta(c, { nombre: "UAT para borrar", descripcion: "x" });
      const total = async () =>
        (
          await sql<{ n: number }>`SELECT count(*)::int AS n
            FROM ${sql.table(`expedientes_legacy.${c.tabla}`)}`.execute(bd.db)
        ).rows[0]?.n;
      const antes = await total();
      const res = await baja(c, nueva.json().id);
      expect(res.statusCode, res.body).toBe(204);
      expect(await fila(c, nueva.json().id)).toBeUndefined();
      expect(await total()).toBe((antes as number) - 1);
      expect(await fila(c, id(FILA.otro))).toBeDefined();
    });

    it("triste: «N/A» no se borra", async () => {
      await rechaza(() => baja(c, id(FILA.na)), 409, NA);
    });

    it("triste: en uso (por id) se rechaza con el mensaje del catálogo y las relaciones quedan intactas", async () => {
      await rechaza(() => baja(c, id(FILA.enUso)), 409, c.enUso);
      expect(await fila(c, id(FILA.enUso))).toBeDefined();
      const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM expedientes_legacy.tbexpedientescpvs WHERE idexpediente IN (99601, 99602)`.execute(
        bd.db,
      );
      expect(rows[0]?.n).toBe(2);
    });

    it("triste: id inexistente → 404; id no numérico → 400", async () => {
      await rechaza(() => baja(c, c.base + 900), 404, /^No se ha encontrado/);
      await rechaza(() => baja(c, "abc"), 400, /^Parámetros no válidos/);
    });
  });

  describe("permisos", () => {
    it("un técnico recibe 403 en alta, edición y baja y no se escribe nada", async () => {
      const tecnico = await sesionDe(app, CONSULTA);
      await rechaza(() => alta(c, { nombre: "UAT técnico" }, tecnico), 403, SOLO_TRAMITADORES);
      await rechaza(
        () => edita(c, id(FILA.editar), { nombre: "UAT técnico" }, tecnico),
        403,
        SOLO_TRAMITADORES,
      );
      await rechaza(() => baja(c, id(FILA.borrar), tecnico), 403, SOLO_TRAMITADORES);
    });

    it("sin sesión recibe 401 y no se escribe nada", async () => {
      const sesion = "Sesión no iniciada.";
      await rechaza(() => alta(c, { nombre: "UAT anónimo" }, {}), 401, sesion);
      await rechaza(() => edita(c, id(FILA.editar), { nombre: "UAT anónimo" }, {}), 401, sesion);
      await rechaza(() => baja(c, id(FILA.borrar), {}), 401, sesion);
    });
  });
});

describe("«Ver como» y «Actuar como»", () => {
  const c = CATALOGOS[0] as Catalogo;

  async function suplantar(modo: "ver" | "actuar") {
    const admin = await sesionDe(app, MARTA);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: sujeto.id, motivo: "Revisar los catálogos", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers: admin,
        payload: { motivo: "Corregir un catálogo" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return admin;
  }

  it("«Ver como» una tramitadora: 403 de solo lectura en las tres operaciones y no se escribe nada", async () => {
    const admin = await suplantar("ver");
    await rechaza(() => alta(c, { nombre: "UAT ver como" }, admin), 403, SOLO_LECTURA);
    await rechaza(
      () => edita(c, c.base + FILA.editar, { nombre: "UAT ver como" }, admin),
      403,
      SOLO_LECTURA,
    );
    await rechaza(() => baja(c, c.base + FILA.borrar, admin), 403, SOLO_LECTURA);
    // La lectura sigue permitida.
    const lista = await app.inject({ method: "GET", url: url(c), headers: admin });
    expect(lista.statusCode).toBe(200);
  });

  it("«Actuar como» sin confirmar da 428 y no escribe; confirmando, escribe y audita al actor y al sujeto", async () => {
    const admin = await suplantar("actuar");
    await rechaza(() => alta(c, { nombre: "UAT actuar como" }, admin), 428, /X-Confirmar-Actuar/);
    const confirmado = { ...admin, "x-confirmar-actuar": "1" };
    const res = await alta(c, { nombre: "UAT actuar como" }, confirmado);
    expect(res.statusCode, res.body).toBe(201);
    expect((await porNombre(c, "UAT actuar como")).length).toBe(1);
    const borrada = await baja(c, res.json().id, confirmado);
    expect(borrada.statusCode, borrada.body).toBe(204);
    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .select(["actor_id", "sujeto_id", "metodo", "ruta", "resultado"])
      .orderBy("id")
      .execute();
    const marta = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", MARTA)
      .executeTakeFirstOrThrow();
    const carla = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const escrituras = auditoria.filter((a) => a.ruta.startsWith("/api/entidades/ejercitos"));
    expect(escrituras.map((a) => [a.metodo, a.resultado])).toEqual([
      ["POST", 428],
      ["POST", 201],
      ["DELETE", 204],
    ]);
    for (const a of escrituras) {
      expect([a.actor_id, a.sujeto_id]).toEqual([marta.id, carla.id]);
    }
  });
});

describe("lo que ya existía sigue igual (PRESERVE)", () => {
  it("la lectura sigue siendo solo para tramitadores y devuelve lo escrito, ordenado por nombre", async () => {
    const c = CATALOGOS[1] as Catalogo;
    const tecnico = await sesionDe(app, CONSULTA);
    const res = await app.inject({ method: "GET", url: url(c), headers: tecnico });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "Solo las personas tramitadoras pueden consultar las entidades.",
    });
    const creada = await alta(c, { nombre: "aaa UAT al principio", descripcion: "d" });
    expect(creada.statusCode).toBe(201);
    const lista = await app.inject({
      method: "GET",
      url: `${url(c)}?q=aaa%20uat`,
      headers: tramitadora,
    });
    expect(lista.json().filas).toEqual([
      { id: creada.json().id, nombre: "aaa UAT al principio", descripcion: "d" },
    ]);
  });

  it("los catálogos que aún no se editan responden 404 a las escrituras y no escriben", async () => {
    const antes = await instantanea();
    for (const clave of ["empresas"]) {
      const res = await app.inject({
        method: "POST",
        url: `/api/entidades/${clave}`,
        headers: tramitadora,
        payload: { nombre: "UAT todavía no" },
      });
      expect(res.statusCode, clave).toBe(404);
    }
    const desconocido = await app.inject({
      method: "POST",
      url: "/api/entidades/usuarios",
      headers: tramitadora,
      payload: { nombre: "x" },
    });
    expect(desconocido.statusCode).toBe(404);
    expect(desconocido.json()).toEqual({ error: "Catálogo desconocido." });
    expect(await instantanea()).toBe(antes);
  });
});

describe("sin efectos laterales (S9)", () => {
  it("renombrar una fila en uso de los cinco catálogos simples no escribe en la caché de entidades, ni en la cola E2E, ni en los expedientes, ni avisa", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    for (const c of SIMPLES) {
      const res = await edita(c, c.base + FILA.enUso, {
        nombre: `UAT renombrada ${c.clave}`,
        descripcion: "x",
      });
      expect(res.statusCode, res.body).toBe(200);
    }
    const despues = JSON.parse(await instantanea()) as unknown[][];
    // Solo cambian las cinco tablas de estos catálogos (las primeras); lo demás queda idéntico.
    expect(despues.slice(SIMPLES.length)).toEqual(antes.slice(SIMPLES.length));
    expect(despues.slice(0, SIMPLES.length)).not.toEqual(antes.slice(0, SIMPLES.length));
    expect(avisos).toEqual([]);
    for (const c of SIMPLES) {
      await edita(c, c.base + FILA.enUso, {
        nombre: "UAT cat en uso",
        descripcion: "Usada por expedientes",
      });
    }
  });
});

describe("«en uso» y el bloqueo de la fila (S10)", () => {
  it("la comprobación va después de bloquear la fila: un uso confirmado mientras la baja espera la rechaza", async () => {
    const c = CATALOGOS[2] as Catalogo; // grados
    const nueva = await alta(c, { nombre: "UAT bloqueo", descripcion: "x" });
    const objetivo: number = nueva.json().id;
    const trx = await bd.db.startTransaction().execute();
    try {
      await sql`SELECT 1 FROM expedientes_legacy.tbgradosclasificacion
        WHERE idgradoclasificacion = ${objetivo} FOR UPDATE`.execute(trx);
      let respondida = false;
      const peticion = baja(c, objetivo).then((r) => {
        respondida = true;
        return r;
      });
      await new Promise((r) => setTimeout(r, 500));
      // La baja espera el bloqueo de la fila: no ha borrado ni ha respondido.
      expect(respondida).toBe(false);
      await sql`UPDATE expedientes_legacy.tbexpedientes SET idgradoclasificacion = ${objetivo}
        WHERE idexpediente = 99603`.execute(trx);
      await trx.commit().execute();
      const res = await peticion;
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().error).toBe(c.enUso);
      expect(await fila(c, objetivo)).toBeDefined();
    } finally {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET idgradoclasificacion = NULL
        WHERE idexpediente = 99603`.execute(bd.db);
    }
    const libre = await baja(c, objetivo);
    expect(libre.statusCode, libre.body).toBe(204);
  });
});

describe("RAC: el correo (RACOperaciones.Registrar)", () => {
  const c = CATALOGOS[8] as Catalogo;
  const FAMILIA = c.base + 7;
  const CON_CORREO = c.base + 8;
  const correoDe = async (id: number) =>
    (
      await sql<{ correo: string | null }>`SELECT correo FROM expedientes_legacy.tbracs
        WHERE idrac = ${id}`.execute(bd.db)
    ).rows[0]?.correo;
  const ORIGINAL_CON_CORREO = {
    nombre: "UAT cat con correo",
    descripcion: "Para el correo",
    correo: "con.correo@ejemplo.invalid",
  };

  it("feliz: el alta guarda el correo recortado y responde con él", async () => {
    const res = await alta(c, { nombre: "UAT RAC alta", correo: "  rac.alta@ejemplo.invalid  " });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ nombre: "UAT RAC alta", correo: "rac.alta@ejemplo.invalid" });
    expect(await correoDe(res.json().id)).toBe("rac.alta@ejemplo.invalid");
  });

  it("feliz: sin correo (ausente, vacío, de espacios o nulo) se guarda NULL, como el legacy", async () => {
    for (const [nombre, correo] of [
      ["UAT RAC sin correo", undefined],
      ["UAT RAC correo vacío", ""],
      ["UAT RAC correo espacios", "   "],
      ["UAT RAC correo nulo", null],
    ] as const) {
      const res = await alta(c, { nombre, correo });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().correo).toBeNull();
      expect(await correoDe(res.json().id)).toBeNull();
    }
  });

  it("feliz: cambiar solo el correo de una fila sin uso es un cambio válido y no avisa a nadie", async () => {
    const res = await edita(c, CON_CORREO, {
      ...ORIGINAL_CON_CORREO,
      correo: "nuevo@ejemplo.invalid",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      id: CON_CORREO,
      nombre: "UAT cat con correo",
      descripcion: "Para el correo",
      correo: "nuevo@ejemplo.invalid",
    });
    expect(await correoDe(CON_CORREO)).toBe("nuevo@ejemplo.invalid");
    expect(avisos).toEqual([]);
    await edita(c, CON_CORREO, ORIGINAL_CON_CORREO);
  });

  it("feliz: vaciar el correo lo deja a NULL", async () => {
    const res = await edita(c, CON_CORREO, { ...ORIGINAL_CON_CORREO, correo: "  " });
    expect(res.statusCode, res.body).toBe(200);
    expect(await correoDe(CON_CORREO)).toBeNull();
    await edita(c, CON_CORREO, ORIGINAL_CON_CORREO);
  });

  it("triste: sin ningún cambio, correo incluido → «No hay cambios que guardar»; omitir el correo ES un cambio", async () => {
    await rechaza(
      () => edita(c, CON_CORREO, { ...ORIGINAL_CON_CORREO, correo: " con.correo@ejemplo.invalid " }),
      409,
      SIN_CAMBIOS,
    );
    const sinCorreo = { nombre: "UAT cat con correo", descripcion: "Para el correo" };
    const res = await edita(c, CON_CORREO, sinCorreo);
    expect(res.statusCode, res.body).toBe(200);
    expect(await correoDe(CON_CORREO)).toBeNull();
    await edita(c, CON_CORREO, ORIGINAL_CON_CORREO);
  });

  it("límite: el legacy no valida el formato; apóstrofo y punto y coma se guardan tal cual; 255 entra y 256 no", async () => {
    const raro = "o'neill; no es un correo";
    const ok = await alta(c, { nombre: "UAT RAC correo raro", correo: raro });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(await correoDe(ok.json().id)).toBe(raro);
    const maximo = "c".repeat(255);
    const entra = await alta(c, { nombre: "UAT RAC correo 255", correo: maximo });
    expect(entra.statusCode, entra.body).toBe(201);
    await rechaza(
      () => alta(c, { nombre: "UAT RAC correo 256", correo: "c".repeat(256) }),
      400,
      LARGO_CORREO,
    );
    await rechaza(
      () => edita(c, CON_CORREO, { ...ORIGINAL_CON_CORREO, correo: "c".repeat(256) }),
      400,
      LARGO_CORREO,
    );
  });

  it("triste: un correo con NUL es un cuerpo no válido y no escribe", async () => {
    await rechaza(
      () => alta(c, { nombre: "UAT RAC nul", correo: "a\u0000b" }),
      400,
      /^Parámetros no válidos/,
    );
  });

  it("S9: cambiar solo el correo de un RAC en uso avisa a E2E por familia (el legacy lo hace desde #267)", async () => {
    const res = await edita(c, FAMILIA, {
      nombre: "UAT cat familia",
      descripcion: "Usada por una familia enlazada",
      correo: "otro.familia@ejemplo.invalid",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([99611, 99613]);
    await edita(c, FAMILIA, {
      nombre: "UAT cat familia",
      descripcion: "Usada por una familia enlazada",
      correo: "familia@ejemplo.invalid",
    });
  });

  it("S9: cambiar solo la descripción de un RAC en uso no avisa", async () => {
    const res = await edita(c, FAMILIA, {
      nombre: "UAT cat familia",
      descripcion: "Otra descripción",
      correo: "familia@ejemplo.invalid",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([]);
    await edita(c, FAMILIA, {
      nombre: "UAT cat familia",
      descripcion: "Usada por una familia enlazada",
      correo: "familia@ejemplo.invalid",
    });
  });
});

describe.each(RELACIONES)("catálogo $clave: efectos de renombrar (S9, ResyncCatalogo)", (c) => {
  const id = (n: number) => c.base + n;
  const FAMILIA = 7;
  const SIN_USO = { nombre: "UAT cat libre editar", descripcion: "Descripción original" };
  const de = (n: number, nombre: string, descripcion: string | null) => ({
    nombre,
    descripcion,
    ...(c.correo ? { correo: n === FAMILIA ? "familia@ejemplo.invalid" : null } : {}),
  });
  const familia = (nombre: string) => de(FAMILIA, nombre, "Usada por una familia enlazada");
  const enUso = (nombre: string) => de(4, nombre, "Usada por expedientes");
  const vuelta = () => edita(c, id(FAMILIA), familia("UAT cat familia"));
  const vueltaEnUso = () => edita(c, id(4), enUso("UAT cat en uso"));

  it("renombrar una fila sin uso no recalcula ni avisa: no cambia nada fuera del catálogo", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    const res = await edita(c, id(FILA.editar), { ...SIN_USO, nombre: "UAT sin uso renombrada" });
    expect(res.statusCode, res.body).toBe(200);
    const despues = JSON.parse(await instantanea()) as unknown[][];
    expect(despues.slice(CATALOGOS.length)).toEqual(antes.slice(CATALOGOS.length));
    expect(avisos).toEqual([]);
    await edita(c, id(FILA.editar), SIN_USO);
  });

  it("renombrar una fila en uso avisa una vez por cada expediente enlazado de familias distintas", async () => {
    const res = await edita(c, id(FILA.enUso), enUso("UAT cat en uso renombrada"));
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([99601, 99602]);
    await vueltaEnUso();
  });

  it("avisa una sola vez por familia, solo a los enlazados, y no avisa al expediente de control", async () => {
    const res = await edita(c, id(FAMILIA), familia("UAT cat familia renombrada"));
    expect(res.statusCode, res.body).toBe(200);
    // 99611 y 99612 son de la misma familia (avisa el primero); 99613 es de otra; 99614 no está enlazado y
    // 99604 (control) no usa esta fila.
    expect(avisos).toEqual([99611, 99613]);
    await vuelta();
  });

  it("cambiar solo las mayúsculas del nombre también recalcula y avisa (defecto del legacy corregido, L7)", async () => {
    const res = await edita(c, id(FAMILIA), familia("UAT CAT FAMILIA"));
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([99611, 99613]);
    await vuelta();
  });

  it("cambiar solo la descripción no avisa", async () => {
    const res = await edita(c, id(FAMILIA), de(FAMILIA, "UAT cat familia", "Solo la descripción"));
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([]);
    await vuelta();
  });

  it("un fallo del aviso a E2E no deshace lo guardado y la respuesta sigue siendo 200", async () => {
    avisoFalla = true;
    const res = await edita(c, id(FAMILIA), familia("UAT cat familia con fallo"));
    expect(res.statusCode, res.body).toBe(200);
    expect(avisos).toEqual([99611, 99613]);
    expect((await fila(c, id(FAMILIA)))?.nombre).toBe("UAT cat familia con fallo");
    avisoFalla = false;
    await vuelta();
  });

  it("una edición rechazada no avisa ni escribe (duplicado de otro id)", async () => {
    await rechaza(() => edita(c, id(FAMILIA), familia("uat CAT otro")), 409, duplicado(c));
  });

  it("no escribe la caché de entidades (Opción B), ni la cola E2E, ni el último cambio, ni las relaciones", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    const nombres = CATALOGOS.map((x) => x.tabla);
    const res = await edita(c, id(FAMILIA), familia("UAT cat familia renombrada"));
    expect(res.statusCode, res.body).toBe(200);
    const despues = JSON.parse(await instantanea()) as unknown[][];
    const tablas = [
      ...nombres,
      "tbexpedientes",
      "tbexpedientescpvs",
      "tbexpedientescomerciales",
      "tbexpedienteslugaresejecucion",
      "tbexpedientespecal",
      "tbexpedientesracs",
      "tbexpedientesconentidades",
      "tbe2eenlaces",
      "tbe2ecola",
      "tbultimocambio",
    ];
    for (const [i, tabla] of tablas.entries()) {
      const cambia = tabla === c.tabla || (c.clave === "pecal" && tabla === "tbexpedientes");
      if (cambia) expect(despues[i], tabla).not.toEqual(antes[i]);
      else expect(despues[i], tabla).toEqual(antes[i]);
    }
    await vuelta();
  });

  it("la baja de una fila en uso deja intactas sus relaciones con los expedientes", async () => {
    const relaciones = async () =>
      (
        await sql<{
          n: number;
        }>`SELECT count(*)::int AS n FROM ${sql.table(`expedientes_legacy.${RELACION[c.clave]}`)}
          WHERE ${sql.ref(c.id)} = ANY(${[id(3), id(4), id(FAMILIA)]}::int[])`.execute(bd.db)
      ).rows[0]?.n;
    const antes = await relaciones();
    expect(antes).toBe(8);
    await rechaza(() => baja(c, id(FILA.enUso)), 409, c.enUso);
    const prefijo = c.enUso.slice(0, c.enUso.indexOf("\n"));
    await rechaza(
      () => baja(c, id(FAMILIA)),
      409,
      `${prefijo}\nUAT-CT-11\nUAT-CT-12\nUAT-CT-13\nUAT-CT-14`,
    );
    expect(await relaciones()).toBe(antes);
  });
});

const RELACION: Record<string, string> = {
  comerciales: "tbexpedientescomerciales",
  lugares: "tbexpedienteslugaresejecucion",
  pecal: "tbexpedientespecal",
  racs: "tbexpedientesracs",
};

describe("PECAL: tbexpedientes.cadenapecal y pecal (ActualizarCadenaPECAL)", () => {
  const c = CATALOGOS[7] as Catalogo;
  const familia = (nombre: string) => ({ nombre, descripcion: "Usada por una familia enlazada" });
  type Cadena = { id: number; cadenapecal: string | null; pecal: string | null };
  const cadenas = async (): Promise<Record<number, Omit<Cadena, "id">>> => {
    const { rows } = await sql<Cadena>`SELECT idexpediente AS id, cadenapecal, pecal
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente BETWEEN 99601 AND 99614 ORDER BY 1`.execute(
      bd.db,
    );
    return Object.fromEntries(rows.map(({ id, ...resto }) => [id, resto]));
  };
  const SIN = { cadenapecal: null, pecal: null };

  it("el fixture parte de las cadenas que el legacy calcularía", async () => {
    const antes = await cadenas();
    expect(antes[99601]).toEqual({ cadenapecal: "UAT cat en uso", pecal: "Sí" });
    expect(antes[99603]?.cadenapecal ?? null).toBeNull();
    expect(antes[99604]).toEqual({ cadenapecal: "UAT cat otro", pecal: "Sí" });
    expect(antes[99612]).toEqual({ cadenapecal: "UAT cat familia|UAT cat otro", pecal: "Sí" });
  });

  it("renombrar recalcula exactamente los expedientes afectados, con las cadenas ordenadas por nombre, y no toca los demás", async () => {
    const antes = await cadenas();
    const res = await edita(c, c.base + 7, familia("ZZ UAT renombrada"));
    expect(res.statusCode, res.body).toBe(200);
    const despues = await cadenas();
    const nuevo = { cadenapecal: "ZZ UAT renombrada", pecal: "Sí" };
    expect(despues[99611]).toEqual(nuevo);
    expect(despues[99612]).toEqual({ cadenapecal: "UAT cat otro|ZZ UAT renombrada", pecal: "Sí" });
    expect(despues[99613]).toEqual(nuevo);
    expect(despues[99614]).toEqual(nuevo);
    for (const id of [99601, 99602, 99603, 99604])
      expect(despues[id], String(id)).toEqual(antes[id] ?? SIN);
    await edita(c, c.base + 7, familia("UAT cat familia"));
    expect(await cadenas()).toEqual(antes);
  });

  it("límite: renombrar con otras mayúsculas deja la cadena con la nueva capitalización", async () => {
    const res = await edita(c, c.base + 7, familia("UAT CAT FAMILIA"));
    expect(res.statusCode, res.body).toBe(200);
    expect((await cadenas())[99611]).toEqual({ cadenapecal: "UAT CAT FAMILIA", pecal: "Sí" });
    await edita(c, c.base + 7, familia("UAT cat familia"));
  });

  it("límite: un nombre de 255 caracteres cabe en la cadena de un expediente con un solo PECAL", async () => {
    const largo = "p".repeat(255);
    const res = await edita(c, c.base + 4, {
      nombre: largo,
      descripcion: "Usada por expedientes",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await cadenas())[99601]).toEqual({ cadenapecal: largo, pecal: "Sí" });
    await edita(c, c.base + 4, { nombre: "UAT cat en uso", descripcion: "Usada por expedientes" });
  });

  it("triste: si la cadena de algún expediente pasaría de 255 caracteres, se rechaza y no se escribe nada", async () => {
    // 99612 usa este PECAL y «UAT cat otro»: 250 + «|» + 12 = 263 > varchar(255).
    await rechaza(
      () => edita(c, c.base + 7, familia("q".repeat(250))),
      409,
      "Con ese nombre, la cadena de PECAL de algún expediente superaría los 255 caracteres.",
    );
  });

  it("en uso solo por la tabla de relación: la baja se rechaza aunque el expediente no tenga la cadena", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET cadenapecal = NULL, pecal = 'No'
      WHERE idexpediente = 99614`.execute(bd.db);
    try {
      await rechaza(() => baja(c, c.base + 7), 409, /^Esa PECAL forma parte de estos expedientes/);
    } finally {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET cadenapecal = 'UAT cat familia', pecal = 'Sí'
        WHERE idexpediente = 99614`.execute(bd.db);
    }
  });
});

describe("Lugares: texto sin tope de 255 (lugarejecucion es text)", () => {
  const c = CATALOGOS[6] as Catalogo;

  it("límite: un texto muy largo, de miles de caracteres, se guarda entero y se lista", async () => {
    const largo = Array.from({ length: 400 }, (_, i) => `Lugar ${i}`).join(", ");
    expect(largo.length).toBeGreaterThan(3000);
    const res = await alta(c, { nombre: largo });
    expect(res.statusCode, res.body).toBe(201);
    expect((await fila(c, res.json().id))?.nombre).toBe(largo);
    const lista = await app.inject({ method: "GET", url: url(c), headers: tramitadora });
    expect(lista.json().filas.map((f: Fila) => f.nombre)).toContain(largo);
    // El mismo texto otra vez (con otras mayúsculas) es un duplicado, también con tanto texto.
    await rechaza(() => alta(c, { nombre: largo.toUpperCase() }), 409, duplicado(c));
    expect((await baja(c, res.json().id)).statusCode).toBe(204);
  });

  it("triste: un texto de decenas de miles de caracteres sin repeticiones no cabe en el índice único: 400 con mensaje y no escribe", async () => {
    const aleatorio = randomBytes(12_000).toString("base64");
    await rechaza(
      () => alta(c, { nombre: aleatorio }),
      400,
      "El nombre es demasiado largo para guardarse.",
    );
    await rechaza(
      () => edita(c, c.base + FILA.editar, { ...ORIGINAL, nombre: aleatorio }),
      400,
      "El nombre es demasiado largo para guardarse.",
    );
  });
});

describe.each(RELACIONES)("catálogo $clave: baja concurrente", (c) => {
  it("S10: una fila enlazada mientras la baja espera la rechaza (en uso por relación) y no desvincula nada", async () => {
    const nueva = await alta(c, { nombre: "UAT bloqueo relación", descripcion: "x" });
    const objetivo: number = nueva.json().id;
    const relacion = sql.table(`expedientes_legacy.${RELACION[c.clave]}`);
    const trx = await bd.db.startTransaction().execute();
    try {
      await sql`SELECT 1 FROM ${sql.table(`expedientes_legacy.${c.tabla}`)}
        WHERE ${sql.ref(c.id)} = ${objetivo} FOR UPDATE`.execute(trx);
      let respondida = false;
      const peticion = baja(c, objetivo).then((r) => {
        respondida = true;
        return r;
      });
      await new Promise((r) => setTimeout(r, 500));
      // La baja espera el bloqueo de la fila: no ha borrado ni ha respondido.
      expect(respondida).toBe(false);
      await sql`INSERT INTO ${relacion} (${sql.ref(c.id)}, idexpediente)
        VALUES (${objetivo}, 99603)`.execute(trx);
      await trx.commit().execute();
      const res = await peticion;
      expect(res.statusCode, res.body).toBe(409);
      const prefijo = c.enUso.slice(0, c.enUso.indexOf("\n"));
      expect(res.json().error).toBe(`${prefijo}\nUAT-CT-03`);
      expect(await fila(c, objetivo)).toBeDefined();
      const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${relacion}
        WHERE ${sql.ref(c.id)} = ${objetivo}`.execute(bd.db);
      expect(rows[0]?.n).toBe(1);
    } finally {
      await sql`DELETE FROM ${relacion} WHERE ${sql.ref(c.id)} = ${objetivo}`.execute(bd.db);
    }
    const libre = await baja(c, objetivo);
    expect(libre.statusCode, libre.body).toBe(204);
  });
});

describe("aviso real a E2E al renombrar (adaptador de la carpeta de entrada)", () => {
  let carpeta: string;

  beforeAll(async () => {
    await sql`CREATE SCHEMA IF NOT EXISTS lanzadera_legacy`.execute(bd.db);
    await sql`CREATE TABLE IF NOT EXISTS lanzadera_legacy.tbusuariosaplicaciones (
      id integer PRIMARY KEY, correousuario varchar(255), nombre varchar(255))`.execute(bd.db);
  });
  beforeEach(async () => {
    await app.close();
    carpeta = mkdtempSync(join(tmpdir(), "catalogos-e2e-"));
    app = await buildApp({
      commit: "test",
      db: bd.db,
      sessionSecret: SESSION_SECRET,
      carpetaEntradaE2E: carpeta,
    });
    tramitadora = await sesionDe(app, TRAMITADORA);
  });
  afterEach(() => {
    rmSync(carpeta, { recursive: true, force: true });
  });

  /** Raíces de las filas de la cola, en el orden en que se encolaron. */
  const raicesEncoladas = async () =>
    (
      await sql<{ idexpediente: number }>`SELECT idexpediente FROM expedientes_legacy.tbe2ecola
        ORDER BY idcola`.execute(bd.db)
    ).rows.map((r) => r.idexpediente);

  it("renombrar un comercial en uso encola una instantánea por familia enlazada, y una fila sin uso no encola nada", async () => {
    const c = CATALOGOS[5] as Catalogo;
    const antes = (await raicesEncoladas()).length;
    const sinUso = await edita(c, c.base + FILA.editar, { ...ORIGINAL, nombre: "UAT sin uso 2" });
    expect(sinUso.statusCode, sinUso.body).toBe(200);
    expect((await raicesEncoladas()).length).toBe(antes);
    await edita(c, c.base + FILA.editar, ORIGINAL);
    const res = await edita(c, c.base + 7, {
      nombre: "UAT cat familia E2E",
      descripcion: "Usada por una familia enlazada",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await raicesEncoladas()).slice(antes)).toEqual([99611, 99613]);
    const devuelta = await edita(c, c.base + 7, {
      nombre: "UAT cat familia",
      descripcion: "Usada por una familia enlazada",
    });
    expect(devuelta.statusCode, devuelta.body).toBe(200);
  });

  it("cambiar solo el correo de un RAC en uso encola una instantánea por familia (el correo va en el JSON de E2E)", async () => {
    const c = CATALOGOS[8] as Catalogo;
    const antes = (await raicesEncoladas()).length;
    const cuerpo = { nombre: "UAT cat familia", descripcion: "Usada por una familia enlazada" };
    const res = await edita(c, c.base + 7, { ...cuerpo, correo: "e2e.familia@ejemplo.invalid" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await raicesEncoladas()).slice(antes)).toEqual([99611, 99613]);
    await edita(c, c.base + 7, { ...cuerpo, correo: "familia@ejemplo.invalid" });
  });
});
