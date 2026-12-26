import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ejecutarImportarCatalogo } from "../src/server/catalogo-importar-orden.js";
import { cargarCatalogos } from "../src/server/catalogos.js";
import type { Database } from "../src/server/db.js";
import { inventado } from "./catalogo-inventado.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

const COMENTARIO = "COMENTARIO-RESERVADO";
const SIN_BASE = { DATABASE_URL: "postgres://nadie@127.0.0.1:1/nada" };

let bd: BdTemporal<Kysely<Database>>;
let carpeta: string;
let ficheros: string;

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "importar-catalogo-"));
  ficheros = await mkdtemp(join(tmpdir(), "importar-ficheros-"));
  await writeFile(join(carpeta, "alfa.json"), JSON.stringify(inventado("alfa")));
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
  await rm(ficheros, { recursive: true, force: true });
});
beforeEach(async () => {
  await sql`TRUNCATE desarrollo.catalogo_participantes, desarrollo.catalogo_suplantaciones CASCADE`.execute(
    bd.db,
  );
});

/** Todas las tablas del catálogo, para comprobar que una negativa no cambia nada. */
const foto = async () => ({
  participantes: await bd.db
    .selectFrom("desarrollo.catalogo_participantes")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .execute(),
  respuestas: await bd.db
    .selectFrom("desarrollo.catalogo_respuestas")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .orderBy("funcion_id")
    .execute(),
  suplantaciones: await bd.db
    .selectFrom("desarrollo.catalogo_suplantaciones")
    .selectAll()
    .orderBy("id")
    .execute(),
});
const VACIA = { participantes: [], respuestas: [], suplantaciones: [] };

const dos = (n: number) => String(n).padStart(2, "0");
const nombre = (n: number) => `Persona Prueba${dos(n)}`;
const email = (n: number) => `prueba${dos(n)}@example.invalid`;
const respuesta = (funcionId: string, extra: object = {}) => ({
  funcionId,
  decision: "queda",
  comentario: "",
  version: "2027-001",
  actualizadaEn: "2027-01-05T10:00:00.000Z",
  ...extra,
});
type Persona = ReturnType<typeof persona>;
const persona = (n: number, extra: object = {}) => ({
  usuario: n,
  nombre: nombre(n),
  email: email(n),
  idLanzadera: String(1000 + n) as string | null,
  terminado: null as { version: string; en: string } | null,
  respuestas: [respuesta("INV-001", { comentario: COMENTARIO })] as object[],
  ...extra,
});
const fichero = (personas: object[], extra: object = {}) => ({
  formato: 1,
  aplicacion: "alfa",
  exportadoEn: "2027-01-09T00:00:00.000Z",
  personas,
  ...extra,
});
/** Lo que hoy existe en el servicio de identidad: las personas con identificador, con su correo. */
const actuales = (personas: Persona[]) => ({
  formato: 1,
  personas: personas.flatMap((p) => (p.idLanzadera ? [{ id: p.idLanzadera, email: p.email }] : [])),
});

const PROHIBIDO = [1, 2, 3, 4].flatMap((n) => [nombre(n), email(n)]).concat(COMENTARIO);
function sinDatos(r: { out: string; err: string }) {
  for (const texto of PROHIBIDO) {
    expect(r.out).not.toContain(texto);
    expect(r.err).not.toContain(texto);
  }
}

