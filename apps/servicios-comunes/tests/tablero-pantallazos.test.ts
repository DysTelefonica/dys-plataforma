import { adaptadorAnexosFs, ErrorAlmacenAnexos } from "@dys/almacen-ficheros";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { PANTALLAZO_MAX_BYTES } from "../src/shared/tablero.js";
import {
  bloquePng,
  COMENTARIO,
  exifConGps,
  JFIF,
  jpeg,
  nucleoJpeg,
  pixelesPng,
  png,
} from "./imagenes-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  JPEG,
  PNG,
  type Quien,
  vaciar,
} from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
async function arrancar(opciones: Parameters<typeof crearBanco>[1] = {}) {
  ({ banco: b, cerrar } = await crearBanco(bd, opciones));
  a = atajos(b);
}
beforeEach(async () => {
  await vaciar(bd.db);
  await arrancar();
});
afterEach(async () => {
  await cerrar();
});

const subir = (quien: Quien, id: number, cuerpo: Buffer = PNG, tipo = "image/png") =>
  b.pedir(quien, "POST", `/api/tareas/${id}/pantallazos`, cuerpo, {
    cabeceras: { "content-type": tipo },
  });

const filas = async () =>
  (
    await sql<{
      ronda: number | null;
    }>`SELECT ronda FROM desarrollo.pantallazos ORDER BY id`.execute(bd.db)
  ).rows;

/** Nada guardado: ni filas ni ficheros. */
async function sinNada() {
  expect(await filas()).toEqual([]);
  expect(await b.ficheros()).toEqual([]);
}

