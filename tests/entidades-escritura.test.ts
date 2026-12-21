import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { CONSULTA, crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta, edición y baja de los catálogos simples (Ejércitos, CPV, Grados, Órganos y Oficinas), fixture primero:
 * los datos son los de docs/uat/preparacion-catalogos.sql (la misma preparación que la UAT) y cada regla se
 * prueba con su caso feliz, sus tristes (comprobando que no se escribe nada) y sus límites. Los mensajes son
 * los literales de classes/{Ejercito,CPV,GradoClasificacion,OrganoContratacion,OficinaPrograma}Operaciones.cls
 * (Registrar y Eliminar), copiados aquí a propósito para no depender de la implementación.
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
  /** Mensaje de la baja de la fila «en uso» (004). */
  enUso: string;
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
  },
  {
    clave: "cpv",
    tabla: "tbcpv",
    id: "idcpv",
    nombre: "cpv",
    etiqueta: "CPV",
    base: 992000,
    enUso: `Ese CPV forma parte de estos expedientes ${LISTA_EXPEDIENTES}`,
  },
  {
    clave: "grados",
    tabla: "tbgradosclasificacion",
    id: "idgradoclasificacion",
    nombre: "gradoclasificacion",
    etiqueta: "GradoClasificacion",
    base: 993000,
    enUso: "Al menos un expediente usa este grado de clasificación",
  },
  {
    clave: "organos",
    tabla: "tborganoscontratacion",
    id: "idorganocontratacion",
    nombre: "organocontratacion",
    etiqueta: "OrganoContratacion",
    base: 994000,
    enUso: "Al menos un expediente usa este OrganoContratacion",
  },
  {
    clave: "oficinas",
    tabla: "tboficinasprograma",
    id: "idoficinaprograma",
    nombre: "oficinaprograma",
    etiqueta: "OficinaPrograma",
    base: 995000,
    enUso: "Al menos un expediente usa este OficinaPrograma",
  },
];

/** Filas del fixture (99N001…99N006). */
const FILA = { editar: 1, borrar: 2, otro: 3, enUso: 4, na: 5, sinCambios: 6 } as const;
const NA = "Es una opción Estructural que otras herramientas necesitan.No se puede borrar";
const SIN_CAMBIOS = "No hay cambios que guardar";
const SOLO_TRAMITADORES = "Solo las personas tramitadoras pueden modificar las entidades.";
const SOLO_LECTURA = "Solo lectura: estás viendo como otra persona";
const LARGO = "El nombre no puede tener más de 255 caracteres.";
const duplicado = (c: Catalogo) => `Ese nombre de ${c.etiqueta} ya está registrado`;
const falta = (c: Catalogo) => `Falta el campo ${c.etiqueta}`;
const ORIGINAL = { nombre: "UAT cat libre editar", descripcion: "Descripción original" };

let bd: BdTemporal;
let app: FastifyInstance;
let tramitadora: { cookie: string };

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
  app = await crearApp(bd);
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
    "tbexpedientesconentidades",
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

/** La petición se rechaza con ese estado y mensaje y no se escribe nada en ninguna tabla. */
async function rechaza(
  operacion: () => Promise<LightMyRequestResponse>,
  estado: number,
  mensaje: string | RegExp,
) {
  const antes = await instantanea();
  const res = await operacion();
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
      expect(resto).toEqual({ nombre: "UAT alta feliz", descripcion: "Una descripción" });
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
      await rechaza(() => alta(c, { nombre: "a".repeat(256) }), 400, LARGO);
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
      };
      expect(res.json()).toEqual(esperado);
      expect(await fila(c, id(FILA.editar))).toEqual(esperado);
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

    it("triste: 256 caracteres → 400 con mensaje claro y no escribe", async () => {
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
    for (const clave of ["comerciales", "empresas", "lugares", "pecal", "racs"]) {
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
  it("renombrar una fila en uso no escribe en la caché de entidades, ni en la cola E2E, ni en los expedientes", async () => {
    const antes = JSON.parse(await instantanea()) as unknown[][];
    for (const c of CATALOGOS) {
      const res = await edita(c, c.base + FILA.enUso, {
        nombre: `UAT renombrada ${c.clave}`,
        descripcion: "x",
      });
      expect(res.statusCode, res.body).toBe(200);
    }
    const despues = JSON.parse(await instantanea()) as unknown[][];
    // Solo cambian las cinco tablas de los catálogos (las primeras); lo demás queda idéntico.
    expect(despues.slice(CATALOGOS.length)).toEqual(antes.slice(CATALOGOS.length));
    expect(despues.slice(0, CATALOGOS.length)).not.toEqual(antes.slice(0, CATALOGOS.length));
    for (const c of CATALOGOS) {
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
