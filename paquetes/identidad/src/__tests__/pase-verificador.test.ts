import { exportJWK, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { AUD_SERVICIOS_COMUNES } from "../pase-esquema.js";
import { crearVerificadorPase, type NotaPase } from "../pase-verificador.js";
import { NINGUN_PERMISO } from "../permisos.js";
import {
  AHORA,
  type Claves,
  claimsComunes,
  claimsNegocio,
  crearClaves,
  firmar,
  firmarHs256ConClavePublica,
  firmarSinAlgoritmo,
  manipular,
  PERMISOS_TECNICO,
  SEG,
  SUPLANTACION_VER,
} from "./pase-ayudas.js";

async function nuevo(aud = "expedientes") {
  const claves = await crearClaves();
  const notas: NotaPase[] = [];
  const verificador = crearVerificadorPase({
    jwks: claves.jwks,
    aud,
    ahora: () => AHORA,
    alAnotar: (nota) => notas.push(nota),
  });
  return { claves, verificador, notas };
}

async function rechazado(
  token: (claves: Claves) => string | Promise<string>,
  motivo: string,
  aud = "expedientes",
) {
  const { claves, verificador, notas } = await nuevo(aud);
  const resultado = await verificador.verificar(await token(claves));
  expect(resultado).toEqual({ ok: false, motivo });
  expect(notas).toEqual([{ motivo }]);
}

describe("pase válido", () => {
  it("negocio: sub como número y los siete permisos", async () => {
    const { claves, verificador, notas } = await nuevo();
    const r = await verificador.verificar(await firmar(claves, claimsNegocio()));
    expect(r).toEqual({
      ok: true,
      pase: {
        jti: "jti-1",
        iat: SEG,
        exp: SEG + 60,
        aud: "expedientes",
        sub: 42,
        correo: "persona@example.invalid",
        usuario_red: null,
        nombre: "Persona de prueba",
        admin_general: false,
        permisos: PERMISOS_TECNICO,
      },
    });
    expect(notas).toEqual([]);
  });

  it("servicios-comunes: permisos_por_aplicacion convertido a siete booleanos por clave", async () => {
    const { claves, verificador } = await nuevo(AUD_SERVICIOS_COMUNES);
    const r = await verificador.verificar(await firmar(claves, claimsComunes()));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pase.permisos).toBeUndefined();
    expect(r.pase.permisos_por_aplicacion).toEqual(
      new Map([
        ["expedientes", PERMISOS_TECNICO],
        ["gestion-calidad", NINGUN_PERMISO],
      ]),
    );
  });

  it("suplantación: el actor como número y el modo", async () => {
    const { claves, verificador } = await nuevo();
    const r = await verificador.verificar(
      await firmar(claves, claimsNegocio({ suplantacion: SUPLANTACION_VER })),
    );
    expect(r.ok && r.pase.suplantacion).toEqual({
      actor_id_lanzadera: 7,
      actor_nombre: "Admin de prueba",
      modo: "ver",
    });
  });

  it("claim desconocido con v = 1: se acepta y se anota solo su nombre", async () => {
    const { claves, verificador, notas } = await nuevo();
    const r = await verificador.verificar(
      await firmar(claves, claimsNegocio({ nuevo_claim: "VALOR-CONFIDENCIAL" })),
    );
    expect(r.ok).toBe(true);
    expect(notas).toEqual([{ motivo: "claims_desconocidos", claimsDesconocidos: ["nuevo_claim"] }]);
    expect(JSON.stringify(notas)).not.toContain("VALOR-CONFIDENCIAL");
  });

  it("claim desconocido: el nombre se acota a 64 caracteres, sin control, y la lista a 20", async () => {
    const { claves, verificador, notas } = await nuevo();
    const extra: Record<string, unknown> = { "con\nsalto\u0000": 1, ["x".repeat(500)]: 2 };
    for (let i = 0; i < 30; i++) extra[`otro_${i}`] = i;
    await verificador.verificar(await firmar(claves, claimsNegocio(extra)));
    const nombres = notas[0]?.claimsDesconocidos ?? [];
    expect(nombres).toHaveLength(20);
    expect(nombres[0]).toBe("con?salto?");
    expect(nombres[1]).toBe("x".repeat(64));
    // biome-ignore lint/suspicious/noControlCharactersInRegex: se comprueba justo eso
    expect(nombres.every((n) => n.length <= 64 && !/[\u0000-\u001f\u007f]/.test(n))).toBe(true);
  });

  it("márgenes de 5 s: caducado hace 3 s e iat 5 s en el futuro valen", async () => {
    const { claves, verificador } = await nuevo();
    const caducado = await firmar(claves, claimsNegocio({ iat: SEG - 63, exp: SEG - 3 }));
    expect((await verificador.verificar(caducado)).ok).toBe(true);
    const futuro = await firmar(claves, claimsNegocio({ iat: SEG + 5, exp: SEG + 65 }));
    expect((await verificador.verificar(futuro)).ok).toBe(true);
  });

  it("usa la hora real si no se inyecta ahora", async () => {
    const claves = await crearClaves();
    const verificador = crearVerificadorPase({ jwks: claves.jwks, aud: "expedientes" });
    const ahora = Math.floor(Date.now() / 1000);
    const r = await verificador.verificar(
      await firmar(claves, claimsNegocio({ iat: ahora, exp: ahora + 60 })),
    );
    expect(r.ok).toBe(true);
  });

  it("acepta un JWKS con varias claves y elige por kid", async () => {
    const a = await crearClaves("a");
    const b = await crearClaves("b");
    const verificador = crearVerificadorPase({
      jwks: { keys: [a.publica, b.publica] },
      aud: "expedientes",
      ahora: () => AHORA,
    });
    expect((await verificador.verificar(await firmar(b, claimsNegocio()))).ok).toBe(true);
    // Firmado con la clave de a pero declarando el kid de b.
    expect((await verificador.verificar(await firmar(a, claimsNegocio(), { kid: "b" }))).ok).toBe(
      false,
    );
  });
});

