import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  PNG,
  vaciar,
} from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;
let lineas: string[];

const ACTOR = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };
const ver = { pase: { suplantacion: { ...ACTOR, modo: "ver" as const } } };
const actuarSinConfirmar = { pase: { suplantacion: { ...ACTOR, modo: "actuar" as const } } };
const actuar = { ...actuarSinConfirmar, cabeceras: { "x-confirmar-actuar": "1" } };

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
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
  ({ banco: b, cerrar } = await crearBanco(bd, { logger }));
  a = atajos(b);
});
afterEach(async () => {
  await cerrar();
});

const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos", "pantallazos"].map(
        async (t) =>
          (await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

describe("suplantación", () => {
  it("la ficha es 403 en cualquier modo, también en «actuar» con y sin confirmar, y no cambia nada", async () => {
    const id = await a.en("prueba");
    const antes = await foto();
    for (const [modo, extra] of [
      ["ver", ver],
      ["actuar sin confirmar", actuarSinConfirmar],
      ["actuar confirmado", actuar],
    ] as const) {
      const res = await b.pedir(
        "alfa",
        "POST",
        `/api/tareas/${id}/ficha`,
        { ronda: 1, resultado: "aprobada", probado: "Probado." },
        extra,
      );
      expect(res.statusCode, modo).toBe(403);
      expect(res.json().error, modo).toContain("suplantación");
    }
    expect(await foto()).toBe(antes);
    // Sin suplantación, la misma persona sí la envía.
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
          ronda: 1,
          resultado: "aprobada",
          probado: "Probado.",
        })
      ).statusCode,
    ).toBe(200);
  });

  it("las demás escrituras siguen al hook: «ver» 403, «actuar» sin confirmar 428, confirmado pasa", async () => {
    const id = await a.alta();
    const casos: [
      string,
      "POST" | "PUT",
      string,
      object | Buffer,
      Parameters<Banco["pedir"]>[4],
    ][] = [];
    const comentario = { texto: "Un comentario." };
    const alta = { aplicacion: "alfa", titulo: "Otra", descripcion: "Otra tarea" };
    casos.push(["comentar", "POST", `/api/tareas/${id}/comentarios`, comentario, undefined]);
    casos.push(["crear", "POST", "/api/tareas", alta, undefined]);
    const antes = await foto();
    for (const [nombre, metodo, url, cuerpo] of casos) {
      const enVer = await b.pedir("alfa", metodo, url, cuerpo, ver);
      expect(enVer.statusCode, `${nombre} en ver`).toBe(403);
      const sinConfirmar = await b.pedir("alfa", metodo, url, cuerpo, actuarSinConfirmar);
      expect(sinConfirmar.statusCode, `${nombre} sin confirmar`).toBe(428);
    }
    const subida = (extra: Parameters<Banco["pedir"]>[4]) =>
      b.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
        ...extra,
        cabeceras: { ...extra?.cabeceras, "content-type": "image/png" },
      });
    expect((await subida(ver)).statusCode).toBe(403);
    expect((await subida(actuarSinConfirmar)).statusCode).toBe(428);
    expect(await foto()).toBe(antes);

    // Con «ver», leer sigue permitido; con «actuar» confirmado, escribir también.
    expect((await b.pedir("alfa", "GET", `/api/tareas/${id}`, undefined, ver)).statusCode).toBe(
      200,
    );
    expect(
      (await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, comentario, actuar))
        .statusCode,
    ).toBe(201);
    expect((await subida(actuar)).statusCode).toBe(201);
    expect((await b.pedir("alfa", "POST", "/api/tareas", alta, actuar)).statusCode).toBe(201);
  });

  it("al actuar constan las dos personas en el historial: la vista y quien actúa de verdad", async () => {
    const id = await a.alta();
    const res = await b.pedir(
      "alfa",
      "POST",
      `/api/tareas/${id}/comentarios`,
      { texto: "Desde la suplantación." },
      actuar,
    );
    expect(res.json().movimientos.at(-1)).toMatchObject({
      tipo: "comentario",
      autor: PERSONAS.alfa.nombre,
      actor: ACTOR.actor_nombre,
    });
    expect(res.json().movimientos[0]).toMatchObject({ autor: PERSONAS.alfa.nombre, actor: null });
  });
});

