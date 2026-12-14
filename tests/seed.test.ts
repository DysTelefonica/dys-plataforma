import { spawnSync } from "node:child_process";
import { verify } from "@node-rs/argon2";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PASSWORD_DEV } from "../src/server/identidad/provisional/seed-usuarios.js";
import { generarDatos, sembrar } from "../src/server/seed-datos.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TABLAS = Object.keys(generarDatos());

async function contar(bd: BdTemporal, tabla: string): Promise<number> {
  const r = await sql<{ n: string }>`
    SELECT count(*) AS n FROM ${sql.table(`expedientes_legacy.${tabla}`)}`.execute(bd.db);
  return Number(r.rows[0]?.n);
}

async function contarTodas(bd: BdTemporal): Promise<Record<string, number>> {
  const res: Record<string, number> = {};
  for (const t of TABLAS) res[t] = await contar(bd, t);
  return res;
}

async function usuarios(bd: BdTemporal): Promise<{ total: number; admins: number }> {
  const r = await sql<{ total: string; admins: string }>`
    SELECT count(*) AS total, count(*) FILTER (WHERE es_admin) AS admins
    FROM expedientes.usuarios`.execute(bd.db);
  return { total: Number(r.rows[0]?.total), admins: Number(r.rows[0]?.admins) };
}

describe("generarDatos", () => {
  it("es determinista", () => {
    expect(generarDatos()).toEqual(generarDatos());
  });

  it("no usa nombres de personas reales: los correos son del dominio de ejemplo", () => {
    const correos = generarDatos().tbracs.map((r) => r.correo);
    expect(correos.length).toBeGreaterThan(0);
    for (const c of correos) expect(c).toMatch(/@ejemplo\.invalid$/);
  });
});

describe("sembrar", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  it("siembra unos 150 expedientes con todas sus relaciones y no duplica al repetirse", async () => {
    await sembrar(bd.db);
    const primera = await contarTodas(bd);
    expect(primera.tbexpedientes).toBe(150);
    expect(primera.tbexpedientesconentidades).toBe(150);
    for (const [tabla, n] of Object.entries(primera)) {
      expect(n, tabla).toBeGreaterThan(0);
    }

    await sembrar(bd.db);
    expect(await contarTodas(bd)).toEqual(primera);
  });

  it("reparte las fechas entre 2024 y 2027 y los importes en euros", async () => {
    const r = await sql<{ minimo: string; maximo: string; sin_importe: string }>`
      SELECT min(f)::text AS minimo, max(f)::text AS maximo,
             (SELECT count(*) FROM expedientes_legacy.tbexpedientes
              WHERE importelicitacion IS NULL OR importelicitacion <= 0)::text AS sin_importe
      FROM expedientes_legacy.tbexpedientes e,
        LATERAL unnest(ARRAY[e.fechacreacion, e.fechainiciocontrato, e.fechafincontrato,
                             e.fechaoferta, e.fechaadjudicacion]) f`.execute(bd.db);
    const fila = r.rows[0];
    expect(fila?.minimo.slice(0, 4)).toBe("2024");
    expect(fila?.maximo.slice(0, 4)).toBe("2027");
    expect(fila?.sin_importe).toBe("0");
    expect(await contar(bd, "tbexpedienteshitos")).toBeGreaterThanOrEqual(30);
    expect(await contar(bd, "tbexpedientesmodificados")).toBeGreaterThanOrEqual(10);
  });

  it("cada lista de «Mis tareas» tiene miembros respecto al 2026-12-14", async () => {
    const [desconocido, recepcion, hito, sinContrato, tsol, oferta] = await listas(bd);
    expect({ desconocido, recepcion, hito, sinContrato, tsol, oferta }).toEqual({
      desconocido: 6,
      recepcion: 7,
      hito: 6,
      sinContrato: 7,
      tsol: 5,
      oferta: 8,
    });
  });

  it("deja las identidades listas para el siguiente alta legacy", async () => {
    const nuevo = await bd.db
      .insertInto("expedientes_legacy.tbexpedientes")
      .values({ titulo: "Alta posterior a la semilla" })
      .returning("idexpediente")
      .executeTakeFirstOrThrow();
    expect(nuevo.idexpediente).toBe(151);
  });
});

