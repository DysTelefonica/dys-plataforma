import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import type { DetalleTarea } from "../src/shared/tablero.js";
import { inventado } from "./catalogo-inventado.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  type TokenPrueba,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * Lo que un token deja escrito: el historial dice que lo hizo el asistente (solo con su nombre), lo anterior no
 * cambia, y el registro lleva el número del token, nunca su nombre ni sus ámbitos.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let carpeta: string;
const salida: string[] = [];

const NOMBRE = "PC de casa";
const AMBITOS = ["tablero.tareas:cambiar", "tablero.vinculos:cambiar", "tablero.informes:leer"];
const token = (nombre = NOMBRE, ambitos = AMBITOS): TokenPrueba => ({ id: 7, nombre, ambitos });

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "token-historial-"));
  await writeFile(join(carpeta, "alfa.json"), JSON.stringify(inventado("alfa")));
  bd = await crearBaseDeDatos();
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "DEBUG",
    stdout: { write: (l: string) => salida.push(l) },
    stderr: { write: (l: string) => salida.push(l) },
  });
  ({ banco: b, cerrar } = await crearBanco(bd, { logger, carpetaCatalogos: carpeta }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});
beforeEach(async () => {
  await vaciar(bd.db);
  salida.length = 0;
});

const detalle = (id: number) => atajos(b).detalle(id) as Promise<DetalleTarea>;
const comentar = (id: number, t: TokenPrueba = token(), quien: "admin" | "alfa" = "admin") =>
  b.pedirConToken(quien, t, "POST", `/api/tareas/${id}/comentarios`, { texto: "Un comentario." });

describe("el historial dice que lo hizo el asistente", () => {
  it("la fila nueva lleva el nombre del token; las de antes siguen exactamente igual y sin él", async () => {
    const id = await atajos(b).alta("alfa");
    const antes = (await detalle(id)).movimientos;
    expect(antes).toHaveLength(1);
    expect(antes[0]).not.toHaveProperty("asistente");

    const res = await comentar(id);
    expect(res.statusCode, res.body).toBe(201);
    const despues = (await detalle(id)).movimientos;
    expect(despues).toHaveLength(2);
    expect(despues[0]).toEqual(antes[0]);
    expect(despues[1]).toMatchObject({
      tipo: "comentario",
      autor: PERSONAS.admin.nombre,
      actor: null,
      asistente: NOMBRE,
    });
  });

  it("la API enseña solo el nombre: ni el número del token ni sus ámbitos salen en el detalle", async () => {
    const id = await atajos(b).alta("admin");
    await comentar(id);
    const texto = JSON.stringify(await detalle(id));
    expect(texto).toContain(`"asistente":"${NOMBRE}"`);
    for (const prohibido of ["token_id", "token_nombre", "ambitos", ...AMBITOS]) {
      expect(texto, prohibido).not.toContain(prohibido);
    }
  });

  it("la base guarda el número y el nombre del token, y solo en la fila que hizo el token", async () => {
    const id = await atajos(b).alta("alfa");
    await comentar(id);
    await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, { texto: "Otro." });
    const { rows } = await sql<{
      tipo: string;
      token_id: number | null;
      token_nombre: string | null;
    }>`
      SELECT tipo, token_id, token_nombre FROM desarrollo.movimientos WHERE tarea_id = ${id} ORDER BY id`.execute(
      bd.db,
    );
    expect(rows).toEqual([
      { tipo: "alta", token_id: null, token_nombre: null },
      { tipo: "comentario", token_id: 7, token_nombre: NOMBRE },
      { tipo: "comentario", token_id: null, token_nombre: null },
    ]);
  });

  it("toda escritura que anota algo deja al asistente: alta, planificar, vincular y comentar", async () => {
    const t = token();
    const alta = await b.pedirConToken("admin", t, "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "Una tarea",
      descripcion: "Una descripción.",
      solicitantes: ["Persona Prueba01"],
    });
    expect(alta.statusCode, alta.body).toBe(201);
    const id = alta.json().id as number;
    const plan = await b.pedirConToken("admin", t, "POST", `/api/tareas/${id}/planificar`, {
      fechaPrevista: "2027-01-10",
      motivo: "Un motivo.",
    });
    expect(plan.statusCode, plan.body).toBe(200);
    const issue = await b.pedirConToken("admin", t, "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "issue",
      numero: 100,
    });
    expect(issue.statusCode, issue.body).toBe(201);
    expect((await comentar(id, t)).statusCode).toBe(201);
    const movimientos = (await detalle(id)).movimientos;
    expect(movimientos.map((m) => [m.tipo, m.asistente])).toEqual([
      ["alta", NOMBRE],
      ["planificar", NOMBRE],
      ["vincular", NOMBRE],
      ["comentario", NOMBRE],
    ]);
  });

  it("un nombre de token con marcado sale tal cual, como texto, y sin cambiar el resto del historial", async () => {
    const hostil = `</b><img src=x onerror=alert(1)> "comillas" & 'más'`;
    const id = await atajos(b).alta("admin");
    await comentar(id, token(hostil));
    const m = (await detalle(id)).movimientos[1];
    expect(m?.asistente).toBe(hostil);
    expect(m?.autor).toBe(PERSONAS.admin.nombre);
  });

  it("lo que hace la persona en la web no lleva asistente aunque antes lo hiciera un token", async () => {
    const id = await atajos(b).alta("admin");
    await comentar(id);
    await b.pedir("admin", "POST", `/api/tareas/${id}/comentarios`, { texto: "En la web." });
    const m = (await detalle(id)).movimientos;
    expect(m.map((x) => x.asistente)).toEqual([undefined, NOMBRE, undefined]);
  });
});

