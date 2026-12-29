import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registrarAcceso } from "../acceso.js";
import { crearAdaptadorPase } from "../pase-adaptador.js";
import { crearVerificadorPase, type NotaPase, type PaseVerificado } from "../pase-verificador.js";
import {
  AHORA,
  claimsNegocio,
  claimsToken,
  crearClaves,
  firmar,
  PERMISOS_TECNICO,
  SEG,
  SUPLANTACION_VER,
  TOKEN_DE_PRUEBA,
} from "./pase-ayudas.js";

/** Verificador de «expedientes»; `admiteTokens` es la decisión explícita de la aplicación. */
async function nuevo(admiteTokens?: boolean) {
  const claves = await crearClaves();
  const notas: NotaPase[] = [];
  const verificador = crearVerificadorPase({
    jwks: claves.jwks,
    aud: "expedientes",
    ahora: () => AHORA,
    alAnotar: (nota) => notas.push(nota),
    ...(admiteTokens === undefined ? {} : { admiteTokens }),
  });
  return { claves, verificador, notas };
}

describe("pase de token (v = 2), solo si la aplicación lo admite", () => {
  it("con admiteTokens: el pase vale y expone la marca, el nombre y los ámbitos", async () => {
    const { claves, verificador, notas } = await nuevo(true);
    const r = await verificador.verificar(await firmar(claves, claimsToken()));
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
        token: TOKEN_DE_PRUEBA,
      },
    });
    expect(notas).toEqual([]);
  });

  it.each([undefined, false])(
    "sin admitirlo (%s), como hoy: version_desconocida, y el rechazo se anota",
    async (admite) => {
      const { claves, verificador, notas } = await nuevo(admite);
      const r = await verificador.verificar(await firmar(claves, claimsToken()));
      expect(r).toEqual({ ok: false, motivo: "version_desconocida" });
      expect(notas).toEqual([{ motivo: "version_desconocida" }]);
    },
  );

  it("un pase de la web (v = 1) sigue igual con la opción, sin marca de token", async () => {
    const { claves, verificador } = await nuevo(true);
    const r = await verificador.verificar(await firmar(claves, claimsNegocio()));
    expect(r.ok && r.pase).not.toHaveProperty("token");
    expect(r.ok).toBe(true);
  });

  it("un pase v = 1 que trae un claim «token» no es de token: sigue siendo un claim desconocido", async () => {
    const { claves, verificador, notas } = await nuevo(true);
    const r = await verificador.verificar(
      await firmar(claves, claimsNegocio({ token: TOKEN_DE_PRUEBA })),
    );
    expect(r.ok && r.pase).not.toHaveProperty("token");
    expect(notas).toEqual([{ motivo: "claims_desconocidos", claimsDesconocidos: ["token"] }]);
  });

  it("otras versiones siguen sin valer, con la opción", async () => {
    const { claves, verificador } = await nuevo(true);
    for (const v of [0, 3, "2", undefined]) {
      const r = await verificador.verificar(await firmar(claves, claimsToken({ v })));
      expect(r, String(v)).toEqual({ ok: false, motivo: "version_desconocida" });
    }
  });

  it.each([
    ["sin el claim", { token: undefined }, "token"],
    ["que no es un objeto", { token: "dys_algo" }, "token"],
    ["sin ámbitos", { token: { ...TOKEN_DE_PRUEBA, ambitos: [] } }, "token"],
    ["con ámbitos que no son una lista", { token: { ...TOKEN_DE_PRUEBA, ambitos: "a" } }, "token"],
    ["con un ámbito vacío", { token: { ...TOKEN_DE_PRUEBA, ambitos: [""] } }, "token"],
    [
      "con un ámbito sin nivel",
      { token: { ...TOKEN_DE_PRUEBA, ambitos: ["tablero.tareas"] } },
      "token",
    ],
    [
      "con un nivel inventado",
      { token: { ...TOKEN_DE_PRUEBA, ambitos: ["tablero.tareas:borrar"] } },
      "token",
    ],
    ["con un ámbito que no es texto", { token: { ...TOKEN_DE_PRUEBA, ambitos: [7] } }, "token"],
    [
      "con un ámbito repetido",
      { token: { ...TOKEN_DE_PRUEBA, ambitos: ["tablero.tareas:leer", "tablero.tareas:leer"] } },
      "token",
    ],
    ["con id cero", { token: { ...TOKEN_DE_PRUEBA, id: 0 } }, "token"],
    ["con id que no es entero", { token: { ...TOKEN_DE_PRUEBA, id: 1.5 } }, "token"],
    ["con id en texto", { token: { ...TOKEN_DE_PRUEBA, id: "12" } }, "token"],
    ["sin nombre", { token: { ...TOKEN_DE_PRUEBA, nombre: "" } }, "token"],
    ["con un dato de más", { token: { ...TOKEN_DE_PRUEBA, valor: "dys_x" } }, "token"],
    ["con suplantación", { suplantacion: SUPLANTACION_VER }, "suplantacion"],
  ])("pase con token %s: se rechaza y no se identifica a nadie", async (_caso, extra, claim) => {
    const { claves, verificador, notas } = await nuevo(true);
    const r = await verificador.verificar(await firmar(claves, claimsToken(extra)));
    expect(r).toEqual({ ok: false, motivo: `claim_invalido:${claim}` });
    expect(notas).toEqual([{ motivo: `claim_invalido:${claim}` }]);
  });

  it("un pase de token sigue sujeto a firma, aud y caducidad", async () => {
    const { claves, verificador } = await nuevo(true);
    expect(await verificador.verificar(await firmar(claves, claimsToken({ aud: "otra" })))).toEqual(
      { ok: false, motivo: "claim_invalido:aud" },
    );
    expect(
      await verificador.verificar(
        await firmar(claves, claimsToken({ iat: SEG - 120, exp: SEG - 60 })),
      ),
    ).toEqual({ ok: false, motivo: "caducado" });
  });
});

describe("el adaptador entrega la marca a la aplicación", () => {
  let app: FastifyInstance | undefined;
  afterEach(() => app?.close());

  it("la aplicación sabe si viene de un token y con qué ámbitos; con un pase de la web, no", async () => {
    const claves = await crearClaves();
    const adaptador = crearAdaptadorPase({
      verificador: crearVerificadorPase({
        jwks: claves.jwks,
        aud: "expedientes",
        ahora: () => AHORA,
        admiteTokens: true,
      }),
      aIdentidad: (pase: PaseVerificado) =>
        ({
          usuarioId: String(pase.sub),
          nombre: pase.nombre,
          token: pase.token ?? null,
        }) as never,
      suplantacionPermitida: true,
    });
    app = Fastify();
    registrarAcceso(app, adaptador, []);
    app.get("/api/yo", async (request) => request.identidad);
    await app.ready();
    const con = (pase: string) =>
      app?.inject({ url: "/api/yo", headers: { "x-lanzadera-pase": pase } });
    expect((await con(await firmar(claves, claimsToken())))?.json()).toMatchObject({
      token: TOKEN_DE_PRUEBA,
    });
    expect((await con(await firmar(claves, claimsNegocio())))?.json()).toMatchObject({
      token: null,
    });
    expect(
      (await con(await firmar(claves, claimsToken({ token: { ...TOKEN_DE_PRUEBA, ambitos: [] } }))))
        ?.statusCode,
    ).toBe(401);
  });
});