describe("seed.ts (db:seed)", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  const ejecutar = (extra: Record<string, string>) => {
    const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: bd.url, ...extra };
    if (!("ALLOW_DEV_SEED" in extra)) delete env.ALLOW_DEV_SEED;
    return spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
    });
  };

  it("se niega a ejecutar sin ALLOW_DEV_SEED=1 y no toca la BD", async () => {
    const r = ejecutar({});
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ALLOW_DEV_SEED=1");
    expect(r.stdout).toBe("");
    expect(await contar(bd, "tbexpedientes")).toBe(0);
    expect(await usuarios(bd)).toEqual({ total: 0, admins: 0 });
  });

  it("con ALLOW_DEV_SEED=1 siembra, y repetirlo no duplica", async () => {
    const primera = ejecutar({ ALLOW_DEV_SEED: "1" });
    expect(primera.status, primera.stderr).toBe(0);
    expect(primera.stdout).toContain("seed:");
    const antes = await contarTodas(bd);
    expect(antes.tbexpedientes).toBe(150);
    // Las 16 personas responsables de los expedientes y 2 administradores.
    expect(await usuarios(bd)).toEqual({ total: 18, admins: 2 });
    const sinUsuario = await sql<{ nombre: string }>`
      SELECT DISTINCT cadenajps AS nombre FROM expedientes_legacy.tbexpedientesconentidades
      WHERE cadenajps <> ''
        AND cadenajps NOT IN (SELECT nombre FROM expedientes.usuarios)`.execute(bd.db);
    expect(sinUsuario.rows).toEqual([]);

    const segunda = ejecutar({ ALLOW_DEV_SEED: "1" });
    expect(segunda.status, segunda.stderr).toBe(0);
    expect(await contarTodas(bd)).toEqual(antes);
    expect(await usuarios(bd)).toEqual({ total: 18, admins: 2 });
  }, 30_000);

  const hashes = async (admin: boolean) =>
    (
      await sql<{ password_hash: string }>`
      SELECT password_hash FROM expedientes.usuarios WHERE es_admin = ${admin}`.execute(bd.db)
    ).rows.map((f) => f.password_hash);

  it("las tramitadoras usan solo SEED_PASSWORD y los administradores solo SEED_ADMIN_PASSWORD", async () => {
    const tramitadora = "NO-USAR-d55b0-xxxxxxxxxxxxxxxxxxxxxxxxxx";
    const admin = "NO-USAR-a51a9-xxxxxxxxxxxxxxxxxxxxxxxxxx";
    const r = ejecutar({
      ALLOW_DEV_SEED: "1",
      SEED_PASSWORD: tramitadora,
      SEED_ADMIN_PASSWORD: admin,
    });
    expect(r.status, r.stderr).toBe(0);
    for (const secreto of [tramitadora, admin]) {
      expect(r.stdout).not.toContain(secreto);
      expect(r.stderr).not.toContain(secreto);
    }
    const tramitadoras = await hashes(false);
    const admins = await hashes(true);
    expect(tramitadoras).toHaveLength(16);
    expect(admins).toHaveLength(2);
    for (const h of tramitadoras) {
      expect(await verify(h, tramitadora)).toBe(true);
      expect(await verify(h, admin)).toBe(false);
      expect(await verify(h, PASSWORD_DEV)).toBe(false);
    }
    for (const h of admins) {
      expect(await verify(h, admin)).toBe(true);
      expect(await verify(h, tramitadora)).toBe(false);
      expect(await verify(h, PASSWORD_DEV)).toBe(false);
    }
  }, 30_000);

  it("sin las variables se mantiene la contraseña de desarrollo documentada en todos", async () => {
    const r = ejecutar({ ALLOW_DEV_SEED: "1" });
    expect(r.status, r.stderr).toBe(0);
    for (const h of [...(await hashes(false)), ...(await hashes(true))]) {
      expect(await verify(h, PASSWORD_DEV)).toBe(true);
    }
  }, 30_000);

  describe.each([
    ["NODE_ENV=production", { NODE_ENV: "production" }],
    ["SEED_REQUIRE_PASSWORD=1", { SEED_REQUIRE_PASSWORD: "1" }],
  ])("con %s", (_nombre, extra) => {
    const rechazada = async (vars: Record<string, string>, mensaje: string) => {
      const limpia = await crearBd();
      try {
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          DATABASE_URL: limpia.url,
          ALLOW_DEV_SEED: "1",
          ...extra,
        };
        delete env.SEED_PASSWORD;
        delete env.SEED_ADMIN_PASSWORD;
        Object.assign(env, vars);
        const r = spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
          cwd: process.cwd(),
          env,
          encoding: "utf8",
        });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain(mensaje);
        expect(r.stdout).toBe("");
        expect(await contar(limpia, "tbexpedientes")).toBe(0);
        expect(await usuarios(limpia)).toEqual({ total: 0, admins: 0 });
      } finally {
        await limpia.cerrar();
      }
    };

    it("se niega sin SEED_PASSWORD y no toca la BD", async () => {
      await rechazada({ SEED_ADMIN_PASSWORD: "NO-USAR-5aa48-xxxxxxxxxxxxxxxxxxxxxxxxxx" }, "SEED_PASSWORD");
    }, 30_000);

    it("se niega sin SEED_ADMIN_PASSWORD y no toca la BD", async () => {
      await rechazada({ SEED_PASSWORD: "NO-USAR-d9732-xxxxxxxxxxxxxxxxxxxxxxxxxx" }, "SEED_ADMIN_PASSWORD");
    }, 30_000);

    it("se niega si las dos contraseñas son iguales y no toca la BD", async () => {
      await rechazada(
        {
          SEED_PASSWORD: "NO-USAR-5e146-xxxxxxxxxxxxxxxxxxxxxxxxxx",
          SEED_ADMIN_PASSWORD: "NO-USAR-5e146-xxxxxxxxxxxxxxxxxxxxxxxxxx",
        },
        "distintas",
      );
    }, 30_000);

    it("con las dos distintas siembra", async () => {
      const r = ejecutar({
        ALLOW_DEV_SEED: "1",
        SEED_PASSWORD: "NO-USAR-d9732-xxxxxxxxxxxxxxxxxxxxxxxxxx",
        SEED_ADMIN_PASSWORD: "NO-USAR-5aa48-xxxxxxxxxxxxxxxxxxxxxxxxxx",
        ...extra,
      });
      expect(r.status, r.stderr).toBe(0);
    }, 30_000);
  });

  it("rechaza un SEED_PASSWORD demasiado corto", () => {
    const r = ejecutar({ ALLOW_DEV_SEED: "1", SEED_PASSWORD: "corta" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SEED_PASSWORD");
  });

  it("rechaza un SEED_ADMIN_PASSWORD demasiado corto", () => {
    const r = ejecutar({ ALLOW_DEV_SEED: "1", SEED_ADMIN_PASSWORD: "corta" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SEED_ADMIN_PASSWORD");
  });
});
