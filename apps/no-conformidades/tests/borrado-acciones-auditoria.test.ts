import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { adaptadorAnexosFs, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { copiarFichero } from "../src/server/fichero-auditoria.js";

/* La copia del fichero de un documento de una tarea que se borra a la carpeta de su NC de auditoría. */

const DE_NC = ["2026_Interna", "NC01"];
const DE_TAREA = [...DE_NC, "AR01"];

let base: string;
let raiz: string;
let almacen: PuertoAlmacenAnexos;
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "nc-borrado-auditoria-"));
});
beforeEach(async () => {
  raiz = await mkdtemp(join(base, "caso-"));
  almacen = adaptadorAnexosFs(raiz);
  await mkdir(join(raiz, ...DE_TAREA), { recursive: true });
  await writeFile(join(raiz, ...DE_TAREA, "AR01_01.PDF"), "contenido");
});
afterAll(async () => {
  await rm(base, { recursive: true });
});

/** Los nombres que ha dado por copiados, y el que devuelve. */
const copiar = async (nombre = "AR01_01.PDF", con = almacen) => {
  const copiados: string[] = [];
  const origen = { nombre, subcarpeta: DE_TAREA };
  const nuevo = await copiarFichero(con, 7, origen, DE_NC, (copiado) => copiados.push(copiado));
  return { nuevo, copiados };
};
const enNc = async () =>
  (await readdir(join(raiz, ...DE_NC))).filter((n) => n !== "AR01").toSorted();
const contenido = (...ruta: string[]) => readFile(join(raiz, ...ruta), "utf8");

it("lo copia entero con el nombre que tendría en la carpeta de la NC, y el original se queda", async () => {
  expect(await copiar()).toEqual({ nuevo: "NC01_w7.PDF", copiados: ["NC01_w7.PDF"] });
  expect(await contenido(...DE_NC, "NC01_w7.PDF")).toBe("contenido");
  expect(await contenido(...DE_TAREA, "AR01_01.PDF")).toBe("contenido");
  await writeFile(join(raiz, ...DE_TAREA, "sin extension"), "");
  expect((await copiar("sin extension")).nuevo).toBe("NC01_w7");
  expect(await enNc()).toEqual(["NC01_w7", "NC01_w7.PDF"]);
});

it("si ese nombre está cogido, no lo sustituye: lleva detrás un número", async () => {
  await writeFile(join(raiz, ...DE_NC, "NC01_w7.PDF"), "de otro");
  expect(await copiar()).toEqual({ nuevo: "NC01_w7_2.PDF", copiados: ["NC01_w7_2.PDF"] });
  expect((await copiar()).nuevo).toBe("NC01_w7_3.PDF");
  expect(await contenido(...DE_NC, "NC01_w7.PDF")).toBe("de otro");
  expect(await contenido(...DE_NC, "NC01_w7_2.PDF")).toBe("contenido");
});

it.each(["AR01_02.pdf", "../NC01_01.pdf", "..\\NC01_01.pdf"])(
  "si %s no está o lleva una carpeta, no hay nada que copiar",
  async (nombre) => {
    await writeFile(join(raiz, ...DE_NC, "NC01_01.pdf"), "de la NC");
    expect(await copiar(nombre)).toEqual({ nuevo: undefined, copiados: [] });
    expect(await enNc()).toEqual(["NC01_01.pdf"]);
  },
);

it("si no llega entero, falla después de decir su nombre, para que se pueda quitar", async () => {
  const cortado: PuertoAlmacenAnexos = {
    ...almacen,
    guardar: (clave) => almacen.guardar(clave, Readable.from(["cont"])),
  };
  const copiados: string[] = [];
  const origen = { nombre: "AR01_01.PDF", subcarpeta: DE_TAREA };
  await expect(
    copiarFichero(cortado, 7, origen, DE_NC, (copiado) => copiados.push(copiado)),
  ).rejects.toMatchObject({ causa: "error-escritura" });
  expect(copiados).toEqual(["NC01_w7.PDF"]);
});

it("si el original no se puede abrir, falla sin parar el servidor y sin dejar nada", async () => {
  const cerrado: PuertoAlmacenAnexos = {
    ...almacen,
    leer: async () => {
      const flujo = new Readable({ read: () => undefined });
      flujo.destroy(new Error("ocupado"));
      return { flujo, bytes: 9 };
    },
  };
  await expect(copiar(undefined, cerrado)).rejects.toMatchObject({ causa: "error-escritura" });
  expect(await enNc()).toEqual([]);
});
