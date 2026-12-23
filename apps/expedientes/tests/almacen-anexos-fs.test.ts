import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adaptadorAnexosFs } from "../src/server/almacen-anexos/fs.js";
import { crearAlmacenAnexos } from "../src/server/almacen-anexos/index.js";
import { ErrorAlmacenAnexos } from "../src/server/almacen-anexos/puerto.js";
import { claveAnexo } from "../src/shared/anexos.js";
import { contratoAlmacenAnexos, flujoQueFalla } from "./almacen-anexos-contrato.js";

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