describe("cabecera y firma", () => {
  it("alg none", () => rechazado((_) => firmarSinAlgoritmo(claimsNegocio()), "alg_no_permitido"));

  it("HS256 firmado con la clave pública", () =>
    rechazado((c) => firmarHs256ConClavePublica(c, claimsNegocio()), "alg_no_permitido"));

  it("kid desconocido", () =>
    rechazado((c) => firmar(c, claimsNegocio(), { kid: "otra" }), "kid_desconocido"));

  it("kid ausente", () =>
    rechazado((c) => firmar(c, claimsNegocio(), { kid: undefined }), "kid_desconocido"));

  it("firmado con otra clave que el JWKS declara con ese kid", async () => {
    const intruso = await crearClaves("clave-1");
    await rechazado(() => firmar(intruso, claimsNegocio()), "firma_invalida");
  });

  it("cuerpo manipulado conservando la firma", () =>
    rechazado(
      async (c) => manipular(await firmar(c, claimsNegocio()), { admin_general: true }),
      "firma_invalida",
    ));

  it.each([
    ["jku", "https://ejemplo.invalid/jwks.json"],
    ["x5u", "https://ejemplo.invalid/cert"],
    ["x5c", ["MIIB"]],
    ["jwk", { kty: "EC", crv: "P-256", x: "a", y: "b" }],
    ["crit", ["exp"]],
  ])("cabecera con %s", (nombre, valor) =>
    rechazado((c) => firmar(c, claimsNegocio(), { [nombre]: valor }), "cabecera_prohibida"),
  );

  it.each([undefined, "jwt", "JOSE", "at+jwt"])("typ %j distinto de JWT", (typ) =>
    rechazado((c) => firmar(c, claimsNegocio(), { typ }), "typ_invalido"),
  );

  it("otro algoritmo asimétrico en la cabecera", () =>
    rechazado((c) => firmar(c, claimsNegocio(), { alg: "ES384" }), "alg_no_permitido"));

  it.each(["", "abc", "a.b", "a.b.c.d", "a b.c.d", "e30.e30"])("pase mal formado %j", (token) =>
    rechazado(() => token, "pase_malformado"),
  );

  it("un valor que no es texto", async () => {
    const { verificador } = await nuevo();
    expect(await verificador.verificar(undefined as never)).toEqual({
      ok: false,
      motivo: "pase_malformado",
    });
  });

  it("cabecera que no es JSON", () => rechazado(() => "e30x.e30.AAAA", "pase_malformado"));
});

