import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { adaptadorAnexosFs, ErrorAlmacenAnexos, limpiarTemporales } from "@dys/almacen-ficheros";
import { contratoAlmacenAnexos, flujoQueFalla } from "@dys/almacen-ficheros/contrato";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearAlmacenAnexos } from "../src/server/almacen-anexos/index.js";
import { claveAnexo } from "../src/shared/anexos.js";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, stat: vi.fn(real.stat) };
});

let base: string;
let raiz: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "anexos-fs-"));
  raiz = join(base, "raiz");
  await mkdir(raiz);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("adaptador de carpeta: contrato del puerto", () => {
  contratoAlmacenAnexos("fs", async () => {
    const dir = await mkdtemp(join(tmpdir(), "anexos-contrato-"));
    return {
      almacen: adaptadorAnexosFs(dir),
      limpiar: () => rm(dir, { recursive: true, force: true }),
    };
  });
});

describe("adaptador de carpeta", () => {
  it("escribe en ANEXOS/<id con 5 cifras>/ creando las carpetas que falten", async () => {
    await adaptadorAnexosFs(raiz).guardar(claveAnexo(42, "acta.pdf"), Readable.from(["x"]));
    expect(await readFile(join(raiz, "ANEXOS", "00042", "acta.pdf"), "utf8")).toBe("x");
  });

  it("un nombre con tildes queda en disco en NFC aunque llegue descompuesto", async () => {
    const descompuesto = "Informe an\u0303o\u0301.pdf";
    await adaptadorAnexosFs(raiz).guardar(claveAnexo(7, descompuesto), Readable.from(["x"]));
    const nombres = await readdir(join(raiz, "ANEXOS", "00007"));
    expect(nombres).toEqual([descompuesto.normalize("NFC")]);
    expect(nombres[0]).not.toBe(descompuesto);
  });

  describe("si no se puede mirar el fichero (permisos, red…), no cuenta como que no existe", () => {
    const CLAVE = "ANEXOS/00042/acta.pdf";
    const actual = () => readFile(join(raiz, CLAVE), "utf8");
    /** Falla al mirar el fichero a partir de la vez `desde`; la raíz se mira con normalidad. */
    const fallar = async (code: string, desde = 1) => {
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      let veces = 0;
      vi.mocked(stat).mockImplementation((async (ruta: string) => {
        if (String(ruta).endsWith("acta.pdf") && ++veces >= desde) {
          throw Object.assign(new Error("fallo del disco"), { code });
        }
        return real.stat(ruta);
      }) as typeof stat);
      return () => vi.mocked(stat).mockImplementation(real.stat as typeof stat);
    };

    it.each(["EACCES", "EPERM", "EIO", "EBUSY", "ESTALE"])(
      "%s: leer y preguntar si existe fallan, y guardar no pisa el que ya está",
      async (code) => {
        const a = adaptadorAnexosFs(raiz);
        await a.guardar(CLAVE, Readable.from(["bueno"]));
        const reparar = await fallar(code);
        const error = { causa: "error-lectura", cause: expect.objectContaining({ code }) };
        await expect(a.leer(CLAVE)).rejects.toMatchObject(error);
        await expect(a.existe(CLAVE)).rejects.toMatchObject(error);
        await expect(a.guardar(CLAVE, Readable.from(["otro"]))).rejects.toMatchObject(error);
        reparar();
        expect(await actual()).toBe("bueno");
        expect(await readdir(join(raiz, "ANEXOS", "00042"))).toEqual(["acta.pdf"]);
      },
    );

    it("si falla justo antes de poner el nombre final, no escribe ni deja el temporal", async () => {
      const reparar = await fallar("EIO", 2);
      await expect(
        adaptadorAnexosFs(raiz).guardar(CLAVE, Readable.from(["x"])),
      ).rejects.toMatchObject({ causa: "error-lectura" });
      reparar();
      expect(await readdir(join(raiz, "ANEXOS", "00042"))).toEqual([]);
    });

    it("un nombre que no cabe en el disco no existe: se sigue probando con los otros", async () => {
      const a = adaptadorAnexosFs(raiz);
      const reparar = await fallar("ENAMETOOLONG");
      expect(await a.existe(CLAVE)).toBe(false);
      await expect(a.leer(CLAVE)).rejects.toMatchObject({ causa: "no-existe" });
      reparar();
    });

    it("lo que de verdad no existe sigue sin existir, también bajo un fichero", async () => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["x"]));
      for (const clave of ["ANEXOS/00042/otra.pdf", `${CLAVE}/dentro.pdf`]) {
        expect(await a.existe(clave)).toBe(false);
        await expect(a.leer(clave)).rejects.toMatchObject({ causa: "no-existe" });
      }
    });
  });

  it("no deja temporales tras guardar, fallar ni superar el límite: solo los ficheros finales", async () => {
    const a = adaptadorAnexosFs(raiz);
    const dir = join(raiz, "ANEXOS", "00042");
    await a.guardar("ANEXOS/00042/ok.pdf", Readable.from(["x"]));
    await a.guardar("ANEXOS/00042/roto.pdf", flujoQueFalla(Buffer.from("m"))).catch(() => {});
    await a
      .guardar("ANEXOS/00042/grande.pdf", Readable.from(["123456"]), { maxBytes: 5 })
      .catch(() => {});
    expect(await readdir(dir)).toEqual(["ok.pdf"]);
  });

  it("mientras se escribe, el nombre final no existe (temporal y renombrado); al terminar, sí", async () => {
    const a = adaptadorAnexosFs(raiz);
    const clave = "ANEXOS/00042/lento.pdf";
    const entrada = new PassThrough();
    const guardado = a.guardar(clave, entrada);
    entrada.write("primera mitad");
    await new Promise((r) => setTimeout(r, 100));
    expect(await a.existe(clave)).toBe(false);
    const dir = join(raiz, "ANEXOS", "00042");
    const durante = await readdir(dir);
    expect(durante).toHaveLength(1);
    expect(durante[0]).not.toBe("lento.pdf");
    entrada.end("segunda mitad");
    expect(await guardado).toEqual({ bytes: 26 });
    expect(await readdir(dir)).toEqual(["lento.pdf"]);
    expect(await readFile(join(dir, "lento.pdf"), "utf8")).toBe("primera mitadsegunda mitad");
  });

  describe("recibir y confirmar o descartar", () => {
    const dir = () => join(raiz, "ANEXOS", "00042");
    const CLAVE = "ANEXOS/00042/lento.pdf";

    it("mientras está recibido hay un solo temporal oculto en la misma carpeta; confirmar lo renombra y descartar lo quita", async () => {
      const a = adaptadorAnexosFs(raiz);
      const recepcion = await a.recibir(CLAVE, Readable.from(["contenido"]));
      const durante = await readdir(dir());
      expect(durante).toHaveLength(1);
      expect(durante[0]).toMatch(/^\.[0-9a-f-]{36}\.tmp$/);
      expect(recepcion.bytes).toBe(9);
      await recepcion.confirmar();
      expect(await readdir(dir())).toEqual(["lento.pdf"]);
      expect(await readFile(join(dir(), "lento.pdf"), "utf8")).toBe("contenido");

      const otra = await a.recibir("ANEXOS/00042/otra.pdf", Readable.from(["x"]));
      expect(await readdir(dir())).toHaveLength(2);
      await otra.descartar();
      expect(await readdir(dir())).toEqual(["lento.pdf"]);
    });

    it("no deja temporal si recibir falla (corte, límite, falta de datos) ni si confirmar falla", async () => {
      const a = adaptadorAnexosFs(raiz);
      const parada = new PassThrough();
      parada.write("algo");
      await a
        .recibir("ANEXOS/00042/corta.pdf", flujoQueFalla(Buffer.from("m")), {})
        .catch(() => {});
      await a
        .recibir("ANEXOS/00042/grande.pdf", Readable.from(["123456"]), { maxBytes: 5 })
        .catch(() => {});
      await a.recibir("ANEXOS/00042/parada.pdf", parada, { sinDatosMs: 100 }).catch(() => {});
      expect(await readdir(dir())).toEqual([]);

      const ocupada = await a.recibir(CLAVE, Readable.from(["mio"]));
      await writeFile(join(dir(), "lento.pdf"), "de otro");
      await expect(ocupada.confirmar()).rejects.toMatchObject({ causa: "ya-existe" });
      expect(await readdir(dir())).toEqual(["lento.pdf"]);
      expect(await readFile(join(dir(), "lento.pdf"), "utf8")).toBe("de otro");
    });

    it("si el renombrado falla, error-escritura, sin temporal y sin tocar lo que hubiera", async () => {
      const a = adaptadorAnexosFs(raiz);
      const recepcion = await a.recibir(CLAVE, Readable.from(["x"]), { sobrescribir: true });
      // Una carpeta con el nombre final: renombrar un fichero encima falla en cualquier sistema.
      await mkdir(join(dir(), "lento.pdf"));
      await expect(recepcion.confirmar()).rejects.toMatchObject({ causa: "error-escritura" });
      expect(await readdir(dir())).toEqual(["lento.pdf"]);
      await expect(recepcion.descartar()).resolves.toBeUndefined();
    });
  });

  it("un nombre de 255 caracteres cabe aunque el temporal lleve su propio nombre", async () => {
    const nombre = `${"a".repeat(251)}.pdf`;
    const a = adaptadorAnexosFs(raiz);
    await a.guardar(`ANEXOS/00042/${nombre}`, Readable.from(["x"]));
    expect(await readdir(join(raiz, "ANEXOS", "00042"))).toEqual([nombre]);
  });

  it("la raíz inexistente falla con «raiz-inexistente» y no se crea", async () => {
    const falta = join(base, "no-montada");
    const a = adaptadorAnexosFs(falta);
    const causas: (string | undefined)[] = [];
    for (const operacion of [
      () => a.guardar("ANEXOS/00042/a.pdf", Readable.from(["x"])),
      () => a.leer("ANEXOS/00042/a.pdf"),
      () => a.existe("ANEXOS/00042/a.pdf"),
      () => a.borrar("ANEXOS/00042/a.pdf"),
    ]) {
      causas.push(
        await operacion().then(
          () => undefined,
          (e: unknown) => (e instanceof ErrorAlmacenAnexos ? e.causa : String(e)),
        ),
      );
    }
    expect(causas).toEqual(Array(4).fill("raiz-inexistente"));
    await expect(stat(falta)).rejects.toThrow();
  });

  it("una raíz que es un fichero cuenta como inexistente", async () => {
    const fichero = join(base, "fichero");
    await writeFile(fichero, "x");
    await expect(
      adaptadorAnexosFs(fichero).guardar("ANEXOS/00042/a.pdf", Readable.from(["x"])),
    ).rejects.toMatchObject({ causa: "raiz-inexistente" });
  });

  it("una clave que es una carpeta no cuenta como anexo", async () => {
    await mkdir(join(raiz, "ANEXOS", "00042"), { recursive: true });
    const a = adaptadorAnexosFs(raiz);
    expect(await a.existe("ANEXOS/00042")).toBe(false);
    await expect(a.leer("ANEXOS/00042")).rejects.toMatchObject({ causa: "no-existe" });
  });

  it("un intento de salir de la raíz no escribe fuera de ella", async () => {
    await adaptadorAnexosFs(raiz)
      .guardar("ANEXOS/../../fuera.pdf", Readable.from(["x"]))
      .catch(() => {});
    expect(await readdir(base)).toEqual(["raiz"]);
  });
});

