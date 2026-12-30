import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  type Falso,
  type Puerta,
  pedir,
  type Recibida,
  servidorFalso,
  valores,
} from "./ayudas.js";

/* Los tokens personales en la puerta: solo `Bearer dys_` lo es; no llega a ninguna aplicación; los errores llegan en JSON. */

const PASE = "cabeceraSECRETA.datosSECRETOS.firmaSECRETA";
const SESION: [string, string] = ["Cookie", "lanzadera_sid=cookieSECRETA"];
const NAVEGADOR: [string, string][] = [
  ["Sec-Fetch-Mode", "navigate"],
  ["Accept", "text/html"],
];

/** Un valor con la forma de un token: `dys_` y 43 caracteres, de los cuales los primeros dicen cómo lo trata la Lanzadera de mentira. */
const token = (marca: string) => `dys_${marca}${"xyzABC_-0123456789".repeat(3)}`.slice(0, 47);
const BUENO = token("BUENO");
const bearer = (valor: string): [string, string] => ["Authorization", `Bearer ${valor}`];

/** Lo que la Lanzadera de mentira contesta a cada marca, como la de verdad: siempre 401 con el código y, con 429, la espera. */
const ERRORES: Record<string, [codigo: string, estado: number, mensaje: string]> = {
  DESCONOCIDO: [
    "token_desconocido",
    401,
    "El token no existe o está mal copiado. Compruebe que lo ha copiado entero.",
  ],
  CADUCADO: ["token_caducado", 401, "El token ha caducado. Cree otro en la Lanzadera."],
  RETIRADO: ["token_retirado", 401, "El token se ha retirado. Cree otro en la Lanzadera."],
  SINAMBITO: [
    "token_sin_ambito",
    403,
    "El token no tiene permiso para esto. Cree otro con los permisos que necesite.",
  ],
  NOADMITIDO: ["token_no_admitido", 403, "Esta aplicación no admite tokens personales."],
  PERSONA: [
    "token_persona_no_admitida",
    403,
    "Su persona ya no puede usar tokens personales. Consulte con quien administra la Lanzadera.",
  ],
  LIMITE: [
    "demasiados_intentos",
    429,
    "Demasiados intentos con un token que no existe. Inténtelo de nuevo más tarde.",
  ],
};
const MAL_FORMADO = [
  "token_mal_formado",
  401,
  "El token no tiene la forma correcta. Envíelo entero, una sola vez, como «Authorization: Bearer dys_…».",
] as const;
const CON_SESION = [
  "token_con_sesion",
  400,
  "No se puede enviar un token y una sesión de la web a la vez. Envíe solo uno.",
] as const;

let lanzadera: Falso;
let comunes: Falso;
let otra: Falso;
let puerta: Puerta;

/** La Lanzadera nueva: da el pase de un token bueno y dice por qué no a los demás. Con la cookie, como siempre. */
const lanzaderaNueva: Falso["responder"] = (req, res) => {
  const autorizacion = req.headers.authorization ?? "";
  const ruta = req.url?.split("?")[0] ?? "";
  if (ruta === "/api/token/yo") return void res.end("yo");
  if (ruta !== "/api/interno/pase") {
    if (autorizacion.startsWith("Bearer dys_")) return void res.end(`${req.method} ${ruta}`);
    return void res.end("web de la Lanzadera");
  }
  const marca = /^Bearer dys_([A-Z]+)/.exec(autorizacion)?.[1];
  if (marca === "BUENO") {
    return void res.writeHead(204, { "x-lanzadera-pase": PASE, "x-puerta-token": "1" }).end();
  }
  const error = marca ? ERRORES[marca] : undefined;
  if (error) {
    const [codigo] = error;
    return void res
      .writeHead(401, {
        "x-puerta-token-codigo": codigo,
        ...(marca === "LIMITE" ? { "x-puerta-token-espera": "900" } : {}),
      })
      .end(JSON.stringify({ codigo }));
  }
  if (req.headers.cookie?.includes("cookieSECRETA")) {
    return void res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
  }
  res.writeHead(401).end();
};
const aplicacionNormal: Falso["responder"] = (_req, res) => {
  res.setHeader("X-Propia", "si");
  res.end("aplicacion");
};

