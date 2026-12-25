import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { type Abierto, abrirBanco, type Cliente } from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

const REPO_ALFA = "org-ejemplo/repo-alfa";
const REPO_COMUN = "org-ejemplo/paquete-comun";
const MOTIVO = "Se olvidó vincular la PR de corrección al cerrar la ronda.";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let t: ReturnType<typeof atajos>;
let todo: Cliente;
let lineas: string[];

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  lineas = [];
  const sink = { write: (l: string) => void lineas.push(l) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "INFO",
    stdout: sink,
    stderr: sink,
  });
  a = await abrirBanco(bd, { logger });
  t = atajos(a.banco);
  todo = await a.darDeAlta("ia-todo", ["leer", "actualizar", "administrar"]);
});
afterEach(async () => {
  await a.cerrar();
});

const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos"].map(
        async (tabla) =>
          (await sql.raw(`SELECT * FROM desarrollo.${tabla} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

const tarde = (id: number, cuerpo: object, quien: Parameters<typeof a.banco.pedir>[0] = "admin") =>
  a.banco.pedir(quien, "POST", `/api/tareas/${id}/vinculos`, cuerpo);

const auditoria = () =>
  lineas
    .map(
      (l) =>
        JSON.parse(l) as {
          event: { category: string; action: string };
          details?: Record<string, unknown>;
        },
    )
    .filter((e) => e.event.category === "audit");

describe("añadir un vínculo olvidado a una ronda cerrada", () => {
  it("la administradora general añade una PR a la ronda 1 de una tarea rechazada: queda marcada, en el historial y en la auditoría, y la tarea no se mueve", async () => {
    const id = await t.en("rechazada");
    const antes = await t.detalle(id);
    lineas.length = 0;

    const res = await tarde(id, { tipo: "pr", numero: 201, ronda: 1, motivo: MOTIVO });
    expect(res.statusCode).toBe(201);

    const d = res.json();
    expect(d.columna).toBe("rechazada");
    expect(d.ronda).toBe(antes.ronda);
    expect(d.rondas).toHaveLength(1);
    expect(d.rondas[0].prs.map((v: { numero: number }) => v.numero)).toEqual([200, 201]);
    const [original, nuevo] = d.rondas[0].prs;
    // Lo que ya estaba, intacto y sin marca; lo añadido, con su motivo y su autora.
    expect(original).toEqual(antes.rondas[0].prs[0]);
    expect(original.motivoTarde).toBeNull();
    expect(nuevo).toMatchObject({
      repositorio: REPO_ALFA,
      numero: 201,
      autor: "Persona Prueba02",
      motivoTarde: MOTIVO,
    });
    expect(d.rondas[0].ficha).toEqual(antes.rondas[0].ficha);
    expect(d.rondas[0].issues).toEqual(antes.rondas[0].issues);

    expect(d.movimientos.at(-1)).toMatchObject({
      tipo: "vincular_tarde",
      ronda: 1,
      autor: "Persona Prueba02",
      de: null,
      a: null,
      texto: `PR ${REPO_ALFA}#201. Motivo: ${MOTIVO}`,
    });
    // La auditoría lleva qué se hizo, nunca el motivo ni textos de usuario.
    expect(auditoria().map((e) => e.event.action)).toEqual(["tarea.vincular_tarde"]);
    expect(auditoria()[0]?.details).toMatchObject({ aplicacion: "alfa", ronda: 1, tipo: "pr" });
    expect(lineas.join("")).not.toContain(MOTIVO);
  });

  it("también una issue, de otro repositorio, en una tarea aprobada; y la búsqueda del código a la tarea la devuelve marcada", async () => {
    const id = await t.en("aprobada");
    const res = await tarde(id, {
      tipo: "issue",
      numero: 77,
      repositorio: REPO_COMUN,
      ronda: 1,
      motivo: MOTIVO,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().columna).toBe("aprobada");
    const busqueda = await a.banco.pedir(
      "admin",
      "GET",
      `/api/vinculos?repositorio=${REPO_COMUN}&numero=77&tipo=issue`,
    );
    expect(busqueda.json()).toMatchObject([{ ronda: 1, numero: 77, motivoTarde: MOTIVO }]);
  });

  it("con la ronda 2 abierta, añade a la ronda 1 sin tocar la 2 ni la columna", async () => {
    const id = await t.en("rechazada");
    await t.issue(id, 101);
    await t.pr(id, 301);
    const antes = await t.detalle(id);
    const res = await tarde(id, { tipo: "pr", numero: 202, ronda: 1, motivo: MOTIVO });
    expect(res.statusCode).toBe(201);
    const d = res.json();
    expect(d.columna).toBe("desarrollo");
    expect(d.rondas[1]).toEqual(antes.rondas[1]);
    expect(d.rondas[0].prs.map((v: { numero: number }) => v.numero)).toEqual([200, 202]);
    expect(d).toMatchObject({ ronda: 2, numIssues: 1, numPrs: 1 });
  });

  it("una issue que no se usó antes no abre una ronda nueva ni mueve la tarea rechazada", async () => {
    const id = await t.en("rechazada");
    const res = await tarde(id, { tipo: "issue", numero: 555, ronda: 1, motivo: MOTIVO });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ columna: "rechazada", ronda: 1 });
    expect(res.json().rondas).toHaveLength(1);
  });

  it.each([
    ["sin motivo", { tipo: "pr", numero: 9, ronda: 1 }],
    ["con el motivo en blanco", { tipo: "pr", numero: 9, ronda: 1, motivo: "   " }],
    [
      "con un motivo de más de 1000 caracteres",
      { tipo: "pr", numero: 9, ronda: 1, motivo: "x".repeat(1001) },
    ],
    ["con motivo pero sin ronda", { tipo: "pr", numero: 9, motivo: MOTIVO }],
    ["con la ronda 0", { tipo: "pr", numero: 9, ronda: 0, motivo: MOTIVO }],
    ["con la ronda fraccionaria", { tipo: "pr", numero: 9, ronda: 1.5, motivo: MOTIVO }],
    [
      "con un campo que no existe",
      { tipo: "pr", numero: 9, ronda: 1, motivo: MOTIVO, tarde: true },
    ],
  ])("%s: 400 y nada cambia", async (_caso, cuerpo) => {
    const id = await t.en("rechazada");
    const antes = await foto();
    const res = await tarde(id, cuerpo);
    expect(res.statusCode).toBe(400);
    expect(await foto()).toBe(antes);
  });

  it("un vínculo que ya está en la ronda: 409 y nada cambia", async () => {
    const id = await t.en("rechazada");
    const antes = await foto();
    const res = await tarde(id, { tipo: "pr", numero: 200, ronda: 1, motivo: MOTIVO });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("Ya está vinculado en esta ronda.");
    expect(await foto()).toBe(antes);
  });

  it("la ronda en curso (sin ficha) no es una ronda cerrada: 409; una ronda que no existe, 404", async () => {
    const id = await t.en("desarrollo");
    const antes = await foto();
    const abierta = await tarde(id, { tipo: "pr", numero: 9, ronda: 1, motivo: MOTIVO });
    expect(abierta.statusCode).toBe(409);
    expect(abierta.json().error).toBe("La ronda 1 sigue abierta: vincula sin indicar la ronda.");
    const inexistente = await tarde(id, { tipo: "pr", numero: 9, ronda: 7, motivo: MOTIVO });
    expect(inexistente.statusCode).toBe(404);
    expect(inexistente.json().error).toBe("La ronda no existe.");
    expect(await foto()).toBe(antes);
  });

  it("solo la administradora general: la tramitadora de la aplicación, otra aplicación y quien no tiene papel, no", async () => {
    const id = await t.en("rechazada");
    const antes = await foto();
    const tramitadora = await tarde(
      id,
      { tipo: "pr", numero: 9, ronda: 1, motivo: MOTIVO },
      "alfa",
    );
    expect(tramitadora.statusCode).toBe(403);
    expect(
      (await tarde(id, { tipo: "pr", numero: 9, ronda: 1, motivo: MOTIVO }, "beta")).statusCode,
    ).toBe(404);
    expect(
      (await tarde(id, { tipo: "pr", numero: 9, ronda: 1, motivo: MOTIVO }, "sinPapel")).statusCode,
    ).toBe(403);
    expect(await foto()).toBe(antes);
    expect(auditoria().filter((e) => e.event.action === "tarea.vincular_tarde")).toEqual([]);
  });

  it("una máquina, con cualquier alcance, recibe 403 y nada cambia", async () => {
    const id = await t.en("rechazada");
    const lectora = await a.darDeAlta("ia-lectora", ["leer"]);
    const antes = await foto();
    for (const cliente of [todo, lectora]) {
      const res = await a.api(cliente.token, "POST", `/api/tareas/${id}/vinculos`, {
        tipo: "pr",
        numero: 9,
        ronda: 1,
        motivo: MOTIVO,
      });
      expect(res.statusCode, cliente.id).toBe(403);
      expect(res.json()).toEqual({ error: "No tienes permiso para hacer esto." });
    }
    expect(await foto()).toBe(antes);
  });

  it("una máquina sigue vinculando en la ronda abierta como antes", async () => {
    const id = await t.en("desarrollo");
    const res = await a.api(todo.token, "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 9,
    });
    expect(res.statusCode).toBe(201);
  });

  it("sin indicar la ronda, una ronda cerrada sigue sin admitir vínculos (409), en una tarea aprobada o rechazada", async () => {
    const aprobada = await t.en("aprobada");
    const rechazada = await t.en("rechazada");
    const antes = await foto();
    for (const id of [aprobada, rechazada]) {
      const res = await tarde(id, { tipo: "pr", numero: 9 });
      expect(res.statusCode, String(id)).toBe(409);
    }
    expect(await foto()).toBe(antes);
  });

  it("nada de una ronda cerrada se quita, tampoco lo añadido tarde", async () => {
    const id = await t.en("rechazada");
    const { rondas } = (
      await tarde(id, { tipo: "pr", numero: 201, ronda: 1, motivo: MOTIVO })
    ).json();
    const antes = await foto();
    for (const vinculo of rondas[0].prs) {
      const res = await a.banco.pedir(
        "admin",
        "POST",
        `/api/tareas/${id}/vinculos/${vinculo.id}/quitar`,
        {
          motivo: "Error.",
        },
      );
      expect(res.statusCode).toBe(409);
    }
    expect(await foto()).toBe(antes);
  });
});