describe("enlaces dentro de la carpeta", () => {
  const CLAVE = "ANEXOS/00042/acta.pdf";
  const rechazo = { causa: "clave-invalida" };

  /** Ninguna operación pasa por el enlace, y lo que hay al otro lado queda como estaba. */
  async function comprobarRechazo(fuera: string) {
    const a = adaptadorAnexosFs(raiz);
    await expect(a.leer(CLAVE)).rejects.toMatchObject(rechazo);
    await expect(a.existe(CLAVE)).rejects.toMatchObject(rechazo);
    await expect(a.borrar(CLAVE)).rejects.toMatchObject(rechazo);
    for (const sobrescribir of [false, true]) {
      await expect(
        a.guardar(CLAVE, Readable.from(["otro"]), { sobrescribir }),
      ).rejects.toMatchObject(rechazo);
    }
    expect(await readdir(fuera)).toEqual(["acta.pdf"]);
    expect(await readFile(join(fuera, "acta.pdf"), "utf8")).toBe("ajeno");
  }

  let fuera: string;
  beforeEach(async () => {
    fuera = join(base, "fuera");
    await mkdir(fuera);
    await writeFile(join(fuera, "acta.pdf"), "ajeno");
    await mkdir(join(raiz, "ANEXOS"));
  });

  it("una carpeta que es un enlace se rechaza", async () => {
    await symlink(fuera, join(raiz, "ANEXOS", "00042"), "junction");
    await comprobarRechazo(fuera);
  });

  // En Windows, enlazar un fichero exige un permiso especial.
  it.skipIf(process.platform === "win32")("un fichero que es un enlace se rechaza", async () => {
    await mkdir(join(raiz, "ANEXOS", "00042"));
    await symlink(join(fuera, "acta.pdf"), join(raiz, "ANEXOS", "00042", "acta.pdf"));
    await comprobarRechazo(fuera);
  });

  it("la raíz sí puede ser un enlace: la elige quien instala", async () => {
    const enlazada = join(base, "enlazada");
    await symlink(raiz, enlazada, "junction");
    const a = adaptadorAnexosFs(enlazada);
    await a.guardar(CLAVE, Readable.from(["x"]));
    expect(await a.existe(CLAVE)).toBe(true);
    await a.borrar(CLAVE);
    expect(await a.existe(CLAVE)).toBe(false);
  });
});