beforeAll(async () => {
  lanzadera = await servidorFalso(lanzaderaNueva);
  comunes = await servidorFalso(aplicacionNormal);
  otra = await servidorFalso(aplicacionNormal);
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({ lanzadera: en(lanzadera), comunes: en(comunes), otra: en(otra) });
});
beforeEach(() => {
  lanzadera.responder = lanzaderaNueva;
  comunes.responder = aplicacionNormal;
  otra.responder = aplicacionNormal;
  for (const f of [lanzadera, comunes, otra]) f.recibidas.length = 0;
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, comunes, otra].map((f) => f?.cerrar()));
});

const ir = (ruta: string, cabeceras: [string, string][] = [], metodo = "GET", cuerpo = "") =>
  pedir(puerta.puerto, metodo, ruta, cabeceras, cuerpo);
const unica = (f: Falso): Recibida => {
  expect(f.recibidas).toHaveLength(1);
  return f.recibidas[0] as Recibida;
};
const nadieRecibe = () => {
  expect(lanzadera.recibidas).toEqual([]);
  expect(comunes.recibidas).toEqual([]);
  expect(otra.recibidas).toEqual([]);
};
/** La respuesta de error de un token: JSON con su código y su mensaje, y nunca una página ni un salto. */
const comoError = (
  r: Awaited<ReturnType<typeof ir>>,
  [codigo, estado, mensaje]: readonly [string, number, string],
) => {
  expect(r.estado).toBe(estado);
  expect(JSON.parse(r.cuerpo)).toEqual({ codigo, error: mensaje });
  expect(valores(r, "Content-Type")).toEqual(["application/json; charset=utf-8"]);
  expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
  expect(valores(r, "Location")).toEqual([]);
  expect(valores(r, "x-puerta-token-codigo")).toEqual([]);
  expect(valores(r, "x-lanzadera-pase")).toEqual([]);
};

describe("un token bueno a una aplicación", () => {
  it.each([
    ["servicios comunes", "/desarrollo/api/x?y=1", () => comunes],
    ["otra aplicación", "/otra/api/x?y=1", () => otra],
  ] as const)(
    "%s: recibe el pase y nada del token ni de ninguna cookie; la Lanzadera, el token",
    async (_cual, ruta, aplicacion) => {
      const r = await ir(ruta, [bearer(BUENO)], "POST", "cuerpo");
      expect(r).toMatchObject({ estado: 200, cuerpo: expect.stringContaining("aplicacion") });
      expect(valores(r, "x-puerta-token")).toEqual([]);

      const recibida = unica(aplicacion());
      expect(recibida).toMatchObject({ metodo: "POST", url: "/api/x?y=1", cuerpo: "cuerpo" });
      expect(valores(recibida, "Authorization")).toEqual([]);
      expect(valores(recibida, "Cookie")).toEqual([]);
      expect(valores(recibida, "x-lanzadera-pase")).toEqual([PASE]);
      expect(recibida.cabeceras.map(([, v]) => v).join("\n")).not.toContain(BUENO);

      const consulta = unica(lanzadera);
      expect(consulta).toMatchObject({ metodo: "GET", url: "/api/interno/pase" });
      expect(valores(consulta, "Authorization")).toEqual([`Bearer ${BUENO}`]);
      expect(valores(consulta, "X-Puerta-Aplicacion")).toEqual([
        ruta.startsWith("/otra") ? "otra" : "servicios-comunes",
      ]);
      expect(valores(consulta, "Cookie")).toEqual([]);
    },
  );

  it("no pasa por la vía de las máquinas, aunque la aplicación las admita: nunca llega a ella el valor", async () => {
    // Antes de los tokens personales, «Bearer dys_…» era un Bearer más: servicios comunes lo habría recibido entero.
    await ir("/desarrollo/api/x", [bearer(BUENO)]);
    for (const c of comunes.recibidas) expect(valores(c, "Authorization")).toEqual([]);
    expect(lanzadera.recibidas).toHaveLength(1);
  });

  it("tampoco como canje de una máquina: pasa por la Lanzadera y la aplicación recibe el pase, no el valor", async () => {
    const r = await ir("/desarrollo/api/token", [bearer(BUENO)], "POST", "{}");
    expect(r.estado).toBe(200);
    const recibida = unica(comunes);
    expect(valores(recibida, "Authorization")).toEqual([]);
    expect(valores(recibida, "x-lanzadera-pase")).toEqual([PASE]);
    expect(lanzadera.recibidas).toHaveLength(1);
  });
});