describe("claims y tiempo", () => {
  it("otra aud", () =>
    rechazado((c) => firmar(c, claimsNegocio({ aud: "otra-app" })), "claim_invalido:aud"));

  it("aud en lista", () =>
    rechazado((c) => firmar(c, claimsNegocio({ aud: ["expedientes"] })), "claim_invalido:aud"));

  it("pase de servicios-comunes presentado a una aplicación de negocio", () =>
    rechazado((c) => firmar(c, claimsComunes()), "claim_invalido:aud"));

  it("iss distinto", () =>
    rechazado((c) => firmar(c, claimsNegocio({ iss: "otro" })), "claim_invalido:iss"));

  it("pase caducado", () =>
    rechazado((c) => firmar(c, claimsNegocio({ iat: SEG - 120, exp: SEG - 60 })), "caducado"));

  it("versión desconocida", () =>
    rechazado((c) => firmar(c, claimsNegocio({ v: 2 })), "version_desconocida"));

  it("exp - iat de 61 s", () =>
    rechazado((c) => firmar(c, claimsNegocio({ exp: SEG + 61 })), "claim_invalido:exp"));

  it.each([0, -1])("exp <= iat (exp = iat %s s): claim_invalido:exp", (delta) =>
    rechazado((c) => firmar(c, claimsNegocio({ exp: SEG + delta })), "claim_invalido:exp"),
  );

  it("__proto__ en el cuerpo no concede permisos", () =>
    rechazado((c) => {
      const { permisos: _permisos, ...resto } = claimsNegocio();
      const cuerpo = {
        ...resto,
        ...JSON.parse(`{"__proto__":{"permisos":${JSON.stringify(PERMISOS_TECNICO)}}}`),
      };
      return firmar(c, cuerpo);
    }, "claim_invalido:permisos"));

  it.each([
    ["suplantacion", "ver"],
    ["suplantacion", null],
    ["permisos", null],
    ["correo", null],
  ])("claim conocido con tipo erróneo: %s = %j", (nombre, valor) =>
    rechazado((c) => firmar(c, claimsNegocio({ [nombre]: valor })), `claim_invalido:${nombre}`),
  );

  it.each(["es256", "ES256 "])("alg %j en la cabecera", (alg) =>
    rechazado((c) => firmar(c, claimsNegocio(), { alg }), "alg_no_permitido"),
  );

  it("iat 6 s en el futuro", () =>
    rechazado((c) => firmar(c, claimsNegocio({ iat: SEG + 6, exp: SEG + 66 })), "iat_futuro"));

  it.each([
    "v",
    "iss",
    "aud",
    "iat",
    "exp",
    "jti",
    "sub",
    "correo",
    "usuario_red",
    "nombre",
    "admin_general",
    "permisos",
  ])("falta el claim obligatorio %s", async (clave) => {
    const { claves, verificador } = await nuevo();
    const { [clave]: _, ...resto } = claimsNegocio();
    const r = await verificador.verificar(await firmar(claves, resto));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.motivo).toBe(clave === "v" ? "version_desconocida" : `claim_invalido:${clave}`);
    }
  });

  it("falta permisos_por_aplicacion en servicios-comunes", async () => {
    const { permisos_por_aplicacion: _, ...resto } = claimsComunes();
    await rechazado(
      (c) => firmar(c, resto),
      "claim_invalido:permisos_por_aplicacion",
      AUD_SERVICIOS_COMUNES,
    );
  });

  it.each(["abc", "0", "01", 42, null])("sub %j", (sub) =>
    rechazado((c) => firmar(c, claimsNegocio({ sub })), "claim_invalido:sub"),
  );

  it("nombre de permiso fuera del enum, repetido, idAplicacion o clave repetidos", async () => {
    const entrada = { idAplicacion: 1, clave: "expedientes", permisos: ["EsUsuarioTecnico"] };
    const casos = [
      [{ ...entrada, permisos: ["Root"] }],
      [{ ...entrada, permisos: ["EsUsuarioTecnico", "EsUsuarioTecnico"] }],
      [entrada, { ...entrada, clave: "otra" }],
      [entrada, { ...entrada, idAplicacion: 2 }],
    ];
    for (const lista of casos) {
      await rechazado(
        (c) => firmar(c, claimsComunes({ permisos_por_aplicacion: lista })),
        "claim_invalido:permisos_por_aplicacion",
        AUD_SERVICIOS_COMUNES,
      );
    }
  });

  it("el motivo nunca lleva el valor del claim", async () => {
    const { claves, verificador } = await nuevo();
    const r = await verificador.verificar(
      await firmar(claves, claimsNegocio({ sub: "VALOR-CONFIDENCIAL" })),
    );
    expect(JSON.stringify(r)).not.toContain("VALOR-CONFIDENCIAL");
  });
});

