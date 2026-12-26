import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let dir: string;

beforeAll(async () => {
  bd = await crearBd();
  dir = await mkdtemp(join(tmpdir(), "trasladar-"));
}, 120_000);

afterAll(async () => {
  await bd.cerrar();
  await rm(dir, { recursive: true, force: true });
});

/** Solo para las pruebas, con el dueño de la base: el historial no deja borrar ni vaciar, y retiene a su persona. */
const vaciar = () =>
  bd.db.transaction().execute(async (trx) => {
    await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores DISABLE TRIGGER USER`.execute(
      trx,
    );
    await sql`DELETE FROM expedientes.catalogo_respuestas_anteriores`.execute(trx);
    await sql`DELETE FROM expedientes.usuarios`.execute(trx);
    await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores ENABLE TRIGGER USER`.execute(
      trx,
    );
  });
beforeEach(vaciar);

/** Crea una persona de prueba con el identificador dado y devuelve su `usuario`. */
async function persona(n: number, idLanzadera: number | null): Promise<number> {
  const f = await bd.db
    .insertInto("expedientes.usuarios")
    .values({
      email: `persona${n}@example.invalid`,
      nombre: `Persona Prueba${String(n).padStart(2, "0")}`,
      cargo: "x",
      perfil: "Consulta",
      password_hash: "x",
      id_lanzadera: idLanzadera,
      usuario_red: `usuario.prueba.${n}`,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return f.id;
}

async function responder(
  usuario: number,
  funcion: string,
  decision: "queda" | "depreca" | "nose" | null,
  comentario: string,
  en = "2026-03-01T10:00:00.123Z",
): Promise<void> {
  await bd.db
    .insertInto("expedientes.catalogo_respuestas")
    .values({
      usuario_id: usuario,
      funcion_id: funcion,
      decision,
      comentario,
      version: "v1",
      actualizada_en: new Date(en),
    })
    .execute();
}

async function cerrar(usuario: number, en = "2026-03-04T10:00:00.000Z"): Promise<void> {
  await bd.db
    .insertInto("expedientes.catalogo_cierres")
    .values({ usuario_id: usuario, version: "v1", terminado_en: new Date(en) })
    .execute();
}

function ejecutar(orden: string, fichero: string, url = bd.url) {
  return spawnSync("pnpm", ["exec", "tsx", "src/server/catalogo-respaldo-cli.ts", orden, fichero], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: "utf8",
    shell: true,
  });
}

async function existe(ruta: string): Promise<boolean> {
  return stat(ruta).then(
    () => true,
    () => false,
  );
}

/** Todo el contenido de las tablas del catálogo, para comprobar que la orden no cambia nada. */
async function foto(): Promise<unknown> {
  const t = async (tabla: string) =>
    (await sql.raw(`SELECT * FROM expedientes.${tabla} ORDER BY 1, 2`).execute(bd.db)).rows;
  return {
    respuestas: await t("catalogo_respuestas"),
    anteriores: await t("catalogo_respuestas_anteriores"),
    cierres: await t("catalogo_cierres"),
    usuarios: await t("usuarios"),
  };
}

type Fichero = {
  formato: number;
  aplicacion: string;
  exportadoEn: string;
  personas: {
    usuario: number;
    nombre: string;
    email: string;
    idLanzadera: string | null;
    terminado: { version: string; en: string } | null;
    respuestas: Record<string, unknown>[];
  }[];
};

/** La forma que exige `servicios-comunes` (claves exactas, sin sobrantes), comprobada aquí sin importar esa aplicación. */
function comprobarForma(f: Fichero): void {
  const claves = (o: object) => Object.keys(o).sort();
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  expect(claves(f)).toEqual(["aplicacion", "exportadoEn", "formato", "personas"]);
  expect(f.formato).toBe(1);
  expect(f.aplicacion).toBe("expedientes");
  expect(f.exportadoEn).toMatch(iso);
  for (const p of f.personas) {
    expect(claves(p)).toEqual([
      "email",
      "idLanzadera",
      "nombre",
      "respuestas",
      "terminado",
      "usuario",
    ]);
    expect(Number.isInteger(p.usuario)).toBe(true);
    expect(p.idLanzadera === null || typeof p.idLanzadera === "string").toBe(true);
    if (p.terminado) {
      expect(claves(p.terminado)).toEqual(["en", "version"]);
      expect(p.terminado.en).toMatch(iso);
    }
    for (const r of p.respuestas) {
      expect(claves(r)).toEqual([
        "actualizadaEn",
        "comentario",
        "decision",
        "funcionId",
        "version",
      ]);
      expect(r.actualizadaEn).toMatch(iso);
    }
  }
}

describe("orden trasladar", { timeout: 120_000 }, () => {
  it("con una persona provisional (900003) y respuestas no escribe nada, ni siquiera de las resueltas", async () => {
    const buena = await persona(1, 1234);
    const prueba = await persona(2, 900003);
    await responder(buena, "f1", "queda", "ok");
    await responder(prueba, "f1", "depreca", "otro");
    const fichero = join(dir, "provisional.json");

    const r = ejecutar("trasladar", fichero);

    expect(r.status).toBe(1);
    expect(await existe(fichero)).toBe(false);
    expect(r.stderr).toContain(
      `usuario ${prueba}: identificador provisional de una cuenta de prueba`,
    );
    expect(r.stderr).not.toContain(`usuario ${buena}:`);
    expect(r.stdout).toBe("");
  });

  it("sin identificador falla y lista el número de usuario y el motivo", async () => {
    const sin = await persona(1, null);
    await cerrar(sin);
    const fichero = join(dir, "sin-id.json");

    const r = ejecutar("trasladar", fichero);

    expect(r.status).toBe(1);
    expect(await existe(fichero)).toBe(false);
    expect(r.stderr).toContain(`usuario ${sin}: sin identificador de la Lanzadera`);
  });

  it("lista cada persona que no se puede trasladar", async () => {
    const a = await persona(1, null);
    const b = await persona(2, 900999);
    await responder(a, "f1", "queda", "");
    await responder(b, "f1", "queda", "");
    const r = ejecutar("trasladar", join(dir, "dos.json"));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`usuario ${a}: sin identificador`);
    expect(r.stderr).toContain(`usuario ${b}: identificador provisional`);
  });

  it("límites: 900000, 901000 y un id real pasan; 900001 y 900999 no", async () => {
    const pasan = [await persona(1, 900000), await persona(2, 901000)];
    for (const u of pasan) await responder(u, "f1", "queda", "");
    const fichero = join(dir, "limites-ok.json");
    const ok = ejecutar("trasladar", fichero);
    expect(ok.status).toBe(0);
    const f = JSON.parse(await readFile(fichero, "utf8")) as Fichero;
    expect(f.personas.map((p) => p.idLanzadera)).toEqual(["900000", "901000"]);

    for (const id of [900001, 900999]) {
      await vaciar();
      const u = await persona(1, id);
      await responder(u, "f1", "queda", "");
      const malo = join(dir, `limite-${id}.json`);
      const r = ejecutar("trasladar", malo);
      expect(r.status).toBe(1);
      expect(await existe(malo)).toBe(false);
      expect(r.stderr).toContain(`usuario ${u}: identificador provisional`);
    }
  });

  it("el contenido sale idéntico campo a campo, en orden estable y con la forma esperada", async () => {
    const b = await persona(2, 5002);
    const a = await persona(1, 5001);
    const soloCierre = await persona(3, 5003);
    const multilinea = '  primera línea\n\n  segunda con ñ y "comillas"  \n';
    await responder(a, "f2", null, "solo comentario, sin decisión");
    await responder(a, "f1", "queda", multilinea, "2026-03-01T10:00:00.123Z");
    await responder(b, "f1", "nose", "", "2026-03-02T10:00:00.000Z");
    await cerrar(a, "2026-03-04T10:00:00.456Z");
    await cerrar(soloCierre, "2026-03-05T10:00:00.000Z");
    const fichero = join(dir, "contenido.json");

    const r = ejecutar("trasladar", fichero);

    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("respaldo: trasladadas 3 personas, 3 respuestas y 2 cierres");
    const f = JSON.parse(await readFile(fichero, "utf8")) as Fichero;
    comprobarForma(f);
    expect(f.personas).toEqual([
      {
        usuario: b,
        nombre: "Persona Prueba02",
        email: "persona2@example.invalid",
        idLanzadera: "5002",
        terminado: null,
        respuestas: [
          {
            funcionId: "f1",
            decision: "nose",
            comentario: "",
            version: "v1",
            actualizadaEn: "2026-03-02T10:00:00.000Z",
          },
        ],
      },
      {
        usuario: a,
        nombre: "Persona Prueba01",
        email: "persona1@example.invalid",
        idLanzadera: "5001",
        terminado: { version: "v1", en: "2026-03-04T10:00:00.456Z" },
        respuestas: [
          {
            funcionId: "f1",
            decision: "queda",
            comentario: multilinea,
            version: "v1",
            actualizadaEn: "2026-03-01T10:00:00.123Z",
          },
          {
            funcionId: "f2",
            decision: null,
            comentario: "solo comentario, sin decisión",
            version: "v1",
            actualizadaEn: "2026-03-01T10:00:00.123Z",
          },
        ],
      },
      {
        usuario: soloCierre,
        nombre: "Persona Prueba03",
        email: "persona3@example.invalid",
        idLanzadera: "5003",
        terminado: { version: "v1", en: "2026-03-05T10:00:00.000Z" },
        respuestas: [],
      },
    ]);
  });

  it("no exporta las respuestas anteriores del historial", async () => {
    const a = await persona(1, 5001);
    await responder(a, "f1", "queda", "vigente");
    await bd.db
      .insertInto("expedientes.catalogo_respuestas_anteriores")
      .values({
        usuario_id: a,
        funcion_id: "f1",
        decision: "depreca",
        comentario: "anterior",
        version: "v0",
        respondida_en: new Date("2026-01-01T10:00:00.000Z"),
        quitada_en: new Date("2026-02-01T10:00:00.000Z"),
      })
      .execute();
    const fichero = join(dir, "historial.json");

    expect(ejecutar("trasladar", fichero).status).toBe(0);

    const texto = await readFile(fichero, "utf8");
    expect(texto).not.toContain("anterior");
    const f = JSON.parse(texto) as Fichero;
    expect(f.personas[0]?.respuestas).toHaveLength(1);
    expect(f.personas[0]?.respuestas[0]?.comentario).toBe("vigente");
  });

  it("las personas sin respuestas ni cierre no salen y su id provisional no bloquea", async () => {
    const con = await persona(1, 5001);
    await persona(2, 900003);
    await persona(3, null);
    await responder(con, "f1", "queda", "");
    const fichero = join(dir, "sin-respuestas.json");

    const r = ejecutar("trasladar", fichero);

    expect(r.status).toBe(0);
    const f = JSON.parse(await readFile(fichero, "utf8")) as Fichero;
    expect(f.personas.map((p) => p.usuario)).toEqual([con]);
  });

  it("sin personas que trasladar lo dice, no escribe fichero y sale con 0", async () => {
    await persona(1, 900003);
    const fichero = join(dir, "vacio.json");
    const r = ejecutar("trasladar", fichero);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("no hay personas");
    expect(await existe(fichero)).toBe(false);
  });

  it("no pisa un fichero existente", async () => {
    const a = await persona(1, 5001);
    await responder(a, "f1", "queda", "");
    const fichero = join(dir, "existente.json");
    await writeFile(fichero, "contenido previo");

    const r = ejecutar("trasladar", fichero);

    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ya existe");
    expect(await readFile(fichero, "utf8")).toBe("contenido previo");
  });

  it("crea el fichero con permiso 0600 en sistemas que lo respetan", async () => {
    const a = await persona(1, 5001);
    await responder(a, "f1", "queda", "");
    const fichero = join(dir, "permiso.json");
    expect(ejecutar("trasladar", fichero).status).toBe(0);
    if (process.platform !== "win32") {
      expect((await stat(fichero)).mode & 0o777).toBe(0o600);
    }
  });

  it("no imprime datos personales ni deja cambios en la base", async () => {
    const a = await persona(1, 5001);
    const mala = await persona(2, 900003);
    await responder(a, "f1", "queda", "comentario secreto");
    await responder(mala, "f1", "queda", "otro comentario secreto");
    await cerrar(a);
    const antes = await foto();
    const fallo = ejecutar("trasladar", join(dir, "datos-1.json"));
    expect(await foto()).toEqual(antes);

    await sql`DELETE FROM expedientes.catalogo_respuestas WHERE usuario_id = ${mala}`.execute(
      bd.db,
    );
    const sinMala = await foto();
    const ok = ejecutar("trasladar", join(dir, "datos-2.json"));
    expect(await foto()).toEqual(sinMala);

    for (const salida of [fallo.stdout + fallo.stderr, ok.stdout + ok.stderr]) {
      expect(salida).not.toMatch(/Persona Prueba|example\.invalid|secreto/);
    }
    expect(fallo.status).toBe(1);
    expect(ok.status).toBe(0);
  });

  it("si la base no es alcanzable, no escribe y no muestra el mensaje original", async () => {
    const fichero = join(dir, "inalcanzable.json");
    const r = ejecutar("trasladar", fichero, "postgres://u:p@127.0.0.1:1/x");
    expect(r.status).toBe(1);
    expect(await existe(fichero)).toBe(false);
    expect(r.stderr).not.toMatch(/connect ECONNREFUSED|127\.0\.0\.1/);
  });

  it("las órdenes anteriores se comportan igual", async () => {
    const a = await persona(1, 5001);
    await responder(a, "f1", "queda", "");
    await cerrar(a);
    const fichero = join(dir, "respaldo.json");

    const exp = ejecutar("exportar", fichero);
    expect(exp.status).toBe(0);
    expect(exp.stdout.trim()).toBe("respaldo: exportadas 1 respuestas y 1 cierres");
    const comp = ejecutar("comprobar", fichero);
    expect(comp.stdout.trim()).toBe("respaldo: comprobadas 1 respuestas y 1 cierres");
    const imp = ejecutar("importar", fichero);
    expect(imp.stdout.trim()).toBe(
      "respaldo: importadas 0 respuestas y 0 cierres; conservadas (más recientes o iguales): 1 respuestas y 1 cierres",
    );
    const otra = ejecutar("otra", fichero);
    expect(otra.status).toBe(2);
  });
});
