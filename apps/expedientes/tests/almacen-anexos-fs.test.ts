import { once } from "node:events";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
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
import { contratoAlmacenAnexos, flujoQueFalla, leerTodo } from "@dys/almacen-ficheros/contrato";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearAlmacenAnexos } from "../src/server/almacen-anexos/index.js";
import { claveAnexo } from "../src/shared/anexos.js";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    stat: vi.fn(real.stat),
    lstat: vi.fn(real.lstat),
    open: vi.fn(real.open),
    readdir: vi.fn(real.readdir),
  };
});

let base: string;
let raiz: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "anexos-fs-"));
  raiz = join(base, "raiz");
  await mkdir(raiz);
});

afterEach(async () => {
  vi.mocked(lstat).mockReset();
  vi.mocked(open).mockReset();
  vi.mocked(readdir).mockReset();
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
      vi.mocked(open).mockImplementation((async (ruta: string, ...resto: never[]) => {
        if (String(ruta).endsWith("acta.pdf")) {
          throw Object.assign(new Error("fallo del disco"), { code });
        }
        return real.open(ruta, ...resto);
      }) as typeof open);
      return () => {
        vi.mocked(stat).mockImplementation(real.stat as typeof stat);
        vi.mocked(open).mockImplementation(real.open as typeof open);
      };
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

    it("si se abre pero falla la primera lectura (bloqueado por otro), lo dice y cierra el fichero", async () => {
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["bueno"]));
      // Abierto solo para escribir: se abre y se mira bien, pero leerlo falla.
      const fichero = await real.open(join(raiz, CLAVE), "a");
      vi.mocked(open).mockResolvedValueOnce(fichero);
      await expect(a.leer(CLAVE)).rejects.toMatchObject({
        causa: "error-lectura",
        cause: expect.any(Error),
      });
      expect(fichero.fd).toBe(-1);
      expect((await leerTodo((await a.leer(CLAVE)).flujo)).toString()).toBe("bueno");
    });

    it("si falla después, antes de que nadie lo consuma, no tira el proceso y lo sabe quien lo consuma", async () => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["bueno"]));
      const { flujo } = await a.leer(CLAVE);
      flujo.destroy(new Error("red caída"));
      await new Promise((seguir) => setTimeout(seguir, 50));
      await expect(leerTodo(flujo)).rejects.toThrow("red caída");
    });

    it("si desaparece antes de la primera lectura, es «no-existe» y no deja nada abierto", async () => {
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["bueno"]));
      const fichero = await real.open(join(raiz, CLAVE));
      vi.spyOn(fichero, "read").mockRejectedValue(
        Object.assign(new Error("ya no está"), { code: "ENOENT" }),
      );
      vi.mocked(open).mockResolvedValueOnce(fichero);
      await expect(a.leer(CLAVE)).rejects.toMatchObject({ causa: "no-existe" });
      expect(fichero.fd).toBe(-1);
    });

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

  describe("al guardar, rechaza los nombres que el adaptador o Windows no admiten", () => {
    const TEMPORAL_AJENO = ".0b7c1f0e-3c1d-4b52-9a57-1f2e3d4c5b6a.tmp";
    const dir = () => join(raiz, "ANEXOS", "00042");

    it.each([
      `ANEXOS/00042/${TEMPORAL_AJENO}`,
      "ANEXOS/00042/nul.txt",
      "ANEXOS/00042/NUL",
      "ANEXOS/00042/Con.pdf",
      "ANEXOS/00042/aux",
      "ANEXOS/00042/prn.a.b",
      "ANEXOS/00042/com1",
      "ANEXOS/00042/COM9.txt",
      "ANEXOS/00042/lpt1.pdf",
      "ANEXOS/00042/Lpt9",
      "ANEXOS/00042/nul .txt",
      "ANEXOS/00042/com3  .txt",
      "ANEXOS/nul/a.pdf",
      "aux/00042/a.pdf",
    ])("%s: guardar y recibir fallan con «clave-invalida» y no dejan nada", async (clave) => {
      const a = adaptadorAnexosFs(raiz);
      await expect(a.guardar(clave, Readable.from(["x"]))).rejects.toMatchObject({
        causa: "clave-invalida",
      });
      await expect(a.recibir(clave, Readable.from(["x"]))).rejects.toMatchObject({
        causa: "clave-invalida",
      });
      expect(await readdir(raiz)).toEqual([]);
    });

    it.each([
      "contrato.pdf",
      "console.txt",
      "nulo.pdf",
      "com10.txt",
      "com0.txt",
      "a.nul",
      "x.com1",
      `a${TEMPORAL_AJENO}`,
      TEMPORAL_AJENO.toUpperCase(),
    ])("%s: se guarda con normalidad", async (nombre) => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(`ANEXOS/00042/${nombre}`, Readable.from(["x"]));
      expect(await readdir(dir())).toEqual([nombre]);
    });

    // En Windows, un fichero llamado así no se puede crear en la carpeta.
    it.skipIf(process.platform === "win32")(
      "lo que ya está guardado con esos nombres se sigue pudiendo leer, mirar y borrar",
      async () => {
        const a = adaptadorAnexosFs(raiz);
        await mkdir(dir(), { recursive: true });
        const claves = [`ANEXOS/00042/${TEMPORAL_AJENO}`, "ANEXOS/00042/nul.txt"];
        for (const clave of claves) {
          await writeFile(join(raiz, clave), "heredado");
          expect(await a.existe(clave)).toBe(true);
          const leido = await a.leer(clave);
          expect(leido.bytes).toBe(8);
          expect((await leerTodo(leido.flujo)).toString()).toBe("heredado");
          await a.borrar(clave);
          expect(await a.existe(clave)).toBe(false);
        }
      },
    );
  });

  describe("leer abre el fichero una sola vez y de él saca el tamaño", () => {
    const CLAVE = "ANEXOS/00042/acta.pdf";
    const actual = () => vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    const abiertos = () => Promise.all(vi.mocked(open).mock.results.map((r) => r.value));

    it("el tamaño es el del fichero abierto, no el de otra mirada previa", async () => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["12345"]));
      const real = await actual();
      vi.mocked(stat).mockImplementation((async (ruta: string) => {
        const info = await real.stat(ruta);
        return String(ruta).endsWith("acta.pdf") ? Object.assign(info, { size: 999 }) : info;
      }) as typeof stat);
      try {
        const leido = await a.leer(CLAVE);
        expect(leido.bytes).toBe(5);
        expect((await leerTodo(leido.flujo)).toString()).toBe("12345");
      } finally {
        vi.mocked(stat).mockImplementation(real.stat as typeof stat);
      }
    });

    it("si el consumidor destruye el flujo, el fichero se cierra", async () => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["contenido"]));
      const { flujo } = await a.leer(CLAVE);
      flujo.destroy();
      await once(flujo, "close");
      const manejadores = await abiertos();
      expect(manejadores).toHaveLength(1);
      expect(manejadores[0].fd).toBe(-1);
    });

    it("si el flujo se lee entero, el fichero también se cierra", async () => {
      const a = adaptadorAnexosFs(raiz);
      await a.guardar(CLAVE, Readable.from(["contenido"]));
      const { flujo } = await a.leer(CLAVE);
      await leerTodo(flujo);
      if (!flujo.closed) await once(flujo, "close");
      expect((await abiertos()).map((h) => h.fd)).toEqual([-1]);
    });

    it("lo que no es un fichero falla con «no-existe» y no deja nada abierto", async () => {
      await mkdir(join(raiz, "ANEXOS", "00042", "acta.pdf"), { recursive: true });
      await expect(adaptadorAnexosFs(raiz).leer(CLAVE)).rejects.toMatchObject({
        causa: "no-existe",
      });
      expect((await abiertos()).map((h) => h.fd)).toEqual([-1]);
    });

    // Aunque entre mirar y abrir el fichero se cambie por un enlace, no se sigue.
    it.skipIf(process.platform === "win32")(
      "no sigue un enlace aunque la mirada previa no lo viera",
      async () => {
        const fuera = join(base, "fuera");
        await mkdir(fuera);
        await writeFile(join(fuera, "acta.pdf"), "ajeno");
        await mkdir(join(raiz, "ANEXOS", "00042"), { recursive: true });
        await symlink(join(fuera, "acta.pdf"), join(raiz, "ANEXOS", "00042", "acta.pdf"));
        const real = await actual();
        vi.mocked(lstat).mockImplementation((async (ruta: string) =>
          String(ruta).endsWith("acta.pdf") ? real.stat(ruta) : real.lstat(ruta)) as typeof lstat);
        await expect(adaptadorAnexosFs(raiz).leer(CLAVE)).rejects.toMatchObject({
          causa: "clave-invalida",
        });
        expect(await readFile(join(fuera, "acta.pdf"), "utf8")).toBe("ajeno");
      },
    );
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

  // Entre listar la carpeta y mirar el fichero, el nombre puede pasar a ser otra cosa: se decide por lo que es ahora.
  it.skipIf(process.platform === "win32")(
    "no sigue enlaces ni toca lo que no es un fichero normal, aunque el listado lo diera por fichero",
    async () => {
      const fuera = join(base, "fuera");
      await dejar(fuera, "viejo.pdf", 90 * DIA);
      await symlink(join(fuera, "viejo.pdf"), join(raiz, PROPIO));
      const carpeta = ".2b7c1f0e-3c1d-4b52-9a57-1f2e3d4c5b6a.tmp";
      await mkdir(join(raiz, carpeta));
      const vieja = new Date(ahora.getTime() - 90 * DIA);
      await utimes(join(raiz, carpeta), vieja, vieja);
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      vi.mocked(readdir).mockImplementationOnce((async (...args: Parameters<typeof readdir>) =>
        ((await real.readdir(...args)) as unknown as { name: string }[]).map((e) => ({
          name: e.name,
          isDirectory: () => false,
          isFile: () => true,
        }))) as never);
      expect(await limpiarTemporales(raiz, ahora)).toEqual({ borrados: 0, fallidos: 0 });
      expect((await readdir(raiz)).sort()).toEqual([carpeta, PROPIO].sort());
      expect(await readdir(fuera)).toEqual(["viejo.pdf"]);
    },
  );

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