const env = () => ({ ...process.env, DATABASE_URL: bd.url });
async function ejecutarCon(entorno: NodeJS.ProcessEnv, argumentos: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const codigo = await ejecutarImportarCatalogo(
    argumentos,
    entorno,
    { out: (t) => out.push(t), err: (t) => err.push(t) },
    carpeta,
  );
  const r = { codigo, out: out.join("\n"), err: err.join("\n") };
  sinDatos(r);
  return r;
}
const texto = (datos: unknown) => (typeof datos === "string" ? datos : JSON.stringify(datos));
async function escribir(respuestas: unknown, personas: unknown) {
  const r = join(ficheros, "respuestas.json");
  const p = join(ficheros, "personas.json");
  await writeFile(r, texto(respuestas));
  await writeFile(p, texto(personas));
  return { r, p };
}
async function ejecutar(
  respuestas: unknown,
  personas: unknown,
  ...extra: string[]
): ReturnType<typeof ejecutarCon> {
  const { r, p } = await escribir(respuestas, personas);
  return ejecutarCon(env(), ["alfa", "--respuestas", r, "--personas", p, ...extra]);
}
/** Importa de verdad a estas personas, que tienen que salir bien. */
async function importar(personas: Persona[]) {
  const r = await ejecutar(fichero(personas), actuales(personas), "--aplicar");
  expect(r.codigo).toBe(0);
}
/** Una negativa: sale con 1, dice por qué y no cambia nada de lo que hay. */
async function rechazada(
  respuestas: unknown,
  personas: unknown,
  ...extra: string[]
): Promise<string> {
  const antes = await foto();
  const r = await ejecutar(respuestas, personas, ...extra);
  expect(r.codigo).toBe(1);
  expect(r.out).toBe("");
  expect(await foto()).toEqual(antes);
  return r.err;
}

describe("quién se resuelve (R1, R2)", () => {
  it("con una persona de identificador provisional (900003) no se importa nada, ni a las resueltas", async () => {
    const gente = [persona(1), persona(2), persona(3, { idLanzadera: "900003" })];
    const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
    expect(err).toContain("Personas sin resolver: 1");
    expect(err).toContain("usuario 3: identificador provisional");
    expect(err).not.toContain("usuario 1");
    expect(await foto()).toEqual(VACIA);
  });

  it("un identificador que no existe en el servicio de identidad", async () => {
    const gente = [persona(1), persona(2)];
    const err = await rechazada(fichero(gente), actuales([persona(1)]), "--aplicar");
    expect(err).toContain("usuario 2: identificador inexistente");
  });

  it("existe, pero con otro correo", async () => {
    const gente = [persona(1), persona(2)];
    const otros = actuales(gente);
    otros.personas[1] = { id: "1002", email: email(4) };
    const err = await rechazada(fichero(gente), otros, "--aplicar");
    expect(err).toContain("usuario 2: correo distinto");
  });

  it("sin identificador", async () => {
    const gente = [persona(1), persona(2, { idLanzadera: null })];
    const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
    expect(err).toContain("usuario 2: sin identificador");
  });

  it.each([
    ["900000", true],
    ["900001", false],
    ["900999", false],
    ["901000", true],
  ])(
    "el identificador %s: resuelto = %s (solo son provisionales 900001 a 900999)",
    async (id, resuelto) => {
      const gente = [persona(1, { idLanzadera: id })];
      if (resuelto) {
        await importar(gente);
        expect((await foto()).participantes.map((p) => p.usuario_id)).toEqual([id]);
      } else {
        const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
        expect(err).toContain("usuario 1: identificador provisional");
      }
    },
  );

  it.each(["0900003", "007", " 7", "7 ", "1001\n", "1001\n2", "１００１", "+1001"])(
    "el identificador no canónico «%s»",
    async (id) => {
      const gente = [persona(1, { idLanzadera: id })];
      const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
      expect(err).toContain("usuario 1: identificador no canónico");
    },
  );

  it("dos personas con el mismo identificador: las dos quedan sin resolver", async () => {
    const gente = [persona(1), persona(2, { idLanzadera: "1001" }), persona(3)];
    const err = await rechazada(fichero(gente), actuales([persona(1), persona(3)]), "--aplicar");
    expect(err).toContain("Personas sin resolver: 2");
    expect(err).toContain("usuario 1: identificador repetido");
    expect(err).toContain("usuario 2: identificador repetido");
    expect(err).not.toContain("usuario 3");
  });

  it("el correo se compara sin mayúsculas ni espacios, y quien no tiene respuestas ni cierre se ignora", async () => {
    const gente = [
      persona(1, { email: `  ${email(1).toUpperCase()} ` }),
      // Sin respuestas ni cierre y con identificador provisional: no cuenta.
      persona(2, { idLanzadera: "900003", respuestas: [] }),
    ];
    const r = await ejecutar(fichero(gente), actuales([persona(1)]), "--aplicar");
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("personas importadas: 1");
    expect((await foto()).participantes).toHaveLength(1);
  });

  it("quien solo tiene cierre cuenta y, si no se resuelve, también lo impide", async () => {
    const solo = persona(2, {
      idLanzadera: "900003",
      respuestas: [],
      terminado: { version: "2027-001", en: "2027-01-06T10:00:00.000Z" },
    });
    const err = await rechazada(fichero([persona(1), solo]), actuales([persona(1), solo]));
    expect(err).toContain("usuario 2: identificador provisional");
  });
});