describe("el registro lleva el número del token y nada más", () => {
  const SECRETO = "Nombre-del-token-que-no-debe-salir";

  it("la auditoría de lo que hace un token dice su número, y nunca su nombre ni sus ámbitos", async () => {
    const id = await atajos(b).alta("admin");
    salida.length = 0;
    expect((await comentar(id, token(SECRETO))).statusCode).toBe(201);
    // Un rechazo también pasa por el registro.
    await b.pedirConToken(
      "admin",
      token(SECRETO, ["tablero.vinculos:leer"]),
      "POST",
      `/api/tareas/${id}/comentarios`,
      {
        texto: "No debe pasar.",
      },
    );
    await b.pedirConToken("admin", token(SECRETO), "GET", "/api/yo-maquina");
    const todo = salida.join("\n");
    const auditoria = salida
      .map((l) => JSON.parse(l) as { event: { action: string }; details?: Record<string, unknown> })
      .find((e) => e.event.action === "tarea.comentario");
    expect(auditoria?.details).toMatchObject({ asistente_id: 7, sujeto_id: PERSONAS.admin.sub });
    expect(todo).not.toContain(SECRETO);
    for (const ambito of [...AMBITOS, "tablero.vinculos:leer"]) expect(todo).not.toContain(ambito);
  });

  it("en el catálogo, la auditoría de responder, terminar y exportar también dice el número del token, y nunca su nombre", async () => {
    const t = token(SECRETO, ["tablero.catalogo:cambiar"]);
    const pedir = (metodo: "GET" | "PUT", ruta: string, cuerpo?: object) =>
      b.pedirConToken("admin", t, metodo, `/api/catalogos/alfa/${ruta}`, cuerpo);
    const respuestas = [
      await pedir("PUT", "respuestas/INV-001", { decision: "queda", comentario: "" }),
      await pedir("PUT", "terminado", { terminado: true }),
      await pedir("GET", "resultados.xlsx"),
    ];
    expect(respuestas.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    const auditorias = salida
      .map((l) => JSON.parse(l) as { event: { action: string }; details?: Record<string, unknown> })
      .filter((e) => e.event.action.startsWith("catalogo."));
    expect(auditorias.map((e) => [e.event.action, e.details?.asistente_id])).toEqual([
      ["catalogo.responder", 7],
      ["catalogo.terminar", 7],
      ["catalogo.exportar", 7],
    ]);
    expect(salida.join("\n")).not.toContain(SECRETO);
  });

  it("la auditoría de lo que hace la persona en la web no lleva token", async () => {
    const id = await atajos(b).alta("admin");
    salida.length = 0;
    await b.pedir("admin", "POST", `/api/tareas/${id}/comentarios`, { texto: "En la web." });
    const auditoria = salida
      .map((l) => JSON.parse(l) as { event: { action: string }; details?: Record<string, unknown> })
      .find((e) => e.event.action === "tarea.comentario");
    expect(auditoria?.details).not.toHaveProperty("asistente_id");
  });
});