describe("el error llega al cliente, con su código y su mensaje", () => {
  it.each(Object.entries(ERRORES))(
    "%s: JSON, también a quien pide una página, y la aplicación no recibe nada",
    async (marca, [codigo, estado, mensaje]) => {
      const r = await ir("/desarrollo/api/x", [bearer(token(marca)), ...NAVEGADOR]);
      comoError(r, [codigo, estado, mensaje]);
      if (estado === 429) expect(valores(r, "Retry-After")).toEqual(["900"]);
      else expect(valores(r, "Retry-After")).toEqual([]);
      expect(comunes.recibidas).toEqual([]);
      expect(otra.recibidas).toEqual([]);
      expect(unica(lanzadera)).toMatchObject({ url: "/api/interno/pase" });
    },
  );

  it("un 401 sin código, que es lo que daría una Lanzadera que no conoce los tokens, es un valor desconocido, sin salto al inicio de sesión", async () => {
    lanzadera.responder = (_req, res) => void res.writeHead(401).end();
    comoError(await ir("/desarrollo/api/x", [bearer(BUENO), ...NAVEGADOR]), [
      "token_desconocido",
      401,
      ERRORES.DESCONOCIDO?.[2] ?? "",
    ]);
    nadieRecibe_aplicaciones();
  });

  it("un 403 de una Lanzadera que no conoce los tokens tampoco abre nada", async () => {
    lanzadera.responder = (_req, res) => void res.writeHead(403).end("motivo interno");
    const r = await ir("/desarrollo/api/x", [bearer(BUENO)]);
    expect(r.estado).toBe(401);
    expect(r.cuerpo).not.toContain("motivo interno");
    nadieRecibe_aplicaciones();
  });

  it("una Lanzadera que da el pase sin decir que ha atendido el token no lo deja pasar", async () => {
    lanzadera.responder = (_req, res) =>
      void res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
    expect((await ir("/desarrollo/api/x", [bearer(BUENO)])).estado).toBe(503);
    nadieRecibe_aplicaciones();
    // La marca solo vale para los tokens: una petición de la web sigue como siempre.
    expect((await ir("/desarrollo/api/x", [SESION])).estado).toBe(200);
  });

  it("un código que la puerta no conoce no se copia al cliente", async () => {
    lanzadera.responder = (_req, res) =>
      void res.writeHead(401, { "x-puerta-token-codigo": 'inventado","x":"y' }).end();
    const r = await ir("/desarrollo/api/x", [bearer(BUENO)]);
    comoError(r, ["token_desconocido", 401, ERRORES.DESCONOCIDO?.[2] ?? ""]);
    expect(r.cuerpo).not.toContain("inventado");
  });

  it("la espera solo se copia si es un número", async () => {
    lanzadera.responder = (_req, res) =>
      void res
        .writeHead(401, {
          "x-puerta-token-codigo": "demasiados_intentos",
          "x-puerta-token-espera": "mucho",
        })
        .end();
    const r = await ir("/desarrollo/api/x", [bearer(BUENO)]);
    expect(r.estado).toBe(429);
    expect(valores(r, "Retry-After")).toEqual([]);
  });
});

/** Ninguna aplicación ha recibido nada. */
function nadieRecibe_aplicaciones() {
  expect(comunes.recibidas).toEqual([]);
  expect(otra.recibidas).toEqual([]);
}