describe("el contenido del fichero (R3)", () => {
  it("una aplicación distinta de la indicada", async () => {
    const gente = [persona(1)];
    expect(
      await rechazada(fichero(gente, { aplicacion: "beta" }), actuales(gente), "--aplicar"),
    ).toContain("no es la indicada");
  });

  it("una aplicación sin catálogo cargado", async () => {
    const gente = [persona(1)];
    const { r, p } = await escribir(fichero(gente, { aplicacion: "beta" }), actuales(gente));
    const res = await ejecutarCon(env(), ["beta", "--respuestas", r, "--personas", p]);
    expect(res.codigo).toBe(1);
    expect(res.err).toContain("No hay un catálogo cargado");
    expect(await foto()).toEqual(VACIA);
  });

  it.each([
    [
      "una función que no está en el catálogo",
      { respuestas: [respuesta("INV-999")] },
      "no existe en el catálogo",
    ],
    [
      "una función repetida",
      { respuestas: [respuesta("INV-001"), respuesta("INV-001", { decision: "depreca" })] },
      "usuario 1, función INV-001: respuesta repetida",
    ],
    [
      "una respuesta sin decisión ni comentario",
      { respuestas: [respuesta("INV-002", { decision: null })] },
      "usuario 1, función INV-002: sin decisión ni comentario",
    ],
    [
      "una respuesta sin decisión y con un comentario de solo espacios",
      { respuestas: [respuesta("INV-002", { decision: null, comentario: " \n\t" })] },
      "usuario 1, función INV-002: sin decisión ni comentario",
    ],
    [
      "un comentario con un carácter de control que PostgreSQL sí admite",
      { respuestas: [respuesta("INV-001", { comentario: "uno\u001bdos" })] },
      "comentario con caracteres de control",
    ],
    [
      "un comentario de más de 2000 caracteres",
      { respuestas: [respuesta("INV-001", { comentario: "x".repeat(2001) })] },
      "comentario demasiado largo",
    ],
    [
      "un comentario con el carácter NUL",
      { respuestas: [respuesta("INV-001", { comentario: "uno\u0000dos" })] },
      "comentario con caracteres de control",
    ],
  ])("%s", async (_caso, extra, mensaje) => {
    const gente = [persona(2), persona(1, extra)];
    expect(await rechazada(fichero(gente), actuales(gente), "--aplicar")).toContain(mensaje);
  });

  it("un número de usuario repetido", async () => {
    const gente = [persona(1), persona(1, { idLanzadera: "1002" })];
    expect(await rechazada(fichero(gente), actuales(gente), "--aplicar")).toContain(
      "usuario 1: número repetido",
    );
  });

  it("un comentario de 2000 caracteres con espacios alrededor se admite tal cual", async () => {
    const largo = ` ${"x".repeat(1998)} `;
    await importar([persona(1, { respuestas: [respuesta("INV-001", { comentario: largo })] })]);
    expect((await foto()).respuestas[0]?.comentario).toBe(largo);
  });
});

