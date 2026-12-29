import Fastify from "fastify";
import type { Kysely } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthDeps } from "../src/server/auth.js";
import type { Database } from "../src/server/db.js";
import { personaLegacyDe } from "../src/server/permisos-legacy.js";
import { sesionDe } from "../src/server/sesiones.js";
import { registrarControlSuplantacion } from "../src/server/suplantacion.js";

vi.mock("../src/server/permisos-legacy.js", () => ({ personaLegacyDe: vi.fn() }));
vi.mock("../src/server/sesiones.js", () => ({ sesionDe: vi.fn() }));

const now = new Date("2026-12-01T10:00:00Z");
const session = {
  id: "sesion-prueba",
  usuarioId: 1,
  correo: "prueba01@ejemplo.invalid",
  suplantacionId: null,
};
const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps.length = 0;
  vi.resetAllMocks();
});

function setup(impersonating = false) {
  const execute = vi.fn().mockResolvedValue([]);
  const where = vi.fn().mockReturnThis();
  const executeTakeFirst = vi.fn().mockResolvedValue({
    id: 8,
    actor_id: 1,
    sujeto_id: 2,
    sujeto_email: "prueba02@ejemplo.invalid",
    fin_real: null,
    fin_previsto: new Date(now.getTime() + 60_000),
    numUpdatedRows: 1n,
  });
  const builder = {
    innerJoin: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    where,
    set: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    execute,
    executeTakeFirst,
  };
  const deleteFrom = vi.fn().mockReturnValue(builder);
  const updateTable = vi.fn().mockReturnValue(builder);
  const db = {
    deleteFrom,
    updateTable,
    selectFrom: vi.fn().mockReturnValue(builder),
    insertInto: vi.fn().mockReturnValue(builder),
    transaction: () => ({ execute: async (run: (trx: unknown) => Promise<unknown>) => run(db) }),
  };
  vi.mocked(sesionDe).mockResolvedValue({ ...session, suplantacionId: impersonating ? 8 : null });
  const app = Fastify();
  apps.push(app);
  registrarControlSuplantacion(app, {
    db: db as unknown as Kysely<Database>,
    ahora: () => now,
    plazos: { inactividadMs: 3600_000, maximoMs: 8 * 3600_000 },
  } as AuthDeps);
  app.get("/api/prueba", (request, reply) =>
    request.identidad
      ? reply.send({ actor: request.identidad.actorId, efectivo: request.identidad.efectivoId })
      : reply.code(401).send({ error: "Sesión no iniciada." }),
  );
  app.get("/api/interno/pase", (request) => ({ actor: request.identidad?.actorId }));
  return { app, deleteFrom, updateTable, where, builder };
}

describe("Estado de la persona en la sesión", () => {
  it.each([null, { activa: false, esAdministrador: true }])(
    "retira las sesiones de la persona sin actividad (%j)",
    async (actor) => {
      const { app, deleteFrom, where } = setup();
      vi.mocked(personaLegacyDe).mockResolvedValue(actor);
      expect((await app.inject("/api/prueba")).statusCode).toBe(401);
      expect(vi.mocked(sesionDe).mock.calls.every((args) => args[4] === false)).toBe(true);
      expect(deleteFrom).toHaveBeenCalledWith("sesiones");
      expect(where).toHaveBeenCalledWith("usuario_id", "=", session.usuarioId);
    },
  );

  it("renueva la sesión activa después de comprobar a la persona", async () => {
    const { app, deleteFrom } = setup();
    vi.mocked(personaLegacyDe).mockResolvedValue({ activa: true, esAdministrador: true });
    const result = await app.inject("/api/prueba");
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ actor: 1, efectivo: 1 });
    expect(vi.mocked(sesionDe).mock.calls.at(-1)?.[4]).toBe(true);
    expect(deleteFrom).not.toHaveBeenCalled();
  });

  it("la lectura de resumen conserva la sesión sin renovarla", async () => {
    const { app } = setup();
    vi.mocked(personaLegacyDe).mockResolvedValue({ activa: true, esAdministrador: true });
    const result = await app.inject({
      url: "/api/interno/pase",
      headers: { "x-puerta-sin-anotar": "entrada" },
    });
    expect(result.statusCode).toBe(200);
    expect(vi.mocked(sesionDe).mock.calls.every((args) => args[4] === false)).toBe(true);
  });

  it("revoca la suplantación y retira las sesiones cuando el actor deja de estar activo", async () => {
    const { app, updateTable, deleteFrom, builder } = setup(true);
    vi.mocked(personaLegacyDe).mockResolvedValue({ activa: false, esAdministrador: true });
    expect((await app.inject("/api/prueba")).statusCode).toBe(401);
    expect(updateTable).toHaveBeenCalledWith("suplantaciones");
    expect(builder.set).toHaveBeenCalledWith({ fin_real: now, finalizada_por: "revocada" });
    expect(deleteFrom).toHaveBeenCalledWith("sesiones");
    expect(vi.mocked(sesionDe).mock.calls.every((args) => args[4] === false)).toBe(true);
  });

  it("un sujeto inactivo devuelve la identidad al actor activo sin retirar su sesión", async () => {
    const { app, deleteFrom } = setup(true);
    vi.mocked(personaLegacyDe)
      .mockResolvedValueOnce({ activa: true, esAdministrador: true })
      .mockResolvedValueOnce({ activa: false, esAdministrador: false });
    const result = await app.inject("/api/prueba");
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ actor: 1, efectivo: 1 });
    expect(deleteFrom).not.toHaveBeenCalled();
  });
});