describe("lo que se parece a un token y no lo es, nunca sigue como si no estuviera", () => {
  const MAL: [string, string][] = [
    ["el esquema en minúsculas", `bearer ${BUENO}`],
    ["el esquema en mayúsculas", `BEARER ${BUENO}`],
    ["dos espacios", `Bearer  ${BUENO}`],
    ["un tabulador", `Bearer\t${BUENO}`],
    ["sin esquema", BUENO],
    ["el prefijo en mayúsculas", `Bearer ${BUENO.toUpperCase()}`],
    ["un valor corto", `Bearer ${BUENO.slice(0, 20)}`],
    ["un valor largo", `Bearer ${BUENO}x`],
    ["restos tras el valor", `Bearer ${BUENO} resto`],
    ["con un carácter que no es de un token", `Bearer ${BUENO.slice(0, -1)}=`],
    ["solo el prefijo", "Bearer dys_"],
  ];

  it.each(MAL)(
    "%s: 401 token_mal_formado en una aplicación, con o sin sesión, y nadie recibe nada",
    async (_caso, valor) => {
      for (const extra of [[], [SESION]] as [string, string][][]) {
        comoError(
          await ir("/desarrollo/api/x", [["Authorization", valor], ...extra, ...NAVEGADOR]),
          MAL_FORMADO,
        );
      }
      comoError(await ir("/otra/api/x", [["Authorization", valor]]), MAL_FORMADO);
      nadieRecibe();
    },
  );

  it.each(MAL)("%s: lo mismo en las rutas de la Lanzadera", async (_caso, valor) => {
    for (const ruta of ["/api/token/yo", "/api/me", "/"]) {
      comoError(await ir(ruta, [["Authorization", valor], SESION, ...NAVEGADOR]), MAL_FORMADO);
    }
    nadieRecibe();
  });

  it("la cabecera repetida se rechaza con 400, tenga una o dos veces la forma de un token", async () => {
    for (const cabeceras of [
      [bearer(BUENO), bearer(BUENO)],
      [bearer(BUENO), ["Authorization", "Basic YTpi"]],
      [["Authorization", "Basic YTpi"], bearer(BUENO)],
    ] as [string, string][][]) {
      expect((await ir("/desarrollo/api/x", cabeceras)).estado).toBe(400);
      expect((await ir("/api/token/yo", cabeceras)).estado).toBe(400);
    }
    nadieRecibe();
  });

  it.each([
    "Bearer dys-123",
    "Bearer xdys_abc",
    "Bearer abc.dys_def",
    "Bearer dys",
    "Bearer dyz_abc",
  ])(
    "«%s» es una máquina de hoy: sigue por la vía de las máquinas, entero y sin preguntar a nadie",
    async (valor) => {
      const r = await ir("/desarrollo/api/x", [["Authorization", valor]]);
      expect(r.estado).toBe(200);
      expect(valores(unica(comunes), "Authorization")).toEqual([valor]);
      expect(lanzadera.recibidas).toEqual([]);
    },
  );
});

describe("sesión y token a la vez", () => {
  it("se rechaza con 400 token_con_sesion, sin elegir una de las dos: ni a una aplicación ni a la Lanzadera", async () => {
    for (const ruta of ["/desarrollo/api/x", "/otra/api/x", "/api/token/yo", "/api/me"]) {
      comoError(await ir(ruta, [bearer(BUENO), SESION, ...NAVEGADOR]), CON_SESION);
    }
    // Aunque la cookie no valga: no se mira cuál de las dos es buena.
    comoError(
      await ir("/desarrollo/api/x", [bearer(BUENO), ["Cookie", "lanzadera_sid=basura"]]),
      CON_SESION,
    );
    comoError(
      await ir("/desarrollo/api/x", [bearer(BUENO), ["Cookie", "a=1; lanzadera_sid=basura; b=2"]]),
      CON_SESION,
    );
    nadieRecibe();
  });

  it("una cookie que no es la de sesión no estorba", async () => {
    const r = await ir("/desarrollo/api/x", [bearer(BUENO), ["Cookie", "otra=1"]]);
    expect(r.estado).toBe(200);
    expect(valores(unica(comunes), "Cookie")).toEqual([]);
  });

  it("una máquina de hoy con sesión sigue como siempre", async () => {
    const r = await ir("/desarrollo/api/x", [["Authorization", "Bearer maquina.abc"], SESION]);
    expect(r.estado).toBe(200);
  });
});

