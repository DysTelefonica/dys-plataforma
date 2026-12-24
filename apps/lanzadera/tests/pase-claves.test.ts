import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearVerificadorPase, NINGUN_PERMISO } from "@dys/identidad";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ClavesPase, cargarClaves } from "../src/server/pase-claves.js";

const LIMITE = { timeout: 60_000 };

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(join(tmpdir(), "claves-"));
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

const orden = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "tsx", "src/server/claves-pase.ts", ...args], {
    env: { ...process.env, PASE_CLAVES: carpeta },
    encoding: "utf8",
  });
const leer = (nombre: string) => JSON.parse(readFileSync(join(carpeta, nombre), "utf8"));
const contenido = () =>
  readdirSync(carpeta)
    .sort()
    .map((n) => [n, readFileSync(join(carpeta, n), "utf8")]);
const kids = () => leer("jwks.json").keys.map((k: { kid: string }) => k.kid);

const firmar = ({ kid, privada }: ClavesPase) => {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({
    ...{ v: 1, iss: "lanzadera", aud: "expedientes", iat, exp: iat + 60, jti: "x", sub: "1" },
    ...{ correo: "a@ejemplo.invalid", usuario_red: null, nombre: "a", admin_general: false },
    permisos: NINGUN_PERMISO,
  })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid })
    .sign(privada);
};
const acepta = async (pase: string) =>
  (await crearVerificadorPase({ jwks: leer("jwks.json"), aud: "expedientes" }).verificar(pase)).ok;

describe("claves-pase", () => {
  it(
    "crea la primera clave, solo enseña su identificador y la segunda vez se niega",
    LIMITE,
    async () => {
      const r = orden();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const firma = leer("firma.json");
      expect(r.stdout.trim()).toBe(`claves-pase: hecho. Clave ${firma.kid}`);
      expect(readdirSync(carpeta).sort()).toEqual(["firma.json", "jwks.json"]);
      expect(leer("jwks.json").keys).toEqual([
        ...[
          {
            kty: "EC",
            crv: "P-256",
            x: firma.x,
            y: firma.y,
            kid: firma.kid,
            alg: "ES256",
            use: "sig",
          },
        ],
      ]);
      // Windows no tiene estos permisos: allí los pone el instalador.
      if (process.platform !== "win32") {
        expect(statSync(join(carpeta, "firma.json")).mode & 0o777).toBe(0o600);
      }
      expect(await acepta(await firmar(await cargarClaves(carpeta)))).toBe(true);

      const antes = contenido();
      const otra = orden();
      expect(otra.status).toBe(1);
      expect(otra.stderr).toContain("Ya hay una clave");
      expect(otra.stdout).toBe("");
      expect(contenido()).toEqual(antes);
    },
  );

  it("al rotar, en ningún paso se rechaza un pase recién firmado", LIMITE, async () => {
    orden();
    const vieja = await cargarClaves(carpeta);
    const paseViejo = await firmar(vieja);

    expect(orden("--preparar").status).toBe(0);
    expect((await cargarClaves(carpeta)).kid).toBe(vieja.kid);
    const nueva = leer("firma-siguiente.json").kid;
    expect(kids()).toEqual([vieja.kid, nueva]);
    expect(await acepta(paseViejo)).toBe(true);

    expect(orden("--activar").status).toBe(0);
    const activa = await cargarClaves(carpeta);
    expect(activa.kid).toBe(nueva);
    expect(kids()).toEqual([vieja.kid, nueva]);
    expect(await acepta(paseViejo)).toBe(true);
    expect(await acepta(await firmar(activa))).toBe(true);

    expect(orden("--retirar").status).toBe(0);
    expect(kids()).toEqual([nueva]);
    expect(await acepta(paseViejo)).toBe(false);
    expect(await acepta(await firmar(activa))).toBe(true);
    expect(readdirSync(carpeta).sort()).toEqual(["firma.json", "jwks.json"]);
  });

  it("fuera de orden se niega y no cambia nada", LIMITE, () => {
    for (const paso of ["--preparar", "--activar", "--retirar", "--otra"]) {
      expect(orden(paso).status).toBe(1);
    }
    expect(readdirSync(carpeta)).toEqual([]);
    orden();
    orden("--preparar");
    const antes = contenido();
    for (const paso of ["--preparar", "--retirar"]) expect(orden(paso).status).toBe(1);
    expect(contenido()).toEqual(antes);
  });
});

describe("al arrancar", () => {
  const rechazo = async () => {
    const error = await cargarClaves(carpeta).then(
      () => null,
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(Error);
    return error?.message ?? "";
  };

  it(
    "rechaza una clave que falta, ilegible, ajena, de otro par o de otra curva, sin enseñarla",
    LIMITE,
    async () => {
      expect(await rechazo()).toContain("firma.json");
      orden();
      const buena = leer("firma.json");
      const poner = (datos: string) => writeFileSync(join(carpeta, "firma.json"), datos);

      poner(`{"d":"${buena.d}"`);
      expect(await rechazo()).not.toContain(buena.d);

      poner(JSON.stringify({ ...buena, kid: "otra" }));
      expect(await rechazo()).toContain("jwks.json");

      const ajena = await exportJWK(
        (await generateKeyPair("ES256", { extractable: true })).privateKey,
      );
      poner(JSON.stringify({ ...ajena, kid: buena.kid }));
      expect(await rechazo()).not.toContain(ajena.d);

      const curva = await exportJWK(
        (await generateKeyPair("ES384", { extractable: true })).privateKey,
      );
      poner(JSON.stringify({ ...curva, kid: buena.kid }));
      expect(await rechazo()).not.toContain(curva.d);

      const { d: _d, ...publica } = buena;
      poner(JSON.stringify(publica));
      await rechazo();
    },
  );
});
