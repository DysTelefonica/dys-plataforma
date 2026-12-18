import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adaptadorEntregaCarpeta } from "../src/server/entrega-e2e/carpeta.js";

// Deja pasar todo a `node:fs/promises` salvo `open`, que un test puede hacer fallar a mitad de la escritura.
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return { ...original, open: vi.fn(original.open) };
});

const fsp = await import("node:fs/promises");

const JSON_EXACTO = '{"título":"Año \\"nuevo\\" \\\\ ñandú","ñ":"á é í ó ú"}\n';

let base: string;
let carpeta: string;

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), "entrega-e2e-"));
  carpeta = join(base, "entrada");
  await mkdir(carpeta);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe("adaptador de carpeta del puerto de entrega a E2E", () => {
  it("escribe el texto exacto en UTF-8 sin BOM y sin salto de línea añadido", async () => {
    await adaptadorEntregaCarpeta(carpeta).entregar({
      nombre: "1_1_20261218120000.json",
      contenido: JSON_EXACTO,
    });
    const bytes = await readFile(join(carpeta, "1_1_20261218120000.json"));
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect([...bytes.subarray(0, 2)]).toEqual([0x7b, 0x22]);
    expect(bytes.equals(Buffer.from(JSON_EXACTO, "utf8"))).toBe(true);
    expect(bytes.toString("utf8")).toBe(JSON_EXACTO);
  });

  it("no añade salto de línea si el texto no lo trae", async () => {
    await adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" });
    expect((await readFile(join(carpeta, "a.json"))).toString("utf8")).toBe("{}");
  });

  it("no deja temporales tras entregar: solo el fichero final", async () => {
    await adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" });
    expect(await readdir(carpeta)).toEqual(["a.json"]);
  });

  it("escribe directo al nombre final: nunca crea «<nombre>.tmp» ni usa el que ya hubiera", async () => {
    await writeFile(join(carpeta, "a.json.tmp"), "ajeno");
    let visto: string[] = [];
    const original = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(fsp.open).mockImplementationOnce(
      async (...args: Parameters<typeof original.open>) => {
        const fichero = await original.open(...args);
        const escribir = fichero.writeFile.bind(fichero);
        fichero.writeFile = (async (...datos: Parameters<typeof escribir>) => {
          visto = await readdir(carpeta);
          return escribir(...datos);
        }) as typeof fichero.writeFile;
        return fichero;
      },
    );
    await adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" });
    expect(visto).toEqual(["a.json", "a.json.tmp"]);
    expect((await readdir(carpeta)).sort()).toEqual(["a.json", "a.json.tmp"]);
    expect(await readFile(join(carpeta, "a.json.tmp"), "utf8")).toBe("ajeno");
    expect(await readFile(join(carpeta, "a.json"), "utf8")).toBe("{}");
  });

  it("si la escritura falla a medias se borra el fichero que se creó y se lanza", async () => {
    const original = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(fsp.open).mockImplementationOnce(
      async (...args: Parameters<typeof original.open>) => {
        const fichero = await original.open(...args);
        fichero.writeFile = (async (datos: string | Uint8Array) => {
          await fichero.write(datos as Uint8Array, 0, 1);
          throw new Error("fallo simulado");
        }) as typeof fichero.writeFile;
        return fichero;
      },
    );
    await expect(
      adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" }),
    ).rejects.toMatchObject({
      causa: "escritura-parcial",
      cause: expect.objectContaining({ message: "fallo simulado" }),
    });
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("es idempotente: mismo nombre y mismos bytes termina bien y no cambia nada", async () => {
    const puerto = adaptadorEntregaCarpeta(carpeta);
    await puerto.entregar({ nombre: "a.json", contenido: JSON_EXACTO });
    const fijada = new Date("2026-01-01T00:00:00Z");
    await utimes(join(carpeta, "a.json"), fijada, fijada);
    await expect(
      puerto.entregar({ nombre: "a.json", contenido: JSON_EXACTO }),
    ).resolves.toBeUndefined();
    expect(await readdir(carpeta)).toEqual(["a.json"]);
    expect((await readFile(join(carpeta, "a.json"))).toString("utf8")).toBe(JSON_EXACTO);
    expect((await stat(join(carpeta, "a.json"))).mtime).toEqual(fijada);
  });

  it("con el mismo nombre y otros bytes falla y deja el fichero intacto", async () => {
    await writeFile(join(carpeta, "a.json"), "original");
    await expect(
      adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "otro" }),
    ).rejects.toMatchObject({
      causa: "fichero-distinto",
      message: expect.stringContaining("ya existe en la carpeta de entrada de E2E con otros bytes"),
    });
    expect(await readFile(join(carpeta, "a.json"), "utf8")).toBe("original");
    expect(await readdir(carpeta)).toEqual(["a.json"]);
  });

  it.each([
    "../fuera.json",
    "sub/a.json",
    "sub\\a.json",
    "..\\a.json",
    "a..b.json",
    "..json",
    "/abs.json",
    "C:\\a.json",
    ".oculto.json",
    "a.txt",
    "a.json.tmp",
    "a.json\0",
    "",
    "a b.json",
  ])("rechaza el nombre no válido %j sin escribir nada", async (nombre) => {
    await expect(
      adaptadorEntregaCarpeta(carpeta).entregar({ nombre, contenido: "{}" }),
    ).rejects.toThrow("Nombre de fichero no válido para E2E");
    expect(await readdir(carpeta)).toEqual([]);
    expect(await readdir(base)).toEqual(["entrada"]);
  });

  it("si la carpeta no existe falla y no la crea", async () => {
    const inexistente = join(base, "no-existe");
    await expect(
      adaptadorEntregaCarpeta(inexistente).entregar({ nombre: "a.json", contenido: "{}" }),
    ).rejects.toMatchObject({
      causa: "carpeta-inexistente",
      message:
        "La carpeta de entrada de E2E no existe, no está montada o no es una carpeta; no se crea.",
    });
    expect(await readdir(base)).toEqual(["entrada"]);
  });

  it("si la ruta es un fichero y no una carpeta falla con el mismo mensaje", async () => {
    await writeFile(join(base, "fichero"), "x");
    await expect(
      adaptadorEntregaCarpeta(join(base, "fichero")).entregar({
        nombre: "a.json",
        contenido: "{}",
      }),
    ).rejects.toThrow("no existe, no está montada o no es una carpeta");
  });
});
