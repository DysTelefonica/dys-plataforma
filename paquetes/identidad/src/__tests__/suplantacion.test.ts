import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registrarAcceso } from "../acceso.js";
import type { IdentidadBase, IdentidadRegistrada } from "../puerto.js";
import { exigirEscrituraPermitida } from "../suplantacion.js";

const base = (modo?: "ver" | "actuar"): IdentidadBase =>
  ({
    usuarioId: "42",
    nombre: "Persona vista",
    ...(modo && {
      suplantacion: {
        actor: { id: "7", nombre: "Admin real" },
        sujeto: { id: "42", nombre: "Persona vista" },
        motivo: "soporte",
        finPrevisto: new Date("2026-12-24T11:00:00Z"),
        modo,
      },
    }),
  }) as IdentidadBase;

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Como una aplicación: el acceso resuelve la identidad y después el control de escrituras. */
async function montar(identidad: IdentidadBase | null) {
  const auditoria: unknown[] = [];
  const instancia = Fastify();
  app = instancia;
  registrarAcceso(instancia, async () => identidad as IdentidadRegistrada | null, []);
  instancia.addHook("onRequest", exigirEscrituraPermitida);
  instancia.addHook("preHandler", async (request) => {
    const s = request.identidad?.suplantacion;
    if (s) auditoria.push({ actor: s.actor, sujeto: s.sujeto, metodo: request.method });
  });
  const manejador = async () => ({ ok: true });
  for (const metodo of ["get", "options", "post", "put", "patch", "delete"] as const) {
    instancia[metodo]("/api/x", manejador);
  }
  await instancia.ready();
  return { app: instancia, auditoria };
}

const ESCRITURAS = ["POST", "PUT", "PATCH", "DELETE"] as const;

describe("exigirEscrituraPermitida", () => {
  it.each(ESCRITURAS)(
    "«ver» con %s: 403 «Solo lectura» y no se ejecuta ni se audita",
    async (method) => {
      const { app, auditoria } = await montar(base("ver"));
      const res = await app.inject({ method, url: "/api/x" });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "Solo lectura: estás viendo como otra persona" });
      expect(auditoria).toEqual([]);
    },
  );

  it("«ver» ni siquiera con X-Confirmar-Actuar permite escribir", async () => {
    const { app } = await montar(base("ver"));
    const res = await app.inject({
      method: "POST",
      url: "/api/x",
      headers: { "x-confirmar-actuar": "1" },
    });
    expect(res.statusCode).toBe(403);
  });

  it.each(["GET", "HEAD", "OPTIONS"] as const)(
    "«ver» con %s (método seguro) pasa",
    async (method) => {
      const { app } = await montar(base("ver"));
      const res = await app.inject({ method, url: "/api/x" });
      expect(res.statusCode).toBe(200);
    },
  );

  it.each(ESCRITURAS)("«actuar» con %s sin confirmación: 428", async (method) => {
    const { app, auditoria } = await montar(base("actuar"));
    const res = await app.inject({ method, url: "/api/x" });
    expect(res.statusCode).toBe(428);
    expect(res.json()).toEqual({
      error: "Confirma la acción: falta la cabecera X-Confirmar-Actuar.",
    });
    expect(auditoria).toEqual([]);
  });

  it.each(["0", "true", "", "1, 1", " 2"])(
    "«actuar» con X-Confirmar-Actuar %j: 428",
    async (valor) => {
      const { app } = await montar(base("actuar"));
      const res = await app.inject({
        method: "POST",
        url: "/api/x",
        headers: { "x-confirmar-actuar": valor },
      });
      expect(res.statusCode).toBe(428);
    },
  );

  it("«actuar» confirmado: pasa y la auditoría ve a los dos", async () => {
    const { app, auditoria } = await montar(base("actuar"));
    const res = await app.inject({
      method: "POST",
      url: "/api/x",
      headers: { "x-confirmar-actuar": "1" },
    });
    expect(res.statusCode).toBe(200);
    expect(auditoria).toEqual([
      {
        actor: { id: "7", nombre: "Admin real" },
        sujeto: { id: "42", nombre: "Persona vista" },
        metodo: "POST",
      },
    ]);
  });

  it("«actuar» con un método seguro pasa sin confirmación", async () => {
    const { app } = await montar(base("actuar"));
    expect((await app.inject({ method: "GET", url: "/api/x" })).statusCode).toBe(200);
  });

  it("sin suplantación no se pide nada (ni con la cabecera)", async () => {
    const { app } = await montar(base());
    expect((await app.inject({ method: "POST", url: "/api/x" })).statusCode).toBe(200);
    const conCabecera = await app.inject({
      method: "POST",
      url: "/api/x",
      headers: { "x-confirmar-actuar": "1" },
    });
    expect(conCabecera.statusCode).toBe(200);
  });
});
