import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger, type StructuredLogEvent } from "@dys/registro";
import type { LightMyRequestResponse } from "fastify";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import type { Alcance } from "../src/shared/maquinas.js";
import { APLICACIONES } from "./ayudas.js";
import { type Abierto, abrirBanco, type Cliente, foto } from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, PNG, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
const salida: string[] = [];
const clientes = new Map<string, Cliente>();

/** Las siete combinaciones posibles de alcances. */
const COMBINACIONES: Alcance[][] = [
  ["leer"],
  ["actualizar"],
  ["administrar"],
  ["leer", "actualizar"],
  ["leer", "administrar"],
  ["actualizar", "administrar"],
  ["leer", "actualizar", "administrar"],
];
const nombreDe = (alcances: readonly Alcance[]) => alcances.join("+");
const idDe = (alcances: readonly Alcance[]) => `ia-${alcances.join("-")}`;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "DEBUG",
    stdout: { write: (l: string) => salida.push(l) },
    stderr: { write: (l: string) => salida.push(l) },
  });
  a = await abrirBanco(bd, { logger });
  for (const alcances of COMBINACIONES) {
    clientes.set(nombreDe(alcances), await a.darDeAlta(idDe(alcances), alcances));
  }
});
afterAll(async () => {
  await a.cerrar();
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  salida.length = 0;
});

const cliente = (alcances: readonly Alcance[]) => clientes.get(nombreDe(alcances)) as Cliente;

type Contexto = { id: number; vinculo?: number; pantallazo?: number };
type Caso = {
  accion: string;
  /** Alcances de los que basta uno para hacerlo; `[]` si ninguna máquina puede. */
  basta: Alcance[];
  ok: number;
  preparar: () => Promise<Contexto>;
  llamar: (token: string, c: Contexto) => Promise<LightMyRequestResponse>;
};

const PNG_CABECERA = { "content-type": "image/png" };
const nuevaAlta = (solicitantes = ["Persona X"]) => ({
  aplicacion: "alfa",
  titulo: "Desde la IA",
  descripcion: "Alta por API.",
  solicitantes,
});