describe("JWKS al crear el verificador", () => {
  const crear = (jwks: unknown) => () =>
    crearVerificadorPase({ jwks: jwks as never, aud: "expedientes" });

  it("vacío o con forma incorrecta lanza", () => {
    expect(crear({ keys: [] })).toThrow();
    expect(crear({})).toThrow();
    expect(crear(null)).toThrow();
    expect(crear(undefined)).toThrow();
    expect(crear({ keys: "no" })).toThrow();
    expect(crear({ keys: [null] })).toThrow();
  });

  it("con clave privada lanza, sin filtrar el valor de d", async () => {
    const { privateKey } = await generateKeyPair("ES256", { extractable: true });
    const privada = { ...(await exportJWK(privateKey)), kid: "k" };
    let mensaje = "";
    try {
      crear({ keys: [privada] })();
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).not.toBe("");
    expect(mensaje).not.toContain(String(privada.d));
  });

  it("key_ops sin verify lanza; con verify vale", async () => {
    const { publica } = await crearClaves();
    expect(crear({ keys: [{ ...publica, key_ops: ["sign"] }] })).toThrow();
    expect(crear({ keys: [{ ...publica, key_ops: ["verify"] }] })).not.toThrow();
  });

  it("con una clave RSA lanza", async () => {
    const { publicKey } = await generateKeyPair("RS256", { extractable: true });
    expect(crear({ keys: [{ ...(await exportJWK(publicKey)), kid: "rsa" }] })).toThrow();
  });

  it("EC de otra curva lanza", async () => {
    const { publicKey } = await generateKeyPair("ES384", { extractable: true });
    expect(crear({ keys: [{ ...(await exportJWK(publicKey)), kid: "p384" }] })).toThrow();
  });

  it("sin kid o con kid repetido lanza", async () => {
    const { publica } = await crearClaves();
    const { kid: _, ...sinKid } = publica;
    expect(crear({ keys: [sinKid] })).toThrow();
    expect(crear({ keys: [publica, publica] })).toThrow();
  });

  it("una de las claves inválida invalida todo el JWKS", async () => {
    const { publica } = await crearClaves();
    const { publicKey } = await generateKeyPair("RS256", { extractable: true });
    expect(crear({ keys: [publica, { ...(await exportJWK(publicKey)), kid: "rsa" }] })).toThrow();
  });

  it("un punto que no está en la curva lanza", async () => {
    const { publica } = await crearClaves();
    expect(crear({ keys: [{ ...publica, x: "AAAA", y: "AAAA" }] })).toThrow();
  });

  it("una aud vacía lanza", async () => {
    const { jwks } = await crearClaves();
    expect(() => crearVerificadorPase({ jwks, aud: "" })).toThrow();
  });

  it("cambiar el JWKS original después no altera el verificador", async () => {
    const claves = await crearClaves();
    const jwks = { keys: [{ ...claves.publica }] };
    const verificador = crearVerificadorPase({ jwks, aud: "expedientes", ahora: () => AHORA });
    jwks.keys.length = 0;
    expect((await verificador.verificar(await firmar(claves, claimsNegocio()))).ok).toBe(true);
  });
});