describe("en las rutas de la Lanzadera, un token solo abre las rutas declaradas", () => {
  it("llega a /api/token/yo con la ruta y la consulta como las escribió quien llama", async () => {
    const r = await ir("/api/token/yo?x=1", [bearer(BUENO)]);
    expect(r).toMatchObject({ estado: 200, cuerpo: "yo" });
    const recibida = unica(lanzadera);
    expect(recibida.url).toBe("/api/token/yo?x=1");
    expect(valores(recibida, "Authorization")).toEqual([`Bearer ${BUENO}`]);
    nadieRecibe_aplicaciones();
  });

  it.each([
    ["/api/ordenes", "GET"],
    ["/api/confirmaciones/42", "GET"],
    ["/api/personas", "GET"],
    ["/api/admin/alta/opciones", "GET"],
    ["/api/admin/personas/7/ficha", "GET"],
    ["/api/admin/personas/7/datos", "GET"],
    ["/api/admin/personas/7/permisos", "GET"],
    ["/api/admin/personas", "POST"],
    ["/api/admin/personas/7/datos", "PUT"],
    ["/api/admin/personas/7/permisos/19", "PUT"],
    ["/api/admin/personas/7/permisos/19", "DELETE"],
  ])(
    "%s %s: pasa a la Lanzadera con Authorization y ninguna aplicación recibe nada",
    async (ruta, metodo) => {
      const r = await ir(ruta, [bearer(BUENO)], metodo, metodo === "GET" ? "" : "{}");
      expect(r).toMatchObject({ estado: 200, cuerpo: `${metodo} ${ruta}` });
      const recibida = unica(lanzadera);
      expect(recibida.metodo).toBe(metodo);
      expect(recibida.url).toBe(ruta);
      expect(valores(recibida, "Authorization")).toEqual([`Bearer ${BUENO}`]);
      nadieRecibe_aplicaciones();
    },
  );

  it.each([
    ["/api/me", "GET"],
    ["/api/tokens", "GET"],
    ["/api/tokens", "POST"],
    ["/api/tokens/1/retirar", "POST"],
    ["/api/suplantacion", "POST"],
    ["/api/suplantacion/actuar", "POST"],
    ["/api/suplantaciones", "GET"],
    ["/api/auth/login", "POST"],
    ["/api/auth/logout", "POST"],
    ["/api/contrasena", "POST"],
    ["/api/avisos", "GET"],
    ["/api/avisos/1/leido", "POST"],
    ["/api/confirmaciones", "GET"],
    ["/api/confirmaciones/1/confirmar", "POST"],
    ["/api/confirmaciones/1/rechazar", "POST"],
    ["/api/confirmaciones/abc", "GET"],
    ["/api/confirmaciones/1", "POST"],
    ["/api/admin/personas/1/enlace", "POST"],
    ["/api/admin/personas/1/enlace-correo", "POST"],
    ["/api/admin/personas", "GET"],
    ["/api/admin/personas/1/datos", "DELETE"],
    ["/api/admin/personas/1/permisos/19", "POST"],
    ["/api/admin/personas/abc/datos", "GET"],
    ["/api/personas", "POST"],
    ["/api/token/yo", "POST"],
    ["/api/token/yo/", "GET"],
    ["/api/token/yo2", "GET"],
    ["/API/TOKEN/YO", "GET"],
    ["/api/Token/yo", "GET"],
    ["/api/ordenes/", "GET"],
    ["/api/token", "GET"],
    ["/", "GET"],
  ])("%s %s: 403 token_no_admitido y la Lanzadera no recibe nada", async (ruta, metodo) => {
    const esperado = ["token_no_admitido", 403, ERRORES.NOADMITIDO?.[2] ?? ""] as const;
    comoError(
      await ir(ruta, [bearer(BUENO), ...NAVEGADOR], metodo, metodo === "GET" ? "" : "{}"),
      esperado,
    );
    nadieRecibe();
  });

  it("lo que no es un token, en esas rutas, sigue sin Authorization como hoy", async () => {
    await ir("/api/me", [["Authorization", "Bearer maquina.abc"], SESION]);
    expect(valores(unica(lanzadera), "Authorization")).toEqual([]);
  });

  it("la ruta por la que pregunta la puerta sigue sin existir para nadie", async () => {
    const r = await ir("/api/interno/pase", [bearer(BUENO)]);
    expect(r.estado).toBe(404);
    nadieRecibe();
  });
});

