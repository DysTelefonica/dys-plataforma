import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { crearInstaladorWindows } from "../src/cli/dys/instalador-windows.js";
import { almacenEnMemoria, correr, crearLanzadera } from "./dys-ayudas.js";

/*
 * El Path de usuario en el registro de Windows de verdad: solo en Windows, en una clave de prueba al azar bajo
 * HKCU\Software (nunca `HKCU\Environment`) y una carpeta temporal; todo se borra al terminar.
 */

const clave = `Software\\dys-prueba-${randomBytes(6).toString("hex")}`;
const raiz = mkdtempSync(join(tmpdir(), "dys-instalar-win-"));
const carpeta = join(raiz, "Programs", "dys");
const instalador = crearInstaladorWindows({ carpeta, clave });

const reg = (...args: string[]) =>
  execFileSync("reg.exe", args, { encoding: "utf8", windowsHide: true });
const ponerEnElRegistro = (nombre: string, tipo: string, valor: string) =>
  reg("add", `HKCU\\${clave}`, "/v", nombre, "/t", tipo, "/d", valor, "/f");
/** Lo que hay de verdad en el registro, sin expandir: el tipo y el texto. */
function leerDelRegistro(nombre: string): { tipo: string; valor: string } | undefined {
  let salida: string;
  try {
    salida = reg("query", `HKCU\\${clave}`, "/v", nombre);
  } catch {
    return undefined;
  }
  const m = new RegExp(`^\\s+${nombre}\\s+(REG_\\w+)(?:\\s{4}(.*))?$`, "m").exec(salida);
  return m ? { tipo: m[1] as string, valor: m[2] ?? "" } : undefined;
}

describe.skipIf(process.platform !== "win32")(
  "el Path de usuario en el registro de Windows",
  () => {
    afterAll(() => {
      try {
        reg("delete", `HKCU\\${clave}`, "/f");
      } catch {
        // Ya no estaba.
      }
      rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });

    it("sin valor Path no hay nada que leer, y al escribir se crea de tipo String", async () => {
      expect(clave.startsWith("Software\\dys-prueba-")).toBe(true);
      expect(await instalador.leerPath()).toBeUndefined();
      await instalador.escribirPath({ valor: "C:\\uno;C:\\dos", tipo: "String" });
      expect(await instalador.leerPath()).toEqual({ valor: "C:\\uno;C:\\dos", tipo: "String" });
      expect(leerDelRegistro("Path")).toEqual({ tipo: "REG_SZ", valor: "C:\\uno;C:\\dos" });
    }, 60_000);

    it("conserva el tipo y las %VARIABLES% sin expandir, y no toca los otros valores de la clave", async () => {
      ponerEnElRegistro("Otro", "REG_SZ", "no me toques");
      ponerEnElRegistro("Path", "REG_EXPAND_SZ", "%USERPROFILE%\\bin;%SystemRoot%\\system32;");
      const leido = await instalador.leerPath();
      expect(leido).toEqual({
        valor: "%USERPROFILE%\\bin;%SystemRoot%\\system32;",
        tipo: "ExpandString",
      });
      await instalador.escribirPath({ valor: `${leido?.valor}C:\\ñandú`, tipo: "ExpandString" });
      expect(leerDelRegistro("Path")).toEqual({
        tipo: "REG_EXPAND_SZ",
        valor: "%USERPROFILE%\\bin;%SystemRoot%\\system32;C:\\ñandú",
      });
      expect((await instalador.leerPath())?.valor).toBe(
        "%USERPROFILE%\\bin;%SystemRoot%\\system32;C:\\ñandú",
      );
      expect(leerDelRegistro("Otro")).toEqual({ tipo: "REG_SZ", valor: "no me toques" });
    }, 60_000);

    it("un valor vacío se lee y se escribe vacío", async () => {
      await instalador.escribirPath({ valor: "", tipo: "String" });
      expect(await instalador.leerPath()).toEqual({ valor: "", tipo: "String" });
    }, 60_000);

    it("un valor que no es texto no se lee, y no se escribe sobre él", async () => {
      ponerEnElRegistro("Path", "REG_DWORD", "7");
      await expect(instalador.leerPath()).rejects.toThrow(/Path/);
      expect(leerDelRegistro("Path")?.tipo).toBe("REG_DWORD");
    }, 60_000);

    it("instalar y desinstalar de punta a punta: la carpeta, el Path y nada más", async () => {
      ponerEnElRegistro("Path", "REG_EXPAND_SZ", "%USERPROFILE%\\bin;C:\\otro");
      const programa = join(raiz, "descargado", "dys.cjs");
      mkdirSync(join(raiz, "descargado"));
      writeFileSync(programa, "// dys de prueba\n");
      const opciones = { instalador, programa, almacen: almacenEnMemoria() };
      const dos = [
        await correr(["instalar"], crearLanzadera(), opciones),
        await correr(["instalar"], crearLanzadera(), opciones),
      ];
      expect(dos.map((r) => r.codigo)).toEqual([0, 0]);
      expect(readdirSync(carpeta).sort()).toEqual(["dys", "dys.cjs", "dys.cmd"]);
      expect(leerDelRegistro("Path")).toEqual({
        tipo: "REG_EXPAND_SZ",
        valor: `%USERPROFILE%\\bin;C:\\otro;${carpeta}`,
      });
      const quita = await correr(["desinstalar"], crearLanzadera(), opciones);
      expect(quita.codigo).toBe(0);
      expect(leerDelRegistro("Path")).toEqual({
        tipo: "REG_EXPAND_SZ",
        valor: "%USERPROFILE%\\bin;C:\\otro",
      });
      expect(() => readdirSync(carpeta)).toThrow();
    }, 120_000);
  },
);

describe("fuera de Windows", () => {
  it("el instalador dice con claridad que no puede", async () => {
    const otro = crearInstaladorWindows({ carpeta, clave, plataforma: "linux" });
    for (const accion of [
      () => otro.leerPath(),
      () => otro.escribirPath({ valor: "x", tipo: "String" }),
    ]) {
      const e = (await accion().then(
        () => undefined,
        (x: unknown) => x,
      )) as Error;
      expect(e.message).toContain("no es Windows");
    }
  });
});