describe("subida y lectura", () => {
  it("un PNG se guarda en el almacén, la base lleva solo la clave y se lee con sus cabeceras", async () => {
    const id = await a.alta();
    const res = await subir("alfa", id);
    expect(res.statusCode).toBe(201);
    const { id: pid } = res.json();
    expect(await b.ficheros()).toHaveLength(1);

    const detalle = await a.detalle(id, "alfa");
    expect(detalle.numPantallazos).toBe(1);
    expect(detalle.pantallazos).toMatchObject([
      { id: pid, ronda: null, tipo: "image/png", bytes: PNG.length },
    ]);
    expect(JSON.stringify(detalle)).not.toContain("desarrollo/");

    const lectura = await b.pedir("alfa2", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    expect(lectura.statusCode).toBe(200);
    expect(lectura.headers["content-type"]).toBe("image/png");
    expect(lectura.headers["x-content-type-options"]).toBe("nosniff");
    expect(lectura.headers["cache-control"]).toBe("private, no-store");
    expect(lectura.rawPayload.equals(PNG)).toBe(true);
    // El historial lo recoge sin ningún nombre ni texto del fichero.
    expect(detalle.movimientos.at(-1)).toMatchObject({
      tipo: "pantallazo",
      ronda: null,
      texto: "",
    });
  });

  it("un JPEG también, y el tipo guardado es el del contenido", async () => {
    const id = await a.alta();
    const { id: pid } = (await subir("admin", id, JPEG, "image/jpeg")).json();
    const lectura = await b.pedir("admin", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    expect(lectura.headers["content-type"]).toBe("image/jpeg");
    expect(lectura.rawPayload.equals(JPEG)).toBe(true);
  });

  it("de la propuesta en cualquier columna abierta, y de la ronda en curso en prueba", async () => {
    const rondas: Record<string, (number | null)[]> = {};
    for (const columna of [
      "backlog",
      "planificada",
      "desarrollo",
      "prueba",
      "rechazada",
    ] as const) {
      const id = await a.en(columna);
      expect((await subir("alfa", id)).statusCode, columna).toBe(201);
      rondas[columna] = (await a.detalle(id)).pantallazos.map(
        (p: { ronda: number | null }) => p.ronda,
      );
    }
    expect(rondas).toEqual({
      backlog: [null],
      planificada: [null],
      desarrollo: [null],
      prueba: [1],
      rechazada: [null],
    });
  });

  it("en la segunda ronda de prueba, los pantallazos son de la ronda 2 y los de la 1 no cambian", async () => {
    const id = await a.en("prueba");
    await subir("alfa", id);
    await a.ficha(id, { resultado: "rechazada", probado: "Probado.", mal: "Falla." });
    await a.issue(id, 101);
    await a.pr(id, 201);
    await a.aPrueba(id);
    await subir("alfa", id, JPEG, "image/jpeg");
    expect((await a.detalle(id)).pantallazos).toMatchObject([
      { ronda: 1, tipo: "image/png" },
      { ronda: 2, tipo: "image/jpeg" },
    ]);
  });

  it("aprobada y descartada no admiten ninguno: 409 sin guardar nada", async () => {
    const aprobada = await a.en("aprobada");
    const descartada = await a.alta();
    await b.pedir("admin", "POST", `/api/tareas/${descartada}/descartar`, {
      motivo: "No procede.",
    });
    for (const id of [aprobada, descartada]) {
      const res = await subir("alfa", id);
      expect(res.statusCode).toBe(409);
    }
    await sinNada();
  });
});

describe("metadatos y estructura", () => {
  const sucioPng = () =>
    png({
      antes: [bloquePng("tEXt", Buffer.from("Author\0Persona Prueba01", "latin1"))],
      cola: Buffer.from("<html>página</html>"),
    });
  const sucioJpeg = () =>
    jpeg({ cabecera: [JFIF, exifConGps(), COMENTARIO], cola: Buffer.from("<html>página</html>") });

  it("se guarda, se cuenta y se sirve la imagen ya limpia, con los mismos píxeles", async () => {
    const id = await a.alta();
    const original = sucioPng();
    const { id: pid } = (await subir("alfa", id, original)).json();
    const lectura = await b.pedir("alfa2", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    expect(lectura.rawPayload.equals(PNG)).toBe(true);
    expect(pixelesPng(lectura.rawPayload).equals(pixelesPng(original))).toBe(true);
    expect(lectura.headers["content-length"]).toBe(String(PNG.length));
    expect((await a.detalle(id, "alfa")).pantallazos[0].bytes).toBe(PNG.length);
    expect(PNG.length).toBeLessThan(original.length);
  });

  it("un JPEG con GPS, comentario y datos tras el final se guarda sin ellos", async () => {
    const id = await a.alta();
    const original = sucioJpeg();
    const { id: pid } = (await subir("alfa", id, original, "image/jpeg")).json();
    const lectura = await b.pedir("alfa", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    expect(lectura.rawPayload.equals(JPEG)).toBe(true);
    expect(nucleoJpeg(lectura.rawPayload).equals(nucleoJpeg(original))).toBe(true);
    expect((await a.detalle(id, "alfa")).pantallazos[0].bytes).toBe(JPEG.length);
  });

  it("un JPEG girado conserva solo su orientación", async () => {
    const id = await a.alta();
    const { id: pid } = (
      await subir("alfa", id, jpeg({ cabecera: [JFIF, exifConGps(6)] }), "image/jpeg")
    ).json();
    const lectura = await b.pedir("alfa", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    expect(lectura.rawPayload.includes(Buffer.from("Exif\0\0"))).toBe(true);
    expect(lectura.rawPayload.includes(Buffer.from([0x88, 0x25]))).toBe(false);
    expect(lectura.rawPayload.includes(Buffer.from([0x25, 0x88]))).toBe(false);
  });

  it("una imagen con la estructura rota es 415 con un mensaje claro y no se guarda nada", async () => {
    const id = await a.alta();
    const truncado = sucioPng().subarray(0, 40);
    const res = await subir("alfa", id, truncado);
    expect(res.statusCode).toBe(415);
    expect(res.json().error).toMatch(/^El pantallazo PNG está dañado y no se puede guardar: .+\.$/);
    const roto = await subir("alfa", id, sucioJpeg().subarray(0, 60), "image/jpeg");
    expect(roto.statusCode).toBe(415);
    expect(roto.json().error).toMatch(/^El pantallazo JPEG está dañado/);
    await sinNada();
    expect((await a.detalle(id)).numPantallazos).toBe(0);
  });

  it("el tipo declarado se compara sin distinguir mayúsculas", async () => {
    const id = await a.alta();
    expect((await subir("alfa", id, PNG, "IMAGE/PNG")).statusCode).toBe(201);
    expect((await subir("alfa", id, JPEG, "Image/Jpeg; charset=binary")).statusCode).toBe(201);
    expect((await subir("alfa", id, PNG, "IMAGE/GIF")).statusCode).toBe(415);
  });
});

describe("límites", () => {
  it("10 en la propuesta y 10 más en cada ronda de prueba", async () => {
    const id = await a.en("prueba");
    // Los de la propuesta se suben antes de pasar a prueba; aquí, en la ronda 1.
    for (let i = 0; i < 10; i++) expect((await subir("alfa", id)).statusCode).toBe(201);
    const undecimo = await subir("alfa", id);
    expect(undecimo.statusCode).toBe(409);
    expect(undecimo.json().error).toContain("10");
    expect(await b.ficheros()).toHaveLength(10);

    // La ronda 2 tiene su propio cupo.
    await a.ficha(id, { resultado: "rechazada", probado: "Probado.", mal: "Falla." });
    // Rechazada: sube a la propuesta, que aún tiene sus 10 libres.
    for (let i = 0; i < 10; i++) expect((await subir("alfa", id)).statusCode).toBe(201);
    expect((await subir("alfa", id)).statusCode).toBe(409);
    await a.issue(id, 101);
    await a.pr(id, 201);
    await a.aPrueba(id);
    expect((await subir("alfa", id)).statusCode).toBe(201);
    expect((await a.detalle(id)).numPantallazos).toBe(21);
  });

  it("varias subidas a la vez no pasan del límite", async () => {
    const id = await a.alta();
    const respuestas = await Promise.all(Array.from({ length: 14 }, () => subir("alfa", id)));
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(estados.filter((e) => e === 201)).toHaveLength(10);
    expect(estados.filter((e) => e === 409)).toHaveLength(4);
    expect(await filas()).toHaveLength(10);
    expect(await b.ficheros()).toHaveLength(10);
  });

  it("más de 5 MB es 413 y no queda nada; justo 5 MB sí se guarda", async () => {
    const id = await a.alta();
    const grande = Buffer.concat([PNG, Buffer.alloc(PANTALLAZO_MAX_BYTES - PNG.length + 1)]);
    const res = await subir("alfa", id, grande);
    expect(res.statusCode).toBe(413);
    await sinNada();
    const justo = Buffer.concat([PNG, Buffer.alloc(PANTALLAZO_MAX_BYTES - PNG.length)]);
    expect((await subir("alfa", id, justo)).statusCode).toBe(201);
  });

  it.each([
    ["un PNG que se declara JPEG", PNG, "image/jpeg"],
    ["un JPEG que se declara PNG", JPEG, "image/png"],
    ["un texto que se declara PNG", Buffer.from("no soy una imagen"), "image/png"],
    ["un HTML que se declara JPEG", Buffer.from("<script>alert(1)</script>"), "image/jpeg"],
    ["una imagen con otro tipo declarado", PNG, "image/gif"],
    ["una imagen declarada como texto", PNG, "text/plain"],
  ])("rechaza %s con 415 y no guarda nada", async (_caso, cuerpo, tipo) => {
    const id = await a.alta();
    const res = await subir("alfa", id, cuerpo, tipo);
    expect(res.statusCode).toBe(415);
    await sinNada();
  });

  it("un cuerpo vacío es 400", async () => {
    const id = await a.alta();
    expect((await subir("alfa", id, Buffer.alloc(0))).statusCode).toBe(400);
    await sinNada();
  });
});

describe("aislamiento y papeles", () => {
  it("otra aplicación: 404 al subir y al leer; sin papel, 403", async () => {
    const id = await a.alta();
    const { id: pid } = (await subir("alfa", id)).json();
    expect((await subir("beta", id)).statusCode).toBe(404);
    expect((await b.pedir("beta", "GET", `/api/tareas/${id}/pantallazos/${pid}`)).statusCode).toBe(
      404,
    );
    for (const quien of ["sinPapel", "sinAcceso", "otroPermiso"] as const) {
      expect((await subir(quien, id)).statusCode).toBe(403);
      expect((await b.pedir(quien, "GET", `/api/tareas/${id}/pantallazos/${pid}`)).statusCode).toBe(
        403,
      );
    }
    expect(await filas()).toHaveLength(1);
    expect(await b.ficheros()).toHaveLength(1);
  });

  it("un pantallazo de otra tarea de la misma aplicación o inexistente es 404", async () => {
    const uno = await a.alta();
    const dos = await a.alta();
    const { id: pid } = (await subir("alfa", uno)).json();
    for (const ruta of [
      `/api/tareas/${dos}/pantallazos/${pid}`,
      `/api/tareas/${uno}/pantallazos/99999`,
      `/api/tareas/${uno}/pantallazos/abc`,
    ]) {
      expect((await b.pedir("alfa", "GET", ruta)).statusCode).toBe(404);
    }
  });

  it("si el fichero no se puede leer, la lectura es 502 con su texto", async () => {
    await cerrar();
    await arrancar({
      almacen: {
        ...adaptadorAnexosFs("sin-usar"),
        guardar: async () => ({ bytes: 1 }),
        leer: () => Promise.reject(new ErrorAlmacenAnexos("error-lectura", "fallo simulado")),
      },
    });
    const id = await a.alta();
    const { id: pid } = (await subir("alfa", id)).json();
    const res = await b.pedir("alfa", "GET", `/api/tareas/${id}/pantallazos/${pid}`);
    const error = "No se ha podido leer el pantallazo. Inténtalo más tarde.";
    expect([res.statusCode, res.json()]).toEqual([502, { error }]);
  });

  it("si el fichero ya no está en el almacén, la lectura es 404", async () => {
    const id = await a.alta();
    const { id: pid } = (await subir("alfa", id)).json();
    const clave = (
      await sql<{ clave: string }>`SELECT clave FROM desarrollo.pantallazos`.execute(bd.db)
    ).rows[0]?.clave as string;
    await adaptadorAnexosFs(b.raiz).borrar(clave);
    expect((await b.pedir("alfa", "GET", `/api/tareas/${id}/pantallazos/${pid}`)).statusCode).toBe(
      404,
    );
  });
});

describe("sin huérfanos", () => {
  it("si el almacén falla al guardar, no queda ninguna fila", async () => {
    await cerrar();
    const real = adaptadorAnexosFs((await import("node:os")).tmpdir());
    await arrancar({
      almacen: {
        ...real,
        guardar: async () => {
          throw new ErrorAlmacenAnexos("error-escritura", "fallo simulado");
        },
      },
    });
    const id = await a.alta();
    expect((await subir("alfa", id)).statusCode).toBe(500);
    expect(await filas()).toEqual([]);
    expect((await a.detalle(id)).movimientos).toHaveLength(1);
  });

  it("si el almacén no tiene su carpeta, 503 y nada guardado", async () => {
    await cerrar();
    await arrancar({ almacen: adaptadorAnexosFs("Z:/carpeta/que/no/existe") });
    const id = await a.alta();
    expect((await subir("alfa", id)).statusCode).toBe(503);
    expect(await filas()).toEqual([]);
  });

  it("si la base falla después de guardar el fichero, el fichero se retira", async () => {
    const id = await a.alta();
    await sql`
      CREATE FUNCTION desarrollo.fallar_pantallazo() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.tipo = 'pantallazo' THEN RAISE EXCEPTION 'fallo simulado'; END IF; RETURN NEW; END $$`.execute(
      bd.db,
    );
    await sql`CREATE TRIGGER fallar BEFORE INSERT ON desarrollo.movimientos
      FOR EACH ROW EXECUTE FUNCTION desarrollo.fallar_pantallazo()`.execute(bd.db);
    try {
      const res = await subir("alfa", id);
      expect(res.statusCode).toBe(500);
      await sinNada();
    } finally {
      await sql`DROP TRIGGER fallar ON desarrollo.movimientos`.execute(bd.db);
      await sql`DROP FUNCTION desarrollo.fallar_pantallazo()`.execute(bd.db);
    }
    expect((await subir("alfa", id)).statusCode).toBe(201);
  });
});