describe("U9: la descarga de la CLI, sin sesión, sin pase y sin credenciales", () => {
  const DESCARGA = "/desarrollo/descargas/dys/version.json";

  it.each(["GET", "HEAD"])(
    "%s: llega a la aplicación sin preguntar a la Lanzadera, con nada de nadie",
    async (metodo) => {
      const r = await ir(
        `${DESCARGA}?a=1`,
        [bearer(BUENO), ["Cookie", "otra=1"], ["x-lanzadera-pase", PASE]],
        metodo,
      );
      expect(r.estado).toBe(200);
      const recibida = unica(comunes);
      expect(recibida).toMatchObject({ metodo, url: "/descargas/dys/version.json?a=1" });
      for (const c of ["Authorization", "Cookie", "x-lanzadera-pase"]) {
        expect(valores(recibida, c), c).toEqual([]);
      }
      expect(lanzadera.recibidas).toEqual([]);
    },
  );

  it("un fichero cualquiera de esa carpeta, con su extensión", async () => {
    expect((await ir("/desarrollo/descargas/dys/dys-1.2.3_x64.zip")).estado).toBe(200);
    expect(unica(comunes).url).toBe("/descargas/dys/dys-1.2.3_x64.zip");
  });

  it.each([
    ["con ..", "/desarrollo/descargas/dys/../api/x", 400],
    ["con .. y barra final", "/desarrollo/descargas/dys/..", 400],
    ["con .. codificado", "/desarrollo/descargas/dys/%2e%2e/api/x", 400],
    ["con .. a medias codificado", "/desarrollo/descargas/dys/.%2e/api/x", 400],
    ["con %2f", "/desarrollo/descargas/dys/a%2fb", 400],
    ["con %2F", "/desarrollo/descargas/dys/a%2Fb", 400],
    ["con barras dobles", "/desarrollo/descargas//dys/version.json", 400],
    ["con barras dobles al final", "/desarrollo/descargas/dys//version.json", 400],
    ["con barra inversa", "/desarrollo/descargas/dys/a\\b", 400],
    ["con punto y coma", "/desarrollo/descargas/dys/version.json;x", 401],
    ["con punto y coma y una carpeta", "/desarrollo/descargas/dys/;/api/x", 401],
    ["con un carácter codificado", "/desarrollo/descargas/dys/version%2Ejson", 400],
    ["con otro carácter codificado", "/desarrollo/descargas/dys/version%20json", 401],
    ["en mayúsculas", "/desarrollo/DESCARGAS/dys/version.json", 401],
    ["en mayúsculas, la carpeta de la CLI", "/desarrollo/descargas/DYS/version.json", 401],
    ["la carpeta sin barra final", "/desarrollo/descargas/dys", 401],
    ["la carpeta con barra final", "/desarrollo/descargas/dys/", 401],
    ["la carpeta de al lado", "/desarrollo/descargas/otra/version.json", 401],
    ["una carpeta más abajo", "/desarrollo/descargas/dys/a/version.json", 401],
    ["un nombre que solo empieza igual", "/desarrollo/descargas/dysx/version.json", 401],
    ["cualquier otra ruta de /desarrollo/", "/desarrollo/api/x", 401],
    ["la API de la propia carpeta", "/desarrollo/api/descargas/dys/version.json", 401],
  ])(
    "%s sigue pidiendo sesión (o es ambigua): nada llega a la aplicación",
    async (_caso, ruta, estado) => {
      const r = await ir(ruta);
      expect(r.estado).toBe(estado);
      expect(comunes.recibidas).toEqual([]);
      // Con sesión sigue yendo por donde iba, con su pase (y las ambiguas, a ninguna parte).
      comunes.recibidas.length = 0;
      lanzadera.recibidas.length = 0;
      if (estado === 401) {
        const con = await ir(ruta, [SESION]);
        expect(con.estado).not.toBe(401);
      }
    },
  );

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "%s: pide sesión, como cualquier otra petición",
    async (metodo) => {
      const r = await ir(DESCARGA, [], metodo, metodo === "OPTIONS" ? "" : "x");
      expect(r.estado).toBe(401);
      expect(comunes.recibidas).toEqual([]);
    },
  );

  it("con la aplicación en mayúsculas ni siquiera es la aplicación: va a la Lanzadera, sin nada de la persona", async () => {
    const r = await ir("/Desarrollo/descargas/dys/version.json", [bearer(BUENO)]);
    expect(r.estado).toBe(403);
    nadieRecibe();
  });

  it("la carpeta de otra aplicación no es de ninguna excepción", async () => {
    expect((await ir("/otra/descargas/dys/version.json")).estado).toBe(401);
  });
});

