import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { crearAlmacenWindows } from "../src/cli/dys/almacen-windows.js";

/*
 * El almacén de credenciales de Windows de verdad: solo en Windows, con un nombre al azar y un token inventado, y
 * se borra al terminar.
 */

const nombre = `dys-prueba-${randomBytes(6).toString("hex")}`;
const token = `dys_${randomBytes(32).toString("base64url")}`;
const almacen = crearAlmacenWindows({ objetivo: nombre });

describe.skipIf(process.platform !== "win32")("el almacén de credenciales de Windows", () => {
  afterAll(async () => {
    await almacen.quitar();
  });

  it("guarda, lee, sobrescribe y quita una credencial, sin dejar nada tras de sí", async () => {
    expect(await almacen.leer()).toBeUndefined();
    await almacen.guardar({ direccion: "https://lanzadera.example", token });
    expect(await almacen.leer()).toEqual({ direccion: "https://lanzadera.example", token });

    // Los caracteres que no son ASCII viajan como UTF-8, también bajo PowerShell 5.1.
    const otro = `dys_${randomBytes(32).toString("base64url")}`;
    await almacen.guardar({ direccion: "https://ñandú.example", token: otro });
    expect(await almacen.leer()).toEqual({ direccion: "https://ñandú.example", token: otro });

    expect(await almacen.quitar()).toBe(true);
    expect(await almacen.leer()).toBeUndefined();
    expect(await almacen.quitar()).toBe(false);
  }, 60_000);

  it("el almacén de otro nombre no se toca", async () => {
    const vecino = crearAlmacenWindows({ objetivo: `${nombre}-vecino` });
    await vecino.guardar({ direccion: "https://lanzadera.example", token });
    try {
      expect(await almacen.leer()).toBeUndefined();
      expect(await almacen.quitar()).toBe(false);
      expect(await vecino.leer()).toEqual({ direccion: "https://lanzadera.example", token });
    } finally {
      await vecino.quitar();
    }
  }, 60_000);
});

describe("fuera de Windows", () => {
  it("dice con claridad que no puede y no guarda el token en ningún fichero", async () => {
    const otro = crearAlmacenWindows({ objetivo: nombre, plataforma: "linux" });
    for (const accion of [
      () => otro.leer(),
      () => otro.guardar({ direccion: "https://lanzadera.example", token }),
      () => otro.quitar(),
    ]) {
      const e = (await accion().then(
        () => undefined,
        (x: unknown) => x,
      )) as Error;
      expect(e.message).toContain("no es Windows");
      expect(e.message).not.toContain(token);
    }
  });
});
