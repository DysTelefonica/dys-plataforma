import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AuthDeps, crearBloqueoPorDireccion, crearLimiteIp } from "../src/server/auth.js";
import { crearEnlace } from "../src/server/enlaces.js";
import { personaLegacyDe } from "../src/server/permisos-legacy.js";
import { registrarPersonas } from "../src/server/rutas-personas.js";
import { requerirAdmin } from "../src/server/suplantacion.js";

vi.mock("../src/server/suplantacion.js", () => ({ requerirAdmin: vi.fn() }));
vi.mock("../src/server/permisos-legacy.js", () => ({ personaLegacyDe: vi.fn() }));
vi.mock("../src/server/enlaces.js", async (original) => ({
  ...(await original<typeof import("../src/server/enlaces.js")>()),
  crearEnlace: vi.fn(),
}));

const apps: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps.length = 0;
  vi.resetAllMocks();
});

describe("Enlaces de personas", () => {
  it.each([
    [1, 403],
    [2, 201],
  ])("emite para la persona %i con resultado %i", async (id, status) => {
    const app = Fastify();
    apps.push(app);
    const query = {
      select: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      executeTakeFirst: vi.fn().mockResolvedValue({ id, email: `prueba0${id}@ejemplo.invalid` }),
    };
    const db = {
      selectFrom: () => query,
      transaction: () => ({ execute: async (run: (trx: unknown) => Promise<unknown>) => run(db) }),
    };
    vi.mocked(requerirAdmin).mockResolvedValue({
      actorId: 1,
      efectivoId: 1,
      suplantacion: null,
    } as Awaited<ReturnType<typeof requerirAdmin>>);
    vi.mocked(personaLegacyDe).mockResolvedValue({ activa: true, esAdministrador: id === 1 });
    vi.mocked(crearEnlace).mockResolvedValue({
      token: "token-prueba",
      expiraEn: new Date("2026-12-02T10:00:00Z"),
    });
    registrarPersonas(
      app,
      { db, ahora: () => new Date() } as unknown as AuthDeps,
      crearLimiteIp(),
      crearBloqueoPorDireccion(),
    );
    const result = await app.inject({ method: "POST", url: `/api/admin/personas/${id}/enlace` });
    expect(result.statusCode).toBe(status);
    if (id === 1) {
      expect(result.json().error).toContain("enlace-admin");
      expect(crearEnlace).not.toHaveBeenCalled();
    } else {
      expect(crearEnlace).toHaveBeenCalledWith(
        db,
        expect.objectContaining({ usuarioId: 2, actorId: 1 }),
      );
    }
  });
});