describe("limpiarTemporales", () => {
  const PROPIO = ".0b7c1f0e-3c1d-4b52-9a57-1f2e3d4c5b6a.tmp";
  const DIA = 24 * 60 * 60 * 1000;
  const ahora = new Date("2026-06-15T12:00:00Z");
  /** Un fichero de `antiguedad` milisegundos. */
  const dejar = async (dir: string, nombre: string, antiguedad: number) => {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, nombre), "x");
    const fecha = new Date(ahora.getTime() - antiguedad);
    await utimes(join(dir, nombre), fecha, fecha);
  };

  it("borra los propios con más de un día, a cualquier profundidad, y nada más", async () => {
    const dir = join(raiz, "ANEXOS", "00042");
    const enCurso = ".1b7c1f0e-3c1d-4b52-9a57-1f2e3d4c5b6a.tmp";
    const ajenos = ["informe.tmp", ".notas.tmp", `copia${PROPIO}`, "acta.pdf"];
    await dejar(raiz, PROPIO, DIA + 1000);
    await dejar(dir, PROPIO, DIA + 1000);
    await dejar(dir, enCurso, DIA - 1000);
    for (const nombre of ajenos) await dejar(dir, nombre, 90 * DIA);
    expect(await limpiarTemporales(raiz, ahora)).toEqual({ borrados: 2, fallidos: 0 });
    expect((await readdir(dir)).sort()).toEqual([enCurso, ...ajenos].sort());
    expect(await readdir(raiz)).toEqual(["ANEXOS"]);
  });

  it("no entra en los enlaces", async () => {
    const fuera = join(base, "fuera");
    await dejar(fuera, PROPIO, 90 * DIA);
    await symlink(fuera, join(raiz, "enlace"), "junction");
    expect(await limpiarTemporales(raiz, ahora)).toEqual({ borrados: 0, fallidos: 0 });
    expect(await readdir(fuera)).toEqual([PROPIO]);
  });

  it("lo que no se puede mirar se cuenta como fallido, sin lanzar", async () => {
    expect(await limpiarTemporales(join(base, "no-montada"), ahora)).toEqual({
      borrados: 0,
      fallidos: 1,
    });
  });
});

describe("crearAlmacenAnexos (configuración)", () => {
  it("sin configuración no hay almacén", () => {
    expect(crearAlmacenAnexos(undefined)).toBeUndefined();
  });

  it("con `fs` crea el adaptador de carpeta sobre la raíz configurada", async () => {
    const almacen = crearAlmacenAnexos({ almacen: "fs", raiz, maxBytes: 1000 });
    await almacen?.almacen.guardar("ANEXOS/00001/a.pdf", Readable.from(["x"]));
    expect(await readFile(join(raiz, "ANEXOS", "00001", "a.pdf"), "utf8")).toBe("x");
    expect(almacen?.maxBytes).toBe(1000);
  });
});