describe("registro", () => {
  it("el valor de un token no aparece, ni recortado, en lo que escribe la puerta, y los motivos son de una lista cerrada", async () => {
    const valoresUsados = [BUENO, ...Object.keys(ERRORES).map(token)];
    for (const v of valoresUsados) await ir("/desarrollo/api/x", [bearer(v)]);
    await ir("/desarrollo/api/x", [["Authorization", `bearer ${BUENO}`]]);
    await ir("/desarrollo/api/x", [bearer(BUENO), SESION]);
    await ir("/api/me", [bearer(BUENO)]);
    await ir("/api/token/yo", [bearer(BUENO)]);
    await ir("/desarrollo/descargas/dys/version.json", [bearer(BUENO)]);
    const texto = puerta.registros();
    for (const v of valoresUsados) {
      for (const trozo of [v, v.slice(4), v.slice(4, 14), v.slice(-12)]) {
        expect(texto).not.toContain(trozo);
      }
    }
    expect(texto).not.toMatch(/dys_|SECRET[AO]/);
    const lineas = texto
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l) as { reason: string; status: number; application: string });
    const motivos = new Set(lineas.map((l) => l.reason));
    for (const motivo of [
      "token_mal_formado",
      "token_con_sesion",
      "token_no_admitido",
      "token_desconocido",
      "token_caducado",
      "token_retirado",
      "token_sin_ambito",
      "token_persona_no_admitida",
      "demasiados_intentos",
    ]) {
      expect(motivos, motivo).toContain(motivo);
    }
    // Y nada más que de la lista: lo que sale de aquí es lo que se ha escrito en la configuración.
    const lista = new Set([
      "",
      "ruta_ambigua",
      "ruta_reservada",
      "aplicacion_sin_ajuste",
      "sin_sesion",
      "sin_acceso",
      "aplicacion_caida",
      "lanzadera_caida",
      "demasiado_grande",
      "peticion_incorrecta",
      "token_mal_formado",
      "token_con_sesion",
      "token_no_admitido",
      "token_desconocido",
      "token_caducado",
      "token_retirado",
      "token_sin_ambito",
      "token_persona_no_admitida",
      "demasiados_intentos",
    ]);
    for (const motivo of motivos) expect(lista, motivo).toContain(motivo);
    expect(lineas.find((l) => l.reason === "token_caducado")).toMatchObject({
      status: 401,
      application: "servicios-comunes",
    });
  });
});