describe("auditoría", () => {
  const SECRETOS = [
    "TITULO-SECRETO-QWE",
    "DESCRIPCION-SECRETA-ASD",
    "MOTIVO-SECRETO-ZXC",
    "COMENTARIO-SECRETO-RTY",
    "PROBADO-SECRETO-FGH",
    "MAL-SECRETO-VBN",
  ];

  const auditoria = () =>
    lineas
      .map(
        (l) =>
          JSON.parse(l) as {
            event: { category: string; action: string };
            resource?: { id: string };
            details?: Record<string, unknown>;
            user?: Record<string, unknown>;
          },
      )
      .filter((e) => e.event.category === "audit");

  it("cada cambio deja un registro de auditoría y ningún texto escrito por la gente llega al log", async () => {
    const [titulo, descripcion, motivo, comentario, probado, mal] = SECRETOS;
    const crear = await b.pedir("alfa", "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo,
      descripcion,
      pantalla: "PANTALLA-SECRETA-UIO",
    });
    const id = crear.json().id as number;
    await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, { texto: comentario });
    await b.pedir("admin", "POST", `/api/tareas/${id}/planificar`, {
      fechaPrevista: "2027-01-10",
      motivo,
    });
    await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
      fechaRealizacion: "2027-02-01",
      motivo,
    });
    await a.issue(id, 1);
    await a.pr(id, 2);
    await a.pr(id, 3);
    await b.pedir(
      "admin",
      "POST",
      `/api/tareas/${id}/vinculos/${(await a.detalle(id)).rondas[0].prs[0].id}/quitar`,
      { motivo },
    );
    await a.aPrueba(id);
    await b.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
      cabeceras: { "content-type": "image/png" },
    });
    await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
      ronda: 1,
      resultado: "rechazada",
      probado,
      mal,
    });
    const descartada = (await a.alta()) as number;
    await b.pedir("admin", "POST", `/api/tareas/${descartada}/descartar`, { motivo });

    const registro = lineas.join("");
    for (const secreto of [...SECRETOS, "PANTALLA-SECRETA-UIO"])
      expect(registro).not.toContain(secreto);

    const acciones = auditoria().map((e) => e.event.action);
    expect(acciones).toEqual([
      "tarea.alta",
      "tarea.comentario",
      "tarea.planificar",
      "tarea.fechas",
      "tarea.vincular",
      "tarea.vincular",
      "tarea.vincular",
      "tarea.desvincular",
      "tarea.prueba",
      "tarea.pantallazo",
      "tarea.ficha",
      "tarea.alta",
      "tarea.descartar",
    ]);
    expect(auditoria()[0]).toMatchObject({
      resource: { id: String(id) },
      details: { sujeto_id: PERSONAS.alfa.sub, aplicacion: "alfa" },
    });
  });

  it("en una suplantación el registro lleva a las dos personas", async () => {
    const id = await a.alta();
    lineas.length = 0;
    await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, { texto: SECRETOS[3] }, actuar);
    const [evento] = auditoria();
    expect(evento?.details).toMatchObject({
      sujeto_id: PERSONAS.alfa.sub,
      actor_id: ACTOR.actor_id_lanzadera,
    });
    expect(lineas.join("")).not.toContain(ACTOR.actor_nombre);
    expect(lineas.join("")).not.toContain(SECRETOS[3]);
  });

  it("un rechazo no deja registro de auditoría de cambio", async () => {
    const id = await a.alta();
    lineas.length = 0;
    await b.pedir("alfa", "POST", `/api/tareas/${id}/planificar`, {
      fechaPrevista: "2027-01-10",
      motivo: "x",
    });
    await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "aprobada" });
    expect(auditoria()).toEqual([]);
  });
});
