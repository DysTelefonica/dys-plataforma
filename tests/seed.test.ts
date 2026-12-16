import { spawnSync } from "node:child_process";
import { verify } from "@node-rs/argon2";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registrarExpEntidades } from "../src/server/conentidades.js";
import {
  PASSWORD_DEV,
  sembrarUsuarios,
} from "../src/server/identidad/provisional/seed-usuarios.js";
import { generarDatos, sembrar } from "../src/server/seed-datos.js";
import { ESTADOS_TITULO } from "../src/shared/estados.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TABLAS_GENERADAS = Object.keys(generarDatos());
const TABLAS = [...TABLAS_GENERADAS, "tbexpedientesconentidades"];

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

  it("el estado de los expedientes usa solo los títulos del legacy (o NULL), en proporciones parecidas a las reales", () => {
    const { tbexpedientes } = generarDatos();
    const cuenta = new Map<string | null, number>();
    for (const e of tbexpedientes) {
      const k = e.estado ?? null;
      cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    }
    const permitidos = new Set<string | null>([...ESTADOS_TITULO, null]);
    expect([...cuenta.keys()].filter((k) => !permitidos.has(k))).toEqual([]);
    // Datos reales: Cerrado > Ejecución > Garantía > Oferta; hay NoAPlica y NULL; Preoferta es residual.
    const n = (k: string | null) => cuenta.get(k) ?? 0;
    expect(n("Cerrado")).toBeGreaterThanOrEqual(n("Ejecución"));
    expect(n("Ejecución")).toBeGreaterThan(n("Garantía"));
    expect(n("Garantía")).toBeGreaterThan(n("Oferta"));
    expect(n("NoAPlica")).toBeGreaterThan(0);
    expect(n(null)).toBeGreaterThan(0);
    expect(n("Desconocido")).toBeGreaterThan(0);
    expect(n("PreOferta")).toBeLessThan(5);
    expect(cuenta.has("EnEjecucion") || cuenta.has("EnGarantia") || cuenta.has("Preoferta")).toBe(
      false,
    );
  });

  it("tbestados conserva los textos del catálogo del legacy, distintos de los títulos del estado", () => {
    expect(generarDatos().tbestados.map((e) => [e.idestado, e.estado])).toEqual([
      [1, "Prefoerta"],
      [2, "Oferta"],
      [3, "Desestimada"],
      [4, "Perdida"],
      [5, "En Ejecución"],
      [6, "En Garantía"],
      [7, "Cerrado"],
      [8, "N/A"],
      [9, "Adjudicada"],
    ]);
  });

  it("no usa nombres de personas reales: los correos son del dominio de ejemplo", () => {
    const correos = generarDatos().tbracs.map((r) => r.correo);
    expect(correos.length).toBeGreaterThan(0);
    for (const c of correos) expect(c).toMatch(/@ejemplo\.invalid$/);
  });
});