describe("la importación (R4, R5)", () => {
  const completa = () => [
    persona(1, {
      terminado: { version: "2026-009", en: "2027-01-04T08:30:00.000Z" },
      respuestas: [
        // Multilínea, con espacios y saltos alrededor: se guarda sin tocar. Y de una versión anterior.
        respuesta("INV-001", {
          decision: "depreca",
          comentario: `  ${COMENTARIO}, primera línea\n\tsegunda línea  \n`,
          version: "2026-009",
          actualizadaEn: "2027-01-03T09:15:30.000Z",
        }),
        // Solo comentario, con una hora con desfase.
        respuesta("INV-002", {
          decision: null,
          comentario: "solo comentario",
          actualizadaEn: "2027-01-05T11:00:00+01:00",
        }),
        respuesta("INV-003", { decision: "nose" }),
      ],
    }),
    persona(2, { respuestas: [respuesta("INV-002", { decision: "queda" })] }),
  ];

  it("con todo resuelto, respuestas, cierres, versiones y fechas quedan idénticos fila a fila", async () => {
    const gente = completa();
    const r = await ejecutar(fichero(gente), actuales(gente), "--aplicar");
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    expect(r.out).toContain("personas importadas: 2");
    expect(r.out).toContain("respuestas importadas: 4");
    expect(r.out).toContain("cierres importados: 1");
    expect(r.out).toContain("personas que ya estaban: 0");
    const f = await foto();
    expect(f.participantes).toEqual([
      {
        aplicacion: "alfa",
        usuario_id: "1001",
        nombre: nombre(1),
        terminado_en: new Date("2027-01-04T08:30:00.000Z"),
        terminado_version: "2026-009",
      },
      {
        aplicacion: "alfa",
        usuario_id: "1002",
        nombre: nombre(2),
        terminado_en: null,
        terminado_version: null,
      },
    ]);
    const base = { aplicacion: "alfa", usuario_id: "1001" };
    expect(f.respuestas).toEqual([
      {
        ...base,
        funcion_id: "INV-001",
        decision: "depreca",
        comentario: `  ${COMENTARIO}, primera línea\n\tsegunda línea  \n`,
        version: "2026-009",
        actualizada_en: new Date("2027-01-03T09:15:30.000Z"),
      },
      {
        ...base,
        funcion_id: "INV-002",
        decision: null,
        comentario: "solo comentario",
        version: "2027-001",
        actualizada_en: new Date("2027-01-05T10:00:00.000Z"),
      },
      {
        ...base,
        funcion_id: "INV-003",
        decision: "nose",
        comentario: "",
        version: "2027-001",
        actualizada_en: new Date("2027-01-05T10:00:00.000Z"),
      },
      {
        aplicacion: "alfa",
        usuario_id: "1002",
        funcion_id: "INV-002",
        decision: "queda",
        comentario: "",
        version: "2027-001",
        actualizada_en: new Date("2027-01-05T10:00:00.000Z"),
      },
    ]);
    expect(f.suplantaciones).toEqual([]);
  });

  it("repetir la importación no cambia nada y cuenta a las personas como ya estaban", async () => {
    const gente = completa();
    await importar(gente);
    const antes = await foto();
    const r = await ejecutar(fichero(gente), actuales(gente), "--aplicar");
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("no se ha escrito nada");
    expect(r.out).toContain("personas importadas: 0");
    expect(r.out).toContain("respuestas importadas: 0");
    expect(r.out).toContain("personas que ya estaban: 2");
    expect(await foto()).toEqual(antes);
  });

  it("si ya participa y una respuesta es distinta, se para: no se escribe nada para nadie", async () => {
    await importar([completa()[0] as Persona]);
    await sql`UPDATE desarrollo.catalogo_respuestas SET decision = 'queda'
      WHERE usuario_id = '1001' AND funcion_id = 'INV-001'`.execute(bd.db);
    const gente = completa();
    const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
    expect(err).toContain("usuario 1: INV-001");
    expect(err).not.toContain("usuario 2");
    expect((await foto()).participantes.map((p) => p.usuario_id)).toEqual(["1001"]);
  });

  it.each([
    ["el comentario", "comentario = 'otro'"],
    ["la versión", "version = '2030-001'"],
    ["la fecha", "actualizada_en = '2030-01-01T00:00:00Z'"],
  ])("si ya participa y difiere %s, se para", async (_campo, cambio) => {
    await importar([completa()[0] as Persona]);
    await sql`UPDATE desarrollo.catalogo_respuestas SET ${sql.raw(cambio)}
      WHERE usuario_id = '1001' AND funcion_id = 'INV-003'`.execute(bd.db);
    const gente = completa();
    expect(await rechazada(fichero(gente), actuales(gente), "--aplicar")).toContain(
      "usuario 1: INV-003",
    );
  });

  it("si ya participa y dejó una respuesta en blanco después, se para", async () => {
    await importar([completa()[0] as Persona]);
    await sql`DELETE FROM desarrollo.catalogo_respuestas
      WHERE usuario_id = '1001' AND funcion_id = 'INV-002'`.execute(bd.db);
    const gente = completa();
    const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
    expect(err).toContain("usuario 1: INV-002");
    expect((await foto()).participantes.map((p) => p.usuario_id)).toEqual(["1001"]);
  });

  it.each([
    ["se reabrió", "terminado_en = NULL, terminado_version = NULL"],
    ["cerró con otra versión", "terminado_version = '2030-001'"],
  ])("si ya participa y el cierre difiere (%s), se para", async (_caso, cambio) => {
    await importar([completa()[0] as Persona]);
    await sql`UPDATE desarrollo.catalogo_participantes SET ${sql.raw(cambio)}
      WHERE usuario_id = '1001'`.execute(bd.db);
    const gente = completa();
    expect(await rechazada(fichero(gente), actuales(gente), "--aplicar")).toContain(
      "usuario 1: cierre",
    );
  });

  it("las respuestas de más que ya hay en el destino no impiden importar", async () => {
    const gente = completa();
    await importar(gente);
    await sql`INSERT INTO desarrollo.catalogo_respuestas
      (aplicacion, usuario_id, funcion_id, decision, comentario, version, actualizada_en)
      VALUES ('alfa', '1002', 'INV-001', 'depreca', '', '2027-001', now())`.execute(bd.db);
    const antes = await foto();
    const r = await ejecutar(fichero(gente), actuales(gente), "--aplicar");
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("personas que ya estaban: 2");
    expect(await foto()).toEqual(antes);
  });

  it("sin --aplicar hace las comprobaciones, cuenta y no escribe nada", async () => {
    const gente = completa();
    const r = await ejecutar(fichero(gente), actuales(gente));
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("no se ha escrito nada");
    expect(r.out).toContain("personas por importar: 2");
    expect(r.out).toContain("respuestas por importar: 4");
    expect(await foto()).toEqual(VACIA);
    // Y sigue rechazando lo que rechazaría al aplicar.
    const mal = [persona(1, { idLanzadera: "900003" })];
    expect(await rechazada(fichero(mal), actuales(mal))).toContain("identificador provisional");
    await importar([gente[0] as Persona]);
    await sql`DELETE FROM desarrollo.catalogo_respuestas WHERE funcion_id = 'INV-002'`.execute(
      bd.db,
    );
    expect(await rechazada(fichero(gente), actuales(gente))).toContain("usuario 1: INV-002");
  });

  describe("con un fallo en la base", () => {
    async function conDisparador(cuerpo: string, prueba: () => Promise<void>) {
      await sql
        .raw(`CREATE FUNCTION desarrollo.prueba_importar() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN ${cuerpo} RETURN NEW; END $$`)
        .execute(bd.db);
      await sql`CREATE TRIGGER prueba_importar BEFORE INSERT ON desarrollo.catalogo_respuestas
        FOR EACH ROW EXECUTE FUNCTION desarrollo.prueba_importar()`.execute(bd.db);
      try {
        await prueba();
      } finally {
        await sql`DROP TRIGGER prueba_importar ON desarrollo.catalogo_respuestas`.execute(bd.db);
        await sql`DROP FUNCTION desarrollo.prueba_importar()`.execute(bd.db);
      }
    }

    it("un fallo a medias no deja nada, y solo se cuenta su clase y su SQLSTATE", async () => {
      await conDisparador(
        "IF NEW.funcion_id = 'INV-003' THEN RAISE EXCEPTION 'mensaje-de-la-base'; END IF;",
        async () => {
          const gente = [persona(1), persona(2, { respuestas: [respuesta("INV-003")] })];
          const r = await ejecutar(fichero(gente), actuales(gente), "--aplicar");
          expect(r.codigo).toBe(1);
          expect(r.out).toBe("");
          expect(r.err).toContain("error inesperado");
          expect(r.err).toContain("[P0001]");
          expect(r.err).not.toContain("mensaje-de-la-base");
          expect(await foto()).toEqual(VACIA);
        },
      );
    });

    it("si lo escrito no coincide al volver a leerlo, se deshace todo", async () => {
      await conDisparador("NEW.comentario := upper(NEW.comentario);", async () => {
        const gente = [persona(1, { respuestas: [respuesta("INV-001", { comentario: "texto" })] })];
        const err = await rechazada(fichero(gente), actuales(gente), "--aplicar");
        expect(err).toContain("al volver a leerlo");
        expect(err).toContain("usuario 1: INV-001");
      });
    });
  });

  it("un guardado concurrente espera a que acabe la importación, y la importación no se adelanta a él", async () => {
    const otra = persona(3);
    const gente = [persona(1)];
    await sql`CREATE FUNCTION desarrollo.prueba_importar() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(7001); RETURN NEW; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER prueba_importar BEFORE INSERT ON desarrollo.catalogo_respuestas
      FOR EACH ROW EXECUTE FUNCTION desarrollo.prueba_importar()`.execute(bd.db);
    const esperas = async () =>
      (
        await sql<{ wait_event: string }>`SELECT wait_event FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(bd.db)
      ).rows.map((f) => f.wait_event);
    // Lo primero que hace todo guardado: dejar a la persona como participante.
    const guardar = () =>
      bd.db.transaction().execute((trx) =>
        trx
          .insertInto("desarrollo.catalogo_participantes")
          .values({
            aplicacion: "alfa",
            usuario_id: otra.idLanzadera as string,
            nombre: otra.nombre,
          })
          .onConflict((c) =>
            c.columns(["aplicacion", "usuario_id"]).doUpdateSet({ nombre: otra.nombre }),
          )
          .execute(),
      );
    try {
      // Esta transacción retiene la cerradura que el disparador pide dentro de la importación: así la
      // importación se queda parada con su propia cerradura de tabla puesta, sin esperas por tiempo.
      const enCurso = await bd.db.transaction().execute(async (trx) => {
        await sql`SELECT pg_advisory_xact_lock(7001)`.execute(trx);
        const importacion = ejecutar(fichero(gente), actuales(gente), "--aplicar");
        await expect.poll(esperas, { timeout: 10_000 }).toContain("advisory");
        let guardado = false;
        const guardando = guardar().then(() => {
          guardado = true;
        });
        await expect.poll(esperas, { timeout: 10_000 }).toContain("relation");
        expect(guardado).toBe(false);
        // Dentro de un objeto: devolver las promesas haría esperar a la transacción, que es la que retiene.
        return { importacion, guardando };
      });
      const r = await enCurso.importacion;
      await enCurso.guardando;
      expect(r.codigo).toBe(0);
      expect((await foto()).participantes.map((p) => p.usuario_id)).toEqual(["1001", "1003"]);
    } finally {
      await sql`DROP TRIGGER prueba_importar ON desarrollo.catalogo_respuestas`.execute(bd.db);
      await sql`DROP FUNCTION desarrollo.prueba_importar()`.execute(bd.db);
    }
  });

  it("un guardado que ya estaba en curso se ve: la importación espera a que acabe y lo encuentra", async () => {
    const gente = [persona(1)];
    const enCurso = await bd.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("desarrollo.catalogo_participantes")
        .values({ aplicacion: "alfa", usuario_id: "1001", nombre: nombre(1) })
        .execute();
      const importacion = ejecutar(fichero(gente), actuales(gente), "--aplicar");
      await expect
        .poll(
          async () =>
            (
              await sql`SELECT 1 FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(bd.db)
            ).rows.length,
          { timeout: 10_000 },
        )
        .toBe(1);
      return { importacion };
    });
    const r = await enCurso.importacion;
    // Ya participaba (sin la respuesta del fichero): se para y no escribe nada.
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("usuario 1: INV-001");
    expect((await foto()).respuestas).toEqual([]);
  });
});

