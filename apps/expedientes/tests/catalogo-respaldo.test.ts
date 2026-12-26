import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ErrorRespaldo,
  exportarCatalogo,
  importarCatalogo,
  leerRespaldo,
} from "../src/server/catalogo-respaldo.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TRAMITADORA_A = "tramitadora01@ejemplo.invalid";
const TRAMITADORA_B = "consulta03@ejemplo.invalid";

/** Usuarios mínimos (sin hash de contraseña real: aquí no hay login) para no pagar argon2 en cada base. */
async function crearUsuarios(bd: BdTemporal, correos: string[]): Promise<void> {
  for (const email of correos) {
    await sql`
      INSERT INTO expedientes.usuarios (email, nombre, cargo, perfil, password_hash)
      VALUES (${email}, ${email}, 'x', 'Consulta', 'x')`.execute(bd.db);
  }
}

let origen: BdTemporal;
let destino: BdTemporal;

async function idDe(bd: BdTemporal, email: string): Promise<number> {
  const f = await bd.db
    .selectFrom("expedientes.usuarios")
    .select("id")
    .where("email", "=", email)
    .executeTakeFirstOrThrow();
  return f.id;
}

async function recuento(bd: BdTemporal): Promise<{ respuestas: number; cierres: number }> {
  const r = await sql<{ r: string; c: string }>`
    SELECT (SELECT count(*) FROM expedientes.catalogo_respuestas) AS r,
           (SELECT count(*) FROM expedientes.catalogo_cierres) AS c`.execute(bd.db);
  return { respuestas: Number(r.rows[0]?.r), cierres: Number(r.rows[0]?.c) };
}

/** Todo el contenido del catálogo, con el correo en lugar del id para comparar entre bases. */
async function contenido(bd: BdTemporal) {
  const { respuestas, cierres } = await exportarCatalogo(bd.db);
  return { respuestas, cierres };
}

beforeAll(async () => {
  origen = await crearBd();
  await crearUsuarios(origen, [TRAMITADORA_A, TRAMITADORA_B]);
  const a = await idDe(origen, TRAMITADORA_A);
  const b = await idDe(origen, TRAMITADORA_B);
  await origen.db
    .insertInto("expedientes.catalogo_respuestas")
    .values([
      {
        usuario_id: a,
        funcion_id: "f1",
        decision: "queda",
        comentario: 'con ñ y "comillas"',
        version: "v1",
        actualizada_en: new Date("2026-03-01T10:00:00.123Z"),
      },
      {
        usuario_id: a,
        funcion_id: "f2",
        decision: null,
        comentario: "solo comentario",
        version: "v1",
        actualizada_en: new Date("2026-03-02T10:00:00.000Z"),
      },
      {
        usuario_id: b,
        funcion_id: "f1",
        decision: "depreca",
        comentario: "",
        version: "v1",
        actualizada_en: new Date("2026-03-03T10:00:00.000Z"),
      },
    ])
    .execute();
  await origen.db
    .insertInto("expedientes.catalogo_cierres")
    .values({ usuario_id: a, version: "v1", terminado_en: new Date("2026-03-04T10:00:00.000Z") })
    .execute();
});

afterAll(async () => {
  await origen.cerrar();
});

async function bdNueva(): Promise<BdTemporal> {
  const bd = await crearBd();
  // Usuarios extra antes: los ids de las mismas personas difieren de los del origen.
  await crearUsuarios(bd, [
    "relleno1@ejemplo.invalid",
    "relleno2@ejemplo.invalid",
    TRAMITADORA_B,
    TRAMITADORA_A,
  ]);
  return bd;
}

