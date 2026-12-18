import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adaptadorEntregaCarpeta } from "../src/server/entrega-e2e/carpeta.js";

// Deja pasar todo a `node:fs/promises` salvo `rename`, que un test puede hacer fallar.
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return { ...original, rename: vi.fn(original.rename) };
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

  it("si el renombrado falla no aparece el fichero final, se retira el temporal y se lanza", async () => {
    vi.mocked(fsp.rename).mockRejectedValueOnce(new Error("fallo simulado"));
    await expect(
      adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" }),
    ).rejects.toThrow("fallo simulado");
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("el temporal es «<nombre>.tmp» en la misma carpeta mientras se escribe", async () => {
    let visto: string[] = [];
    vi.mocked(fsp.rename).mockImplementationOnce(async (origen, destino) => {
      visto = await readdir(carpeta);
      const original = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      return original.rename(origen, destino);
    });
    await adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "{}" });
    expect(visto).toEqual(["a.json.tmp"]);
  });

  it("es idempotente: mismo nombre y mismos bytes termina bien y no cambia nada", async () => {
    const puerto = adaptadorEntregaCarpeta(carpeta);
    await puerto.entregar({ nombre: "a.json", contenido: JSON_EXACTO });
    await expect(
      puerto.entregar({ nombre: "a.json", contenido: JSON_EXACTO }),
    ).resolves.toBeUndefined();
    expect(await readdir(carpeta)).toEqual(["a.json"]);
    expect((await readFile(join(carpeta, "a.json"))).toString("utf8")).toBe(JSON_EXACTO);
  });

  it("con el mismo nombre y otros bytes falla y deja el fichero intacto", async () => {
    await writeFile(join(carpeta, "a.json"), "original");
    await expect(
      adaptadorEntregaCarpeta(carpeta).entregar({ nombre: "a.json", contenido: "otro" }),
    ).rejects.toThrow("ya existe en la carpeta de entrada de E2E con otros bytes");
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
    ).rejects.toThrow("La carpeta de entrada de E2E no existe");
    expect(await readdir(base)).toEqual(["entrada"]);
  });
});