describe("el fichero y el uso (antes de abrir la base)", () => {
  async function conSinBase(argumentos: string[]) {
    return ejecutarCon(SIN_BASE, argumentos);
  }

  it.each([
    ["sin argumentos", []],
    ["sin aplicación", ["--respuestas", "a", "--personas", "b"]],
    ["con una clave de aplicación no válida", ["Alfa!", "--respuestas", "a", "--personas", "b"]],
    ["con dos aplicaciones", ["alfa", "beta", "--respuestas", "a", "--personas", "b"]],
    ["sin --respuestas", ["alfa", "--personas", "b"]],
    ["sin --personas", ["alfa", "--respuestas", "a"]],
    ["con una opción desconocida", ["alfa", "--respuestas", "a", "--personas", "b", "--forzar"]],
    [
      "con --respuestas repetida",
      ["alfa", "--respuestas", "a", "--respuestas", "c", "--personas", "b"],
    ],
    [
      "con --personas repetida",
      ["alfa", "--respuestas", "a", "--personas", "b", "--personas", "c"],
    ],
    ["con --respuestas sin valor", ["alfa", "--personas", "b", "--respuestas"]],
  ])("%s: sale con 2, muestra el uso y no toca la base", async (_caso, args) => {
    const antes = await foto();
    const r = await conSinBase(args);
    expect(r.codigo).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain("Uso: importar-catalogo");
    expect(await foto()).toEqual(antes);
  });

  it("lo tecleado de más no se repite en pantalla", async () => {
    const r = await conSinBase(["alfa", `--${email(1)}`]);
    expect(r.codigo).toBe(2);
  });

  it("un fichero que no se puede leer: sale con 1 y dice cuál, sin llegar a la base", async () => {
    const gente = [persona(1)];
    const { p } = await escribir(fichero(gente), actuales(gente));
    const r = await conSinBase([
      "alfa",
      "--respuestas",
      join(ficheros, "no-existe.json"),
      "--personas",
      p,
    ]);
    expect(r.codigo).toBe(1);
    expect(r.err).toBe("importar-catalogo: No se puede leer el fichero --respuestas.");
  });

  it("un fichero que no es JSON: dice cuál, sin repetir su contenido", async () => {
    const gente = [persona(1)];
    const { r, p } = await escribir(`no es json ${COMENTARIO}`, actuales(gente));
    const res = await conSinBase(["alfa", "--respuestas", r, "--personas", p]);
    expect(res.codigo).toBe(1);
    expect(res.err).toContain("El fichero --respuestas no es JSON válido.");
  });

  it.each([
    ["una opción de más", { personas: [{ ...persona(1), extra: 1 }] }, "personas.0"],
    [
      "una decisión no válida",
      { personas: [persona(1, { respuestas: [respuesta("INV-001", { decision: COMENTARIO })] })] },
      "personas.0.respuestas.0.decision",
    ],
    ["un formato distinto", { formato: 2 }, "formato"],
    ["una fecha que no es una fecha", { exportadoEn: COMENTARIO }, "exportadoEn"],
    [
      "una fecha más fina que el milisegundo",
      { exportadoEn: "2027-01-09T00:00:00.123456Z" },
      "exportadoEn",
    ],
    ["un usuario que no es entero positivo", { personas: [persona(0)] }, "personas.0.usuario"],
    [
      "una respuesta con un campo que falta",
      { personas: [persona(1, { respuestas: [{ funcionId: "INV-001" }] })] },
      "personas.0.respuestas.0.decision",
    ],
  ])(
    "el fichero de respuestas con %s: sale con 1 y nombra el campo, no el valor",
    async (_caso, extra, campo) => {
      const gente = [persona(1)];
      const { r, p } = await escribir(fichero(gente, extra), actuales(gente));
      const res = await conSinBase(["alfa", "--respuestas", r, "--personas", p]);
      expect(res.codigo).toBe(1);
      expect(res.err).toContain("El fichero --respuestas no cumple el formato:");
      expect(res.err).toContain(campo);
    },
  );

  it("el fichero de personas con un identificador repetido no vale", async () => {
    const gente = [persona(1)];
    const { r, p } = await escribir(fichero(gente), {
      formato: 1,
      personas: [
        { id: "1001", email: email(1) },
        { id: "1001", email: email(2) },
      ],
    });
    const res = await conSinBase(["alfa", "--respuestas", r, "--personas", p]);
    expect(res.codigo).toBe(1);
    expect(res.err).toContain("El fichero --personas no cumple el formato: personas.1.id");
  });

  it("el fichero de personas con un campo de más no vale", async () => {
    const gente = [persona(1)];
    const { r, p } = await escribir(fichero(gente), { formato: 1, personas: [], extra: true });
    const res = await conSinBase(["alfa", "--respuestas", r, "--personas", p]);
    expect(res.codigo).toBe(1);
    expect(res.err).toContain("El fichero --personas no cumple el formato");
  });

  it("sin DATABASE_URL, con todo lo demás bien, sale con 1 sin hacer nada", async () => {
    const gente = [persona(1)];
    const { r, p } = await escribir(fichero(gente), actuales(gente));
    const res = await ejecutarCon({}, ["alfa", "--respuestas", r, "--personas", p, "--aplicar"]);
    expect(res.codigo).toBe(1);
    expect(res.err).toContain("DATABASE_URL");
    expect(await foto()).toEqual(VACIA);
  });
});