describe("caché TbExpedientesConEntidades sembrada", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
    // Los usuarios primero: los nombres de los responsables salen de expedientes.usuarios.
    await sembrarUsuarios(bd.db);
    await sembrar(bd.db);
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  const leer = async (q: typeof bd.db) =>
    (
      await sql<Record<string, unknown>>`
        SELECT * FROM expedientes_legacy.tbexpedientesconentidades ORDER BY idexpediente`.execute(q)
    ).rows;

  it("es exactamente lo que recalcula RegistrarExpEntidades (ámbito Todo), con el formato del legacy", async () => {
    const sembrada = await leer(bd.db);
    expect(sembrada).toHaveLength(150);
    class Revertir extends Error {}
    let recalculada: Record<string, unknown>[] = [];
    await bd.db
      .transaction()
      .execute(async (trx) => {
        const ids = sembrada.map((f) => f.idexpediente as number);
        await registrarExpEntidades(trx, ids, "Todo");
        recalculada = await leer(trx);
        throw new Revertir();
      })
      .catch((e) => {
        if (!(e instanceof Revertir)) throw e;
      });
    expect(sembrada).toEqual(recalculada);

    // Formato del legacy: «|» (y «;» en los correos de RAC), TipoParaLista NULL en lotes y basados,
    // y nada en las columnas que el legacy no escribe.
    const con = (col: string) => sembrada.map((f) => f[col]).filter((v): v is string => !!v);
    expect(con("cadenasubcontratistas").some((v) => v.includes("|"))).toBe(true);
    expect(con("cadenaracs").some((v) => v.includes("|"))).toBe(true);
    expect(con("cadenacorreoracs").some((v) => v.includes(";"))).toBe(true);
    for (const col of ["cadenacontratistas", "cadenasubcontratistas", "cadenaracs", "cadenahitos"])
      for (const v of con(col)) expect(v, col).not.toContain(", ");
    for (const v of con("cadenahitos")) expect(v).toMatch(/;\d{2}\/\d{2}\/\d{4}/);
    // TbExpedientes.CadenaPECAL como `ActualizarCadenaPECAL`: ordenada por PECAL y unida con «|».
    const { rows: pecales } = await sql<{ c: string }>`SELECT cadenapecal AS c
      FROM expedientes_legacy.tbexpedientes WHERE cadenapecal <> ''`.execute(bd.db);
    expect(pecales.some((r) => r.c.includes("|"))).toBe(true);
    for (const { c } of pecales) {
      expect(c).not.toContain(", ");
      const partes = c.split("|");
      expect(partes).toEqual(
        [...partes].sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" })),
      );
    }
    expect(sembrada.some((f) => f.tipoparalista === null)).toBe(true);
    expect(sembrada.some((f) => f.tipoparalista === "")).toBe(false);
    for (const f of sembrada) {
      expect(f.estado, String(f.idexpediente)).toBeNull();
      expect(f.cadenasuministradores).toBeNull();
      expect(f.cadenajuridicas).toBeNull();
    }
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

  it("respeta los índices únicos del ensayo: ninguna fila generada se descarta por duplicada", async () => {
    // La semilla usa ON CONFLICT DO NOTHING: un duplicado de nombre, CIF o par se perdería sin avisar.
    const generadas = generarDatos();
    const sembradas = await contarTodas(bd);
    for (const tabla of TABLAS_GENERADAS) {
      expect(sembradas[tabla], tabla).toBe(generadas[tabla as keyof typeof generadas].length);
    }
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

describe("seed.ts: correos configurables (SEED_TRAMITADORA_EMAIL, SEED_ADMIN_EMAIL)", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  const ejecutarEn = (destino: BdTemporal, extra: Record<string, string>) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: destino.url,
      ALLOW_DEV_SEED: "1",
    };
    delete env.SEED_TRAMITADORA_EMAIL;
    delete env.SEED_ADMIN_EMAIL;
    Object.assign(env, extra);
    return spawnSync(process.execPath, ["--import", "tsx", "src/server/seed.ts"], {
      cwd: process.cwd(),
      env,
      encoding: "utf8",
    });
  };

  const filas = async (destino: BdTemporal) =>
    (
      await sql<{ id: number; email: string; nombre: string; es_admin: boolean }>`
        SELECT id, email, nombre, es_admin FROM expedientes.usuarios ORDER BY id`.execute(
        destino.db,
      )
    ).rows;
  const de = (lista: Awaited<ReturnType<typeof filas>>, nombre: string) =>
    lista.find((f) => f.nombre.startsWith(nombre));

  it("sin las variables, Carla y Marta mantienen sus correos de ejemplo", async () => {
    const r = ejecutarEn(bd, {});
    expect(r.status, r.stderr).toBe(0);
    const lista = await filas(bd);
    expect(de(lista, "Persona Prueba06")?.email).toBe("persona.prueba06@ejemplo.invalid");
    expect(de(lista, "Persona Prueba01")?.email).toBe("persona.prueba01@ejemplo.invalid");
  }, 30_000);

  it("sustituyen los correos de la tramitadora y de la administradora, en minúsculas, conservando la cuenta", async () => {
    const antes = await filas(bd);
    const r = ejecutarEn(bd, {
      SEED_TRAMITADORA_EMAIL: "Tramitadora.Uno@Empresa.test",
      SEED_ADMIN_EMAIL: "admin.uno@empresa.test",
    });
    expect(r.status, r.stderr).toBe(0);
    const lista = await filas(bd);
    expect(lista).toHaveLength(18);
    const carla = de(lista, "Persona Prueba06");
    const marta = de(lista, "Persona Prueba01");
    expect(carla).toMatchObject({ email: "tramitadora.uno@empresa.test", es_admin: false });
    expect(marta).toMatchObject({ email: "admin.uno@empresa.test", es_admin: true });
    // La misma fila (mismo id): sus sesiones, auditoría y tareas siguen siendo suyas.
    expect(carla?.id).toBe(de(antes, "Persona Prueba06")?.id);
    expect(marta?.id).toBe(de(antes, "Persona Prueba01")?.id);
    expect(lista.map((f) => f.email)).not.toContain("persona.prueba06@ejemplo.invalid");
    expect(lista.map((f) => f.email)).not.toContain("persona.prueba01@ejemplo.invalid");
  }, 30_000);

  it("cambiarlos otra vez no deja cuentas con el correo anterior", async () => {
    const r = ejecutarEn(bd, {
      SEED_TRAMITADORA_EMAIL: "tramitadora.dos@empresa.test",
      SEED_ADMIN_EMAIL: "admin.dos@empresa.test",
    });
    expect(r.status, r.stderr).toBe(0);
    const correos = (await filas(bd)).map((f) => f.email);
    expect(correos).toHaveLength(18);
    expect(correos).toContain("tramitadora.dos@empresa.test");
    expect(correos).toContain("admin.dos@empresa.test");
    expect(correos).not.toContain("tramitadora.uno@empresa.test");
    expect(correos).not.toContain("admin.uno@empresa.test");
  }, 30_000);

  it("quitar las variables devuelve los correos de ejemplo", async () => {
    const r = ejecutarEn(bd, {});
    expect(r.status, r.stderr).toBe(0);
    const lista = await filas(bd);
    expect(lista).toHaveLength(18);
    expect(de(lista, "Persona Prueba06")?.email).toBe("persona.prueba06@ejemplo.invalid");
    expect(de(lista, "Persona Prueba01")?.email).toBe("persona.prueba01@ejemplo.invalid");
  }, 30_000);

  it.each([
    [
      "un correo no válido",
      { SEED_TRAMITADORA_EMAIL: "no-es-un-correo" },
      "SEED_TRAMITADORA_EMAIL",
    ],
    ["un correo de administración no válido", { SEED_ADMIN_EMAIL: "admin@" }, "SEED_ADMIN_EMAIL"],
    [
      "el mismo correo en las dos",
      { SEED_TRAMITADORA_EMAIL: "misma@empresa.test", SEED_ADMIN_EMAIL: "Misma@empresa.test" },
      "distintos",
    ],
    [
      "el correo de otro usuario sembrado",
      { SEED_ADMIN_EMAIL: "persona.prueba03@ejemplo.invalid" },
      "SEED_ADMIN_EMAIL",
    ],
  ])(
    "se niega con %s y no toca la BD",
    async (_caso, vars, mensaje) => {
      const limpia = await crearBd();
      try {
        const r = ejecutarEn(limpia, vars);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain(mensaje);
        expect(r.stdout).toBe("");
        expect(await contar(limpia, "tbexpedientes")).toBe(0);
        expect(await filas(limpia)).toEqual([]);
      } finally {
        await limpia.cerrar();
      }
    },
    30_000,
  );
});