function casos(): Caso[] {
  const { alta, en, issue } = atajos(a.banco);
  const get = (url: (c: Contexto) => string) => (token: string, c: Contexto) =>
    a.api(token, "GET", url(c));
  const enBacklog = async () => ({ id: await alta() });
  const escribir =
    (
      metodo: "POST" | "PUT",
      url: (c: Contexto) => string,
      cuerpo: object | ((c: Contexto) => object),
    ) =>
    (token: string, c: Contexto) =>
      a.api(token, metodo, url(c), typeof cuerpo === "function" ? cuerpo(c) : cuerpo);
  return [
    {
      accion: "ver lista",
      basta: ["leer"],
      ok: 200,
      preparar: enBacklog,
      llamar: get(() => "/api/tareas"),
    },
    {
      accion: "ver detalle",
      basta: ["leer"],
      ok: 200,
      preparar: enBacklog,
      llamar: get((c) => `/api/tareas/${c.id}`),
    },
    {
      accion: "buscar por issue o PR",
      basta: ["leer"],
      ok: 200,
      preparar: enBacklog,
      llamar: get(() => "/api/vinculos?repositorio=org-ejemplo/repo-alfa&numero=100&tipo=issue"),
    },
    {
      accion: "ver pantallazo",
      basta: ["leer"],
      ok: 200,
      preparar: async () => {
        const id = await alta();
        const res = await a.banco.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
          cabeceras: PNG_CABECERA,
        });
        return { id, pantallazo: res.json().id };
      },
      llamar: get((c) => `/api/tareas/${c.id}/pantallazos/${c.pantallazo}`),
    },
    {
      accion: "crear",
      basta: ["administrar"],
      ok: 201,
      preparar: async () => ({ id: 0 }),
      llamar: escribir("POST", () => "/api/tareas", nuevaAlta()),
    },
    {
      accion: "planificar",
      basta: ["administrar"],
      ok: 200,
      preparar: enBacklog,
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/planificar`, {
        fechaPrevista: "2027-02-01",
        motivo: "Entra en la entrega.",
      }),
    },
    {
      accion: "descartar",
      basta: ["administrar"],
      ok: 200,
      preparar: enBacklog,
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/descartar`, { motivo: "Duplicada." }),
    },
    {
      accion: "poner fechas",
      basta: ["administrar"],
      ok: 200,
      preparar: enBacklog,
      llamar: escribir("PUT", (c) => `/api/tareas/${c.id}/fechas`, {
        fechaPrevista: "2027-03-01",
        motivo: "Se retrasa.",
      }),
    },
    {
      accion: "cambiar solicitantes",
      basta: ["administrar"],
      ok: 200,
      preparar: enBacklog,
      llamar: escribir("PUT", (c) => `/api/tareas/${c.id}/personas`, {
        solicitantes: ["Otra Persona"],
      }),
    },
    {
      accion: "cambiar resolutores",
      basta: ["actualizar", "administrar"],
      ok: 200,
      preparar: enBacklog,
      llamar: escribir("PUT", (c) => `/api/tareas/${c.id}/personas`, { resolutores: ["IA Uno"] }),
    },
    {
      accion: "vincular una issue (y pasar a desarrollo)",
      basta: ["actualizar", "administrar"],
      ok: 201,
      preparar: async () => ({ id: await en("planificada") }),
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/vinculos`, {
        tipo: "issue",
        numero: 321,
      }),
    },
    {
      accion: "vincular una PR",
      basta: ["actualizar", "administrar"],
      ok: 201,
      preparar: async () => ({ id: await en("desarrollo") }),
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/vinculos`, { tipo: "pr", numero: 322 }),
    },
    {
      accion: "desvincular",
      basta: ["actualizar", "administrar"],
      ok: 200,
      preparar: async () => {
        const id = await en("desarrollo");
        await issue(id, 101);
        const d = await atajos(a.banco).detalle(id);
        return { id, vinculo: d.rondas[0].issues[1].id };
      },
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/vinculos/${c.vinculo}/quitar`, {
        motivo: "Era otra.",
      }),
    },
    {
      accion: "pasar a prueba",
      basta: ["actualizar", "administrar"],
      ok: 200,
      preparar: async () => ({ id: await en("desarrollo") }),
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/mover`, { a: "prueba" }),
    },
    {
      accion: "comentar",
      basta: ["actualizar", "administrar"],
      ok: 201,
      preparar: enBacklog,
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/comentarios`, { texto: "Hecho." }),
    },
    {
      accion: "subir pantallazo",
      basta: ["actualizar", "administrar"],
      ok: 201,
      preparar: enBacklog,
      llamar: (token, c) =>
        a.api(token, "POST", `/api/tareas/${c.id}/pantallazos`, PNG, PNG_CABECERA),
    },
    {
      accion: "enviar la ficha de prueba",
      basta: [],
      ok: 200,
      preparar: async () => ({ id: await en("prueba") }),
      llamar: escribir("POST", (c) => `/api/tareas/${c.id}/ficha`, {
        ronda: 1,
        resultado: "aprobada",
        probado: "Todo.",
      }),
    },
  ];
}

describe("alcance × acción: 7 combinaciones de alcances por cada acción", () => {
  const nombres = [
    "ver lista",
    "ver detalle",
    "buscar por issue o PR",
    "ver pantallazo",
    "crear",
    "planificar",
    "descartar",
    "poner fechas",
    "cambiar solicitantes",
    "cambiar resolutores",
    "vincular una issue (y pasar a desarrollo)",
    "vincular una PR",
    "desvincular",
    "pasar a prueba",
    "comentar",
    "subir pantallazo",
    "enviar la ficha de prueba",
  ];
  for (const nombre of nombres) {
    for (const alcances of COMBINACIONES) {
      it(`${nombre} con [${nombreDe(alcances)}]`, async () => {
        const caso = casos().find((c) => c.accion === nombre) as Caso;
        const permitido = alcances.some((x) => caso.basta.includes(x));
        const c = await caso.preparar();
        const antes = await foto(a.banco);
        const res = await caso.llamar(cliente(alcances).token, c);
        if (permitido) {
          expect(res.statusCode, res.body).toBe(caso.ok);
        } else {
          expect(res.statusCode, res.body).toBe(403);
          // Un rechazo no cambia nada.
          expect(await foto(a.banco)).toBe(antes);
        }
      });
    }
  }
});

describe("lo que ve y lo que no ve una máquina", () => {
  it("con `leer` recibe el detalle de lo que escribe; sin `leer`, solo {id, codigo}", async () => {
    const { en } = atajos(a.banco);
    const id = await en("planificada");
    const cuerpo = { tipo: "issue", numero: 400 };
    const conLeer = await a.api(
      cliente(["leer", "actualizar"]).token,
      "POST",
      `/api/tareas/${id}/vinculos`,
      cuerpo,
    );
    expect(conLeer.statusCode).toBe(201);
    expect(conLeer.json()).toMatchObject({
      id,
      titulo: expect.any(String),
      rondas: expect.any(Array),
    });
    const id2 = await en("planificada");
    const sinLeer = await a.api(
      cliente(["actualizar"]).token,
      "POST",
      `/api/tareas/${id2}/vinculos`,
      cuerpo,
    );
    expect(sinLeer.statusCode).toBe(201);
    expect(sinLeer.json()).toEqual({ id: id2, codigo: `DES-${String(id2).padStart(4, "0")}` });
    const creada = await a.api(cliente(["administrar"]).token, "POST", "/api/tareas", nuevaAlta());
    expect(Object.keys(creada.json()).sort()).toEqual(["codigo", "id"]);
    const comentario = await a.api(
      cliente(["actualizar"]).token,
      "POST",
      `/api/tareas/${id2}/comentarios`,
      { texto: "x" },
    );
    expect(Object.keys(comentario.json()).sort()).toEqual(["codigo", "id"]);
    const personas = await a.api(
      cliente(["actualizar"]).token,
      "PUT",
      `/api/tareas/${id2}/personas`,
      { resolutores: ["IA Uno"] },
    );
    expect(Object.keys(personas.json()).sort()).toEqual(["codigo", "id"]);
    const foto1 = await a.api(
      cliente(["actualizar"]).token,
      "POST",
      `/api/tareas/${id2}/pantallazos`,
      PNG,
      PNG_CABECERA,
    );
    expect(Object.keys(foto1.json())).toEqual(["id"]);
  });

  it("sin `leer`, un conflicto no cuenta en qué estado está la tarea; con `leer`, sí", async () => {
    const { en } = atajos(a.banco);
    const id = await en("aprobada");
    const intento = (alcances: Alcance[]) =>
      a.api(cliente(alcances).token, "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    const sin = await intento(["actualizar"]);
    const con = await intento(["leer", "actualizar"]);
    expect(sin.statusCode).toBe(409);
    expect(con.statusCode).toBe(409);
    expect(con.json().error).toContain("Aprobadas");
    expect(sin.json()).toEqual({
      error: "La operación no es posible en el estado actual de la tarea.",
    });
    expect(sin.body).not.toMatch(/Aprobadas|Propuestas|desarrollo/);
    // Lo mismo con un 422: sin PR no se puede pasar a prueba, y no se dice más.
    const enDesarrollo = await en("planificada");
    await a.banco.pedir("admin", "POST", `/api/tareas/${enDesarrollo}/vinculos`, {
      tipo: "issue",
      numero: 9,
    });
    const sin422 = await a.api(
      cliente(["actualizar"]).token,
      "POST",
      `/api/tareas/${enDesarrollo}/mover`,
      { a: "prueba" },
    );
    expect(sin422.statusCode).toBe(422);
    expect(sin422.json()).toEqual({
      error: "La operación no es posible en el estado actual de la tarea.",
    });
    const con422 = await a.api(
      cliente(["leer", "actualizar"]).token,
      "POST",
      `/api/tareas/${enDesarrollo}/mover`,
      { a: "prueba" },
    );
    expect(con422.statusCode).toBe(422);
    expect(con422.json().error).toContain("PR");
  });

  it("404 frente a 403: sin el alcance siempre 403, sea cual sea la tarea; con él, 404 si no existe", async () => {
    const { alta } = atajos(a.banco);
    const id = await alta();
    const sinAlcance = cliente(["leer"]).token;
    const existente = await a.api(sinAlcance, "POST", `/api/tareas/${id}/comentarios`, {
      texto: "x",
    });
    const inexistente = await a.api(sinAlcance, "POST", "/api/tareas/999999/comentarios", {
      texto: "x",
    });
    expect(existente.statusCode).toBe(403);
    expect(inexistente.statusCode).toBe(403);
    expect(inexistente.body).toBe(existente.body);
    // Sin `leer` tampoco se averigua qué ids hay leyendo.
    const sinLeer = cliente(["actualizar"]).token;
    const l1 = await a.api(sinLeer, "GET", `/api/tareas/${id}`);
    const l2 = await a.api(sinLeer, "GET", "/api/tareas/999999");
    expect([l1.statusCode, l2.statusCode]).toEqual([403, 403]);
    expect(l2.body).toBe(l1.body);
    // Con el alcance, una tarea que no existe es un 404 que no dice nada más.
    const conAlcance = await a.api(
      cliente(["actualizar"]).token,
      "POST",
      "/api/tareas/999999/comentarios",
      { texto: "x" },
    );
    expect(conAlcance.statusCode).toBe(404);
    expect(conAlcance.json()).toEqual({ error: "La tarea no existe." });
    expect(
      (
        await a.api(cliente(["actualizar"]).token, "POST", "/api/tareas/abc/comentarios", {
          texto: "x",
        })
      ).statusCode,
    ).toBe(404);
  });

  it("una máquina trabaja con todas las aplicaciones configuradas, y con las demás no", async () => {
    const { alta } = atajos(a.banco);
    const delAlfa = await alta();
    const res = await a.api(cliente(["leer", "administrar"]).token, "POST", "/api/tareas", {
      ...nuevaAlta(),
      aplicacion: "gamma",
    });
    expect(res.statusCode).toBe(201);
    const lista = await a.api(cliente(["leer"]).token, "GET", "/api/tareas");
    expect(
      lista
        .json()
        .map((t: { aplicacion: string }) => t.aplicacion)
        .sort(),
    ).toEqual(["alfa", "gamma"]);
    expect((await a.api(cliente(["leer"]).token, "GET", `/api/tareas/${delAlfa}`)).statusCode).toBe(
      200,
    );
    const inexistente = await a.api(cliente(["administrar"]).token, "POST", "/api/tareas", {
      ...nuevaAlta(),
      aplicacion: "no-existe",
    });
    expect(inexistente.statusCode).toBe(404);
    expect(inexistente.json()).toEqual({ error: "La aplicación no existe." });
    expect(
      (await a.api(cliente(["leer"]).token, "GET", "/api/tareas?aplicacion=no-existe")).statusCode,
    ).toBe(404);
  });

  it("una aplicación retirada de la configuración no la lee una máquina, aunque la lea el administrador general", async () => {
    const { alta } = atajos(a.banco);
    const id = await alta();
    const sinAlfa = await abrirBanco(bd, {
      aplicaciones: APLICACIONES.filter((x) => x.clave !== "alfa"),
    });
    try {
      const m = await sinAlfa.darDeAlta("ia-retirada", ["leer", "actualizar"]);
      expect((await sinAlfa.api(m.token, "GET", `/api/tareas/${id}`)).statusCode).toBe(404);
      expect((await sinAlfa.api(m.token, "GET", "/api/tareas")).json()).toEqual([]);
      expect(
        (await sinAlfa.api(m.token, "POST", `/api/tareas/${id}/comentarios`, { texto: "x" }))
          .statusCode,
      ).toBe(404);
      expect((await sinAlfa.banco.pedir("admin", "GET", `/api/tareas/${id}`)).statusCode).toBe(200);
    } finally {
      await sinAlfa.cerrar();
      await sql`DELETE FROM desarrollo.clientes_movimientos WHERE client_id = 'ia-retirada'`.execute(
        bd.db,
      );
      await sql`DELETE FROM desarrollo.clientes WHERE client_id = 'ia-retirada'`.execute(bd.db);
    }
  });
});

describe("quién consta como autor", () => {
  it("el historial, la tarea y la auditoría dicen «IA · <nombre del cliente>» y se ignora el autor que mande", async () => {
    const admin = cliente(["leer", "actualizar", "administrar"]);
    const alta = await a.api(admin.token, "POST", "/api/tareas", {
      ...nuevaAlta(),
      autor: "Una persona inventada",
    });
    expect(alta.statusCode).toBe(201);
    expect(alta.json().autor).toBe("IA · Cliente ia-leer-actualizar-administrar");
    const id = alta.json().id as number;
    for (const [metodo, url, cuerpo] of [
      ["POST", `/api/tareas/${id}/comentarios`, { texto: "ok", autor: "Falsa" }],
      [
        "POST",
        `/api/tareas/${id}/planificar`,
        { fechaPrevista: "2027-01-10", motivo: "Sí.", autor: "Otra" },
      ],
      ["PUT", `/api/tareas/${id}/personas`, { resolutores: ["IA Uno"], autor: "Falsa" }],
    ] as const) {
      const res = await a.api(admin.token, metodo, url, cuerpo);
      expect(res.statusCode, url).toBeLessThan(300);
    }
    const subida = await a.api(
      admin.token,
      "POST",
      `/api/tareas/${id}/pantallazos`,
      PNG,
      PNG_CABECERA,
    );
    expect(subida.statusCode).toBe(201);
    const d = await atajos(a.banco).detalle(id);
    expect(d.movimientos.map((m: { autor: string }) => m.autor)).toEqual(
      Array(d.movimientos.length).fill("IA · Cliente ia-leer-actualizar-administrar"),
    );
    expect(d.movimientos.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(d)).not.toMatch(/inventada|Falsa|Otra"/);
    const auditoria = salida
      .map((l) => JSON.parse(l) as StructuredLogEvent)
      .filter((e) => e.event.category === "audit" && e.event.action.startsWith("tarea."));
    expect(auditoria.length).toBeGreaterThanOrEqual(5);
    for (const e of auditoria) {
      expect(e.details?.sujeto_id).toBe("maquina:ia-leer-actualizar-administrar");
    }
  });

  it("a una persona sí se le sigue rechazando el campo autor (cuerpos estrictos)", async () => {
    const res = await a.banco.pedir("admin", "POST", "/api/tareas", {
      ...nuevaAlta(),
      autor: "Quien sea",
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("una máquina que crea tareas", () => {
  it("tiene que decir quién pide el cambio: sin solicitantes, 400 y no se crea nada", async () => {
    const antes = await foto(a.banco);
    const { solicitantes: _quitado, ...sinSolicitantes } = nuevaAlta();
    const res = await a.api(cliente(["administrar"]).token, "POST", "/api/tareas", sinSolicitantes);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Petición no válida: solicitantes." });
    expect(await foto(a.banco)).toBe(antes);
    const bien = await a.api(
      cliente(["leer", "administrar"]).token,
      "POST",
      "/api/tareas",
      nuevaAlta(["Ana", "Luis"]),
    );
    expect(bien.statusCode).toBe(201);
    expect(bien.json().solicitantes).toEqual(["Ana", "Luis"]);
  });
});
