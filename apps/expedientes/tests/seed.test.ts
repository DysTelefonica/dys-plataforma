import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { verify } from "@node-rs/argon2";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { generarDatos, sembrar } from "../src/server/seed-datos.js";
import { ESTADOS_TITULO } from "../src/shared/estados.js";
import { PASSWORD_ADMIN_PRUEBAS, PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TABLAS_GENERADAS = Object.keys(generarDatos());
const TABLAS = [...TABLAS_GENERADAS];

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

/** Filas completas de usuarios y sesiones (incluidas contraseñas y roles): tras un rechazo no cambian. */
async function personasYSesiones(bd: BdTemporal) {
  return {
    usuarios: await bd.db.selectFrom("expedientes.usuarios").selectAll().orderBy("id").execute(),
    sesiones: await bd.db.selectFrom("expedientes.sesiones").selectAll().orderBy("id").execute(),
  };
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

describe("sembrar", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd.cerrar();
  });

  it("siembra unos 150 expedientes con todas sus relaciones, no puebla tbexpedientesconentidades y no duplica al repetirse", async () => {
    await sembrar(bd.db);
    const primera = await contarTodas(bd);
    expect(primera.tbexpedientes).toBe(150);
    expect(await contar(bd, "tbexpedientesconentidades")).toBe(0);
    for (const [tabla, n] of Object.entries(primera)) {
      expect(n, tabla).toBeGreaterThan(0);
    }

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

  const ejecutar = (extra: Record<string, string>, destino: BdTemporal = bd) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: destino.url,
      SEED_PASSWORD: PASSWORD_PRUEBAS,
      SEED_ADMIN_PASSWORD: PASSWORD_ADMIN_PRUEBAS,
      ...extra,
    };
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

  it.each([
    ["una persona de la Lanzadera", "lanzadera_legacy.tbusuariosaplicaciones"],
    ["una tabla que Expedientes no conoce", "otra_legacy.tbcualquiera"],
  ])(
    "sin usuarios, pero con datos copiados de Access (%s), se niega y no cambia nada",
    async (_que, tabla) => {
      if (tabla.startsWith("otra")) {
        await sql`CREATE SCHEMA otra_legacy`.execute(bd.db);
        await sql`CREATE TABLE otra_legacy.tbcualquiera (id integer)`.execute(bd.db);
        await sql`INSERT INTO otra_legacy.tbcualquiera VALUES (1)`.execute(bd.db);
      } else {
        await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable, esadministrador,
         permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES ('persona@ejemplo.invalid', 'Persona de Access', -1, 0, 0, 'No', 0, 0, 0, 0)`.execute(
          bd.db,
        );
      }
      try {
        const antes = await contarTodas(bd);
        const r = ejecutar({ ALLOW_DEV_SEED: "1" });
        expect(r.status).toBe(1);
        expect(r.stdout).toBe("");
        expect(r.stderr).toContain("tiene datos copiados de Access");
        expect(r.stderr).not.toContain("Persona de Access");
        expect(await usuarios(bd)).toEqual({ total: 0, admins: 0 });
        expect(await contarTodas(bd)).toEqual(antes);
      } finally {
        await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones`.execute(bd.db);
        await sql`DROP SCHEMA IF EXISTS otra_legacy CASCADE`.execute(bd.db);
      }
    },
    30_000,
  );

  it("con ALLOW_DEV_SEED=1 siembra, y repetirlo se niega sin cambiar nada", async () => {
    const primera = ejecutar({ ALLOW_DEV_SEED: "1" });
    expect(primera.status, primera.stderr).toBe(0);
    expect(primera.stdout).toContain("seed:");
    const antes = await contarTodas(bd);
    expect(antes.tbexpedientes).toBe(150);
    // Las 16 personas responsables de los expedientes y 2 administradores.
    expect(await usuarios(bd)).toEqual({ total: 18, admins: 2 });
    const sinUsuario = await sql<{ idusuario: number }>`
      SELECT DISTINCT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r
      WHERE r.idusuario NOT IN (SELECT id_lanzadera FROM expedientes.usuarios)`.execute(bd.db);
    expect(sinUsuario.rows).toEqual([]);

    // Una persona de muestra cambia su contraseña, su nombre y su rol, y tiene una sesión abierta.
    await sql`UPDATE expedientes.usuarios
      SET password_hash = 'hash-cambiado-por-la-persona', nombre = 'Nombre cambiado',
          perfil = 'Responsable', es_admin = true
      WHERE email = 'tramitadora01@ejemplo.invalid'`.execute(bd.db);
    await sql`INSERT INTO expedientes.sesiones (id, usuario_id, expira_en)
      SELECT 'sesion-de-prueba', id, now() + interval '1 day' FROM expedientes.usuarios
      WHERE email = 'tramitadora01@ejemplo.invalid'`.execute(bd.db);
    const filasAntes = await personasYSesiones(bd);

    const segunda = ejecutar({ ALLOW_DEV_SEED: "1" });
    expect(segunda.status).toBe(1);
    expect(segunda.stdout).toBe("");
    expect(segunda.stderr).toContain("seed: rechazado");
    expect(segunda.stderr).toContain("ya tiene usuarios");
    expect(segunda.stderr).not.toContain(PASSWORD_PRUEBAS);
    expect(await personasYSesiones(bd)).toEqual(filasAntes);
    expect(await contarTodas(bd)).toEqual(antes);
  }, 30_000);

  const hashes = async (destino: BdTemporal, admin: boolean) =>
    (
      await sql<{ password_hash: string }>`
      SELECT password_hash FROM expedientes.usuarios WHERE es_admin = ${admin}`.execute(destino.db)
    ).rows.map((f) => f.password_hash);

  it("las tramitadoras usan solo SEED_PASSWORD y los administradores solo SEED_ADMIN_PASSWORD", async () => {
    const tramitadora = randomBytes(18).toString("base64url");
    const admin = randomBytes(18).toString("base64url");
    let tramitadoras: string[];
    let admins: string[];
    // La siembra solo vale para una base sin usuarios: esta prueba usa la suya.
    const limpia = await crearBd();
    let r: ReturnType<typeof ejecutar>;
    try {
      r = ejecutar(
        { ALLOW_DEV_SEED: "1", SEED_PASSWORD: tramitadora, SEED_ADMIN_PASSWORD: admin },
        limpia,
      );
      tramitadoras = await hashes(limpia, false);
      admins = await hashes(limpia, true);
    } finally {
      await limpia.cerrar();
    }
    expect(r.status, r.stderr).toBe(0);
    for (const secreto of [tramitadora, admin]) {
      expect(r.stdout).not.toContain(secreto);
      expect(r.stderr).not.toContain(secreto);
    }
    expect(tramitadoras).toHaveLength(16);
    expect(admins).toHaveLength(2);
    for (const h of tramitadoras) {
      expect(await verify(h, tramitadora)).toBe(true);
      expect(await verify(h, admin)).toBe(false);
    }
    for (const h of admins) {
      expect(await verify(h, admin)).toBe(true);
      expect(await verify(h, tramitadora)).toBe(false);
    }
  }, 30_000);

  describe.each([
    ["NODE_ENV=production", { NODE_ENV: "production" }],
    ["el entorno por defecto (local)", {}],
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
      await rechazada({ SEED_ADMIN_PASSWORD: PASSWORD_ADMIN_PRUEBAS }, "SEED_PASSWORD");
    }, 30_000);

    it("se niega sin SEED_ADMIN_PASSWORD y no toca la BD", async () => {
      await rechazada({ SEED_PASSWORD: PASSWORD_PRUEBAS }, "SEED_ADMIN_PASSWORD");
    }, 30_000);

    it("se niega sin ninguna de las dos y no toca la BD", async () => {
      await rechazada({}, "SEED_PASSWORD");
    }, 30_000);

    it("se niega si las dos contraseñas son iguales y no toca la BD", async () => {
      await rechazada(
        { SEED_PASSWORD: PASSWORD_PRUEBAS, SEED_ADMIN_PASSWORD: PASSWORD_PRUEBAS },
        "distintas",
      );
    }, 30_000);

    it("con las dos distintas siembra", async () => {
      const limpia = await crearBd();
      try {
        const r = ejecutar(
          {
            ALLOW_DEV_SEED: "1",
            SEED_PASSWORD: PASSWORD_PRUEBAS,
            SEED_ADMIN_PASSWORD: PASSWORD_ADMIN_PRUEBAS,
            ...extra,
          },
          limpia,
        );
        expect(r.status, r.stderr).toBe(0);
      } finally {
        await limpia.cerrar();
      }
    }, 30_000);
  });

  it("rechaza un SEED_PASSWORD demasiado corto", () => {
    const r = ejecutar({ ALLOW_DEV_SEED: "1", SEED_PASSWORD: randomBytes(4).toString("hex") });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SEED_PASSWORD");
  });

  it("rechaza un SEED_ADMIN_PASSWORD demasiado corto", () => {
    const r = ejecutar({
      ALLOW_DEV_SEED: "1",
      SEED_ADMIN_PASSWORD: randomBytes(4).toString("hex"),
    });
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
      SEED_PASSWORD: PASSWORD_PRUEBAS,
      SEED_ADMIN_PASSWORD: PASSWORD_ADMIN_PRUEBAS,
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

  it("sin las variables, Tramitadora 01 y Administradora 01 mantienen sus correos de ejemplo", async () => {
    const r = ejecutarEn(bd, {});
    expect(r.status, r.stderr).toBe(0);
    const lista = await filas(bd);
    expect(de(lista, "Tramitadora 01")?.email).toBe("tramitadora01@ejemplo.invalid");
    expect(de(lista, "Administradora 01")?.email).toBe("administradora01@ejemplo.invalid");
  }, 30_000);

  it("sustituyen los correos en minúsculas desde el entorno y siembran las 18 cuentas", async () => {
    const limpia = await crearBd();
    try {
      const r = ejecutarEn(limpia, {
        SEED_TRAMITADORA_EMAIL: "Tramitadora.Uno@Empresa.test",
        SEED_ADMIN_EMAIL: "admin.uno@empresa.test",
      });
      expect(r.status, r.stderr).toBe(0);
      const lista = await filas(limpia);
      expect(lista).toHaveLength(18);
      expect(de(lista, "Tramitadora 01")).toMatchObject({
        email: "tramitadora.uno@empresa.test",
        es_admin: false,
      });
      expect(de(lista, "Administradora 01")).toMatchObject({
        email: "admin.uno@empresa.test",
        es_admin: true,
      });
      expect(lista.map((f) => f.email)).not.toContain("tramitadora01@ejemplo.invalid");
    } finally {
      await limpia.cerrar();
    }
  }, 30_000);

  // La orden ya no se repite sobre una base con usuarios; el cambio de correo sigue siendo un
  // comportamiento de `sembrarUsuarios`, que se prueba directamente.
  const sembrarCorreos = (correos: { tramitadora?: string; admin?: string }) =>
    sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_ADMIN_PRUEBAS, correos);

  it("sembrarUsuarios renombra la misma cuenta al cambiar los correos, conservando su id", async () => {
    const antes = await filas(bd);
    await sembrarCorreos({
      tramitadora: "tramitadora.uno@empresa.test",
      admin: "admin.uno@empresa.test",
    });
    const lista = await filas(bd);
    expect(lista).toHaveLength(18);
    expect(de(lista, "Tramitadora 01")).toMatchObject({ email: "tramitadora.uno@empresa.test" });
    expect(de(lista, "Administradora 01")).toMatchObject({ email: "admin.uno@empresa.test" });
    expect(de(lista, "Tramitadora 01")?.id).toBe(de(antes, "Tramitadora 01")?.id);
    expect(de(lista, "Administradora 01")?.id).toBe(de(antes, "Administradora 01")?.id);
    expect(lista.map((f) => f.email)).not.toContain("tramitadora01@ejemplo.invalid");
  }, 30_000);

  it("cambiarlos otra vez no deja cuentas con el correo anterior", async () => {
    await sembrarCorreos({
      tramitadora: "tramitadora.dos@empresa.test",
      admin: "admin.dos@empresa.test",
    });
    const correos = (await filas(bd)).map((f) => f.email);
    expect(correos).toHaveLength(18);
    expect(correos).toContain("tramitadora.dos@empresa.test");
    expect(correos).toContain("admin.dos@empresa.test");
    expect(correos).not.toContain("tramitadora.uno@empresa.test");
    expect(correos).not.toContain("admin.uno@empresa.test");
  }, 30_000);

  it("quitar los correos devuelve los de ejemplo", async () => {
    await sembrarCorreos({});
    const lista = await filas(bd);
    expect(lista).toHaveLength(18);
    expect(de(lista, "Tramitadora 01")?.email).toBe("tramitadora01@ejemplo.invalid");
    expect(de(lista, "Administradora 01")?.email).toBe("administradora01@ejemplo.invalid");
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
      { SEED_ADMIN_EMAIL: "responsable01@ejemplo.invalid" },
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