describe("respaldo del catálogo", { timeout: 120_000 }, () => {
  it("exporta y restaura las mismas respuestas y cierres aunque cambien los ids", async () => {
    destino = await bdNueva();
    try {
      expect(await idDe(destino, TRAMITADORA_A)).not.toBe(await idDe(origen, TRAMITADORA_A));
      const respaldo = await exportarCatalogo(origen.db);
      expect(respaldo.formato).toBe(1);
      expect(respaldo.respuestas).toHaveLength(3);
      expect(respaldo.cierres).toHaveLength(1);

      const n = await importarCatalogo(destino.db, leerRespaldo(JSON.stringify(respaldo)));
      expect(n).toEqual({
        respuestas: 3,
        cierres: 1,
        conservadasRespuestas: 0,
        conservadasCierres: 0,
      });
      expect(await contenido(destino)).toEqual(await contenido(origen));
      const a = await idDe(destino, TRAMITADORA_A);
      const filas = await destino.db
        .selectFrom("expedientes.catalogo_respuestas")
        .selectAll()
        .where("usuario_id", "=", a)
        .execute();
      expect(filas.map((f) => f.funcion_id).sort()).toEqual(["f1", "f2"]);
    } finally {
      await destino.cerrar();
    }
  });

  it("es idempotente: importar dos veces no duplica", async () => {
    destino = await bdNueva();
    try {
      const respaldo = leerRespaldo(JSON.stringify(await exportarCatalogo(origen.db)));
      await importarCatalogo(destino.db, respaldo);
      const segunda = await importarCatalogo(destino.db, respaldo);
      expect(segunda).toEqual({
        respuestas: 0,
        cierres: 0,
        conservadasRespuestas: 3,
        conservadasCierres: 1,
      });
      expect(await recuento(destino)).toEqual({ respuestas: 3, cierres: 1 });
      expect(await contenido(destino)).toEqual(await contenido(origen));
    } finally {
      await destino.cerrar();
    }
  });

  it("nunca pisa datos más recientes que el respaldo y sí sustituye los más antiguos", async () => {
    destino = await bdNueva();
    try {
      const respaldo = leerRespaldo(JSON.stringify(await exportarCatalogo(origen.db)));
      const a = await idDe(destino, TRAMITADORA_A);
      const b = await idDe(destino, TRAMITADORA_B);
      const insertar = (usuario_id: number, funcion_id: string, comentario: string, en: string) =>
        destino.db
          .insertInto("expedientes.catalogo_respuestas")
          .values({
            usuario_id,
            funcion_id,
            decision: "nose",
            comentario,
            version: "v2",
            actualizada_en: new Date(en),
          })
          .execute();
      // f1 de A: guardada después del respaldo (más reciente). f1 de B: anterior (más antigua).
      await insertar(a, "f1", "posterior", "2026-04-01T00:00:00.000Z");
      await insertar(b, "f1", "anterior", "2026-01-01T00:00:00.000Z");
      await destino.db
        .insertInto("expedientes.catalogo_cierres")
        .values({
          usuario_id: a,
          version: "v2",
          terminado_en: new Date("2026-04-01T00:00:00.000Z"),
        })
        .execute();

      const n = await importarCatalogo(destino.db, respaldo);
      expect(n).toEqual({
        respuestas: 2,
        cierres: 0,
        conservadasRespuestas: 1,
        conservadasCierres: 1,
      });
      const filas = await destino.db
        .selectFrom("expedientes.catalogo_respuestas")
        .select(["usuario_id", "funcion_id", "comentario", "version"])
        .execute();
      const de = (u: number, f: string) =>
        filas.find((x) => x.usuario_id === u && x.funcion_id === f);
      expect(de(a, "f1")).toMatchObject({ comentario: "posterior", version: "v2" });
      expect(de(b, "f1")).toMatchObject({ comentario: "", version: "v1" });
      expect(de(a, "f2")).toMatchObject({ comentario: "solo comentario" });
      const cierre = await destino.db
        .selectFrom("expedientes.catalogo_cierres")
        .select("version")
        .where("usuario_id", "=", a)
        .executeTakeFirstOrThrow();
      expect(cierre.version).toBe("v2");
    } finally {
      await destino.cerrar();
    }
  });

  it("al sustituir una respuesta más antigua conserva lo que decía, y no si es lo mismo", async () => {
    destino = await bdNueva();
    try {
      const respaldo = leerRespaldo(JSON.stringify(await exportarCatalogo(origen.db)));
      const b = await idDe(destino, TRAMITADORA_B);
      const antes = new Date("2026-01-01T00:00:00.000Z");
      await destino.db
        .insertInto("expedientes.catalogo_respuestas")
        .values({
          usuario_id: b,
          funcion_id: "f1",
          decision: "nose",
          comentario: "anterior",
          version: "v0",
          actualizada_en: antes,
        })
        .execute();
      const historial = () =>
        destino.db
          .selectFrom("expedientes.catalogo_respuestas_anteriores")
          .select([
            "usuario_id",
            "funcion_id",
            "decision",
            "comentario",
            "version",
            "respondida_en",
            "quitada_en",
          ])
          .orderBy("id")
          .execute();

      const ahora = new Date("2026-06-01T00:00:00.000Z");
      await importarCatalogo(destino.db, respaldo, ahora);
      const esperado = [
        {
          usuario_id: b,
          funcion_id: "f1",
          decision: "nose",
          comentario: "anterior",
          version: "v0",
          respondida_en: antes,
          quitada_en: ahora,
        },
      ];
      expect(await historial()).toEqual(esperado);

      // Repetirla, o traer lo mismo con otra fecha, no añade nada.
      await importarCatalogo(destino.db, respaldo, new Date("2026-07-01T00:00:00.000Z"));
      expect(await historial()).toEqual(esperado);
    } finally {
      await destino.cerrar();
    }
  });

  it("un correo sin usuario aborta sin escribir nada", async () => {
    destino = await bdNueva();
    try {
      const respaldo = await exportarCatalogo(origen.db);
      // La última fila (por correo) es la desconocida: las anteriores habrían podido escribirse.
      respaldo.cierres.push({
        email: "zzz.desconocida@ejemplo.invalid",
        version: "v1",
        terminadoEn: "2026-03-05T10:00:00.000Z",
      });
      await expect(
        importarCatalogo(destino.db, leerRespaldo(JSON.stringify(respaldo))),
      ).rejects.toThrow(ErrorRespaldo);
      expect(await recuento(destino)).toEqual({ respuestas: 0, cierres: 0 });
    } finally {
      await destino.cerrar();
    }
  });

  it("rechaza JSON mal formado o de otra versión de formato", async () => {
    const bueno = JSON.parse(JSON.stringify(await exportarCatalogo(origen.db)));
    expect(() => leerRespaldo("{no es json")).toThrow(/JSON válido/);
    expect(() => leerRespaldo(JSON.stringify({ ...bueno, formato: 2 }))).toThrow(
      /Versión de formato/,
    );
    expect(() => leerRespaldo(JSON.stringify({ ...bueno, respuestas: "nada" }))).toThrow(
      /formato esperado/,
    );
    expect(() =>
      leerRespaldo(JSON.stringify({ ...bueno, cierres: [{ email: "a@b.test" }] })),
    ).toThrow(/formato esperado/);
    const cierre = bueno.cierres[0];
    expect(() =>
      leerRespaldo(
        JSON.stringify({
          ...bueno,
          cierres: [{ ...cierre, terminadoEn: "2026-03-04T11:00:00.000+01:00" }],
        }),
      ),
    ).toThrow(/formato esperado/);
    expect(() => leerRespaldo("null")).toThrow(ErrorRespaldo);
  });

  it("un respaldo vacío da la vuelta completa", async () => {
    const vacia = await bdNueva();
    destino = await bdNueva();
    try {
      const respaldo = await exportarCatalogo(vacia.db);
      expect(respaldo.respuestas).toEqual([]);
      expect(respaldo.cierres).toEqual([]);
      const n = await importarCatalogo(destino.db, leerRespaldo(JSON.stringify(respaldo)));
      expect(n).toEqual({
        respuestas: 0,
        cierres: 0,
        conservadasRespuestas: 0,
        conservadasCierres: 0,
      });
      expect(await recuento(destino)).toEqual({ respuestas: 0, cierres: 0 });
    } finally {
      await vacia.cerrar();
      await destino.cerrar();
    }
  });

  it("la orden de línea de comandos solo imprime recuentos y falla sin escribir con un fichero inválido", async () => {
    destino = await bdNueva();
    const dir = await mkdtemp(join(tmpdir(), "respaldo-"));
    try {
      const fichero = join(dir, "r.json");
      const ejecutar = (url: string, orden: string, f: string) =>
        spawnSync("pnpm", ["exec", "tsx", "src/server/catalogo-respaldo-cli.ts", orden, f], {
          env: { ...process.env, DATABASE_URL: url },
          encoding: "utf8",
          shell: true,
        });

      const exp = ejecutar(origen.url, "exportar", fichero);
      expect(exp.status).toBe(0);
      expect(exp.stdout.trim()).toBe("respaldo: exportadas 3 respuestas y 1 cierres");
      expect(exp.stdout).not.toContain("ejemplo.invalid");
      expect(JSON.parse(await readFile(fichero, "utf8")).respuestas).toHaveLength(3);

      const imp = ejecutar(destino.url, "importar", fichero);
      expect(imp.status).toBe(0);
      expect(imp.stdout.trim()).toBe(
        "respaldo: importadas 3 respuestas y 1 cierres; conservadas (más recientes o iguales): 0 respuestas y 0 cierres",
      );
      expect(await recuento(destino)).toEqual({ respuestas: 3, cierres: 1 });

      const comp = ejecutar(destino.url, "comprobar", fichero);
      expect(comp.status).toBe(0);
      expect(comp.stdout.trim()).toBe("respaldo: comprobadas 3 respuestas y 1 cierres");

      // Error inesperado (base inalcanzable): solo clase y código, nunca el mensaje del error.
      const inalcanzable = ejecutar("postgres://u:p@127.0.0.1:1/x", "importar", fichero);
      expect(inalcanzable.status).toBe(1);
      expect(inalcanzable.stderr).toContain("ECONNREFUSED");
      expect(inalcanzable.stderr).not.toMatch(/connect ECONNREFUSED|127\.0\.0\.1/);

      await writeFile(fichero, "{roto");
      const compMal = ejecutar(destino.url, "comprobar", fichero);
      expect(compMal.status).toBe(1);
      expect(compMal.stderr).toContain("no es un JSON válido");
      const mal = ejecutar(destino.url, "importar", fichero);
      expect(mal.status).toBe(1);
      expect(mal.stderr).toContain("no es un JSON válido");
      const sinBd = spawnSync(
        "pnpm",
        ["exec", "tsx", "src/server/catalogo-respaldo-cli.ts", "importar", fichero],
        {
          env: { ...process.env, DATABASE_URL: "" },
          encoding: "utf8",
          shell: true,
        },
      );
      expect(sinBd.status).toBe(1);
      expect(sinBd.stderr).toContain("DATABASE_URL");
      expect(await recuento(destino)).toEqual({ respuestas: 3, cierres: 1 });
    } finally {
      await destino.cerrar();
    }
  }, 120_000);
});