describe("el ejecutable (catalogo-importar-cli.ts)", () => {
  it("funciona de punta a punta y devuelve su código de salida", async () => {
    // El catálogo es el que lleva la aplicación en `catalogo/`: se toma de él la clave, la versión y una función.
    const [clave, catalogo] = [...cargarCatalogos()][0] ?? [];
    if (!clave || !catalogo) throw new Error("La aplicación no lleva ningún catálogo");
    const gente = [
      persona(1, {
        respuestas: [
          respuesta(catalogo.funciones[0]?.id ?? "", {
            version: catalogo.version,
            comentario: COMENTARIO,
          }),
        ],
      }),
    ];
    const { r, p } = await escribir(fichero(gente, { aplicacion: clave }), actuales(gente));
    const base = join(import.meta.dirname, "..");
    const correr = (...args: string[]) =>
      spawnSync(
        process.execPath,
        ["--import", "tsx", "src/server/catalogo-importar-cli.ts", ...args],
        {
          cwd: base,
          env: { ...process.env, DATABASE_URL: bd.url },
          encoding: "utf8",
          timeout: 90_000,
        },
      );
    const ficherosArgs = ["--respuestas", r, "--personas", p];

    const sinOrden = correr();
    expect(sinOrden.status).toBe(2);
    expect(sinOrden.stderr).toContain("Uso: importar-catalogo");

    const simulada = correr(clave, ...ficherosArgs);
    expect(simulada.status).toBe(0);
    expect(simulada.stdout).toContain("no se ha escrito nada");
    expect(await foto()).toEqual(VACIA);

    const hecha = correr(clave, ...ficherosArgs, "--aplicar");
    expect(hecha.status).toBe(0);
    expect(hecha.stdout).toContain("personas importadas: 1");
    const f = await foto();
    expect(f.participantes.map((x) => [x.aplicacion, x.usuario_id])).toEqual([[clave, "1001"]]);
    expect(f.respuestas).toHaveLength(1);

    const repetida = correr(clave, ...ficherosArgs, "--aplicar");
    expect(repetida.status).toBe(0);
    expect(repetida.stdout).toContain("personas que ya estaban: 1");

    const otra = correr("otra-aplicacion", ...ficherosArgs);
    expect(otra.status).toBe(1);
    expect(await foto()).toEqual(f);
    for (const salida of [sinOrden, simulada, hecha, repetida, otra]) {
      sinDatos({ out: salida.stdout, err: salida.stderr });
    }
    // Cinco procesos de tsx, cada uno con su límite de 90 s: la prueba no depende del tiempo por defecto.
  }, 480_000);
});
