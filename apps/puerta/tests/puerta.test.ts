import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  empezarPost,
  type Falso,
  type Puerta,
  pedir,
  type Recibida,
  servidorFalso,
  valores,
} from "./ayudas.js";

const PASE = "cabeceraSECRETA.datosSECRETOS.firmaSECRETA";
const FALSO = "inventadoSECRETO.inventadoSECRETO.inventadoSECRETO";
const TOKEN = "tokenSECRETO-123";
const SESION: [string, string] = ["Cookie", "lanzadera_sid=cookieSECRETA"];
const BEARER: [string, string] = ["Authorization", `Bearer ${TOKEN}`];
const NAVEGADOR: [string, string][] = [
  ["Sec-Fetch-Mode", "navigate"],
  ["Accept", "text/html"],
];

let lanzadera: Falso;
let comunes: Falso;
let otra: Falso;
let expedientes: Falso;
let nc: Falso;
let puerta: Puerta;

/** Con la cookie de sesión da el pase; sin ella, 401. Las demás rutas son la web de la Lanzadera. */
const lanzaderaNormal: Falso["responder"] = (req, res) => {
  if (req.url !== "/api/interno/pase") {
    res.setHeader("Set-Cookie", "lanzadera_sid=nuevaSECRETA; Path=/");
    res.setHeader("x-lanzadera-pase", PASE);
    res.end("web de la Lanzadera");
  } else if (req.headers.cookie?.includes("cookieSECRETA")) {
    res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
  } else {
    res.writeHead(401).end();
  }
};
const aplicacionNormal: Falso["responder"] = (_req, res) => {
  res.setHeader("X-Propia", "si");
  res.end("aplicacion");
};

beforeAll(async () => {
  lanzadera = await servidorFalso(lanzaderaNormal);
  comunes = await servidorFalso(aplicacionNormal);
  otra = await servidorFalso(aplicacionNormal);
  expedientes = await servidorFalso(aplicacionNormal);
  nc = await servidorFalso(aplicacionNormal);
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    comunes: en(comunes),
    expedientes: en(expedientes),
    noConformidades: en(nc),
    otra: en(otra),
  });
});
beforeEach(() => {
  lanzadera.responder = lanzaderaNormal;
  comunes.responder = aplicacionNormal;
  otra.responder = aplicacionNormal;
  expedientes.responder = aplicacionNormal;
  nc.responder = aplicacionNormal;
  for (const f of [lanzadera, comunes, otra, expedientes, nc]) {
    f.recibidas.length = 0;
    f.octetos = 0;
    f.alLlegar = null;
  }
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, comunes, otra, expedientes, nc].map((f) => f?.cerrar()));
});

const ir = (ruta: string, cabeceras: [string, string][] = [], metodo = "GET", cuerpo = "") =>
  pedir(puerta.puerto, metodo, ruta, cabeceras, cuerpo);
const unica = (f: Falso): Recibida => {
  expect(f.recibidas).toHaveLength(1);
  return f.recibidas[0] as Recibida;
};
const nadieRecibe = () => {
  expect(comunes.recibidas).toEqual([]);
  expect(otra.recibidas).toEqual([]);
  expect(expedientes.recibidas).toEqual([]);
  expect(nc.recibidas).toEqual([]);
};

describe("con sesión y permiso", () => {
  it("la aplicación recibe la ruta sin prefijo, un solo pase y ninguna cookie", async () => {
    const r = await ir("/desarrollo/api/x%20%C3%B1?y=1&z=%2F..%2F", [SESION]);
    expect(r).toMatchObject({ estado: 200, cuerpo: expect.stringContaining("aplicacion") });
    expect(valores(r, "X-Propia")).toEqual(["si"]);

    const consulta = unica(lanzadera);
    expect(consulta).toMatchObject({ metodo: "GET", url: "/api/interno/pase", cuerpo: "" });
    expect(valores(consulta, "X-Puerta-Aplicacion")).toEqual(["servicios-comunes"]);
    expect(valores(consulta, "X-Puerta-Metodo")).toEqual(["GET"]);
    expect(valores(consulta, "Cookie")).toEqual([SESION[1]]);

    const recibida = unica(comunes);
    expect(recibida).toMatchObject({ metodo: "GET", url: "/api/x%20%C3%B1?y=1&z=%2F..%2F" });
    expect(valores(recibida, "x-lanzadera-pase")).toEqual([PASE]);
    expect(valores(recibida, "Cookie")).toEqual([]);
    expect(valores(recibida, "Host")).toEqual(["puerta.invalid"]);
  });

  it("la Lanzadera sabe si la petición es de fondo, para no contarla como actividad", async () => {
    await ir("/desarrollo/api/x", [SESION, ["x-peticion-de-fondo", "1"]]);
    await ir("/desarrollo/api/x", [SESION]);
    const marcas = lanzadera.recibidas.map((r) => [r.url, valores(r, "x-peticion-de-fondo")]);
    expect(marcas).toEqual([
      ["/api/interno/pase", ["1"]],
      ["/api/interno/pase", []],
    ]);
  });

  it("un POST llega con su cuerpo; la Lanzadera sabe el método y no ve el cuerpo", async () => {
    const cuerpo = JSON.stringify({ relleno: "a".repeat(2_000_000) });
    expect((await ir("/desarrollo/api/x", [SESION], "POST", cuerpo)).estado).toBe(200);
    const consulta = unica(lanzadera);
    expect(consulta).toMatchObject({ metodo: "GET", cuerpo: "" });
    expect(valores(consulta, "X-Puerta-Metodo")).toEqual(["POST"]);
    expect(unica(comunes)).toMatchObject({ metodo: "POST", url: "/api/x", cuerpo });
  });

  it.each([
    ["una vez", [["x-lanzadera-pase", FALSO]]],
    [
      "repetido",
      [
        ["x-lanzadera-pase", FALSO],
        ["x-lanzadera-pase", FALSO],
      ],
    ],
    ["en mayúsculas", [["X-LANZADERA-PASE", FALSO]]],
    ["con guion bajo", [["x_lanzadera_pase", FALSO]]],
  ] as [string, [string, string][]][])(
    "el pase que trae el navegador %s no llega a nadie",
    async (_caso, inventado) => {
      await ir("/desarrollo/api/x", [SESION, ...inventado]);
      expect(valores(unica(comunes), "x-lanzadera-pase")).toEqual([PASE]);
      for (const r of [...comunes.recibidas, ...lanzadera.recibidas]) {
        expect(JSON.stringify(r)).not.toContain("inventado");
      }
      await ir("/api/me", inventado);
      expect(JSON.stringify(lanzadera.recibidas)).not.toContain("inventado");
    },
  );

  it("un pase del tamaño mayor y varias cookies largas pasan enteros", async () => {
    const grande = `a.${"b".repeat(6_000)}.c`;
    lanzadera.responder = (_req, res) => {
      res.writeHead(204, { "x-lanzadera-pase": grande }).end();
    };
    const cookies = ["a", "b", "c"].map((n) => `${n}=${"x".repeat(4_000)}`).join("; ");
    expect((await ir("/desarrollo/", [["Cookie", cookies]])).estado).toBe(200);
    expect(valores(unica(lanzadera), "Cookie")).toEqual([cookies]);
    expect(valores(unica(comunes), "x-lanzadera-pase")).toEqual([grande]);
  });

  it("de la respuesta de una aplicación no salen cookies ni pases, ni manda sobre nginx", async () => {
    comunes.responder = (_req, res) => {
      res.setHeader("Set-Cookie", ["lanzadera_sid=robada", "otra=1"]);
      res.setHeader("x-lanzadera-pase", FALSO);
      res.setHeader("X-Accel-Redirect", "/-/sin-acceso");
      res.end("aplicacion");
    };
    const r = await ir("/desarrollo/", [SESION]);
    expect(r.estado).toBe(200);
    expect(r.cuerpo).toContain("aplicacion");
    expect(valores(r, "Set-Cookie")).toEqual([]);
    expect(valores(r, "x-lanzadera-pase")).toEqual([]);
  });

  it.each([401, 403, 404, 428, 500, 502, 503])(
    "un %i de la aplicación llega tal cual",
    async (estado) => {
      comunes.responder = (_req, res) => {
        res.writeHead(estado, { "X-Propia": "error" }).end("error propio");
      };
      const r = await ir("/desarrollo/api/x", [SESION, ...NAVEGADOR]);
      expect(r.estado).toBe(estado);
      expect(r.cuerpo).toContain("error propio");
      expect(valores(r, "X-Propia")).toEqual(["error"]);
    },
  );
});

describe("sin sesión, sin permiso o sin respuesta", () => {
  it("una llamada sin sesión recibe 401 y la aplicación, nada", async () => {
    const r = await ir("/desarrollo/api/x?secreto=consultaSECRETA");
    expect(r.estado).toBe(401);
    expect(r.cuerpo).toContain("Inicie sesión");
    expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
    nadieRecibe();
  });

  it("una navegación sin sesión va a la Lanzadera con la ruta a la que volver", async () => {
    const r = await ir("/desarrollo/tareas?a=1&b=%C3%B1", NAVEGADOR);
    expect(r.estado).toBe(302);
    expect(valores(r, "Location")).toEqual(["/?volver=/desarrollo/tareas?a=1&b=%C3%B1"]);
    expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
    nadieRecibe();
  });

  it("sin permiso responde 403, como página o como JSON, y la aplicación no recibe nada", async () => {
    lanzadera.responder = (_req, res) => {
      res.writeHead(403).end("motivo interno");
    };
    const datos = await ir("/desarrollo/api/x", [SESION]);
    expect(datos.estado).toBe(403);
    expect(valores(datos, "Content-Type")[0]).toContain("application/json");
    const pagina = await ir("/desarrollo/", [SESION, ...NAVEGADOR]);
    expect(pagina.estado).toBe(403);
    expect(valores(pagina, "Content-Type")[0]).toContain("text/html");
    expect(pagina.cuerpo).toContain("No tiene acceso a esta aplicación");
    for (const r of [datos, pagina]) expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
    expect(datos.cuerpo + pagina.cuerpo).not.toContain("motivo interno");
    nadieRecibe();
  });

  it.each([
    ["500", (_q, s) => void s.writeHead(500).end()],
    ["una redirección", (_q, s) => void s.writeHead(302, { Location: "/" }).end()],
    ["204 sin pase", (_q, s) => void s.writeHead(204).end()],
    [
      "204 con algo que no es un pase",
      (_q, s) => void s.writeHead(204, { "x-lanzadera-pase": "nada" }).end(),
    ],
    ["un corte", (q) => void q.socket.destroy()],
    [
      "un pase, pero demasiado tarde",
      (_q, s) => void setTimeout(() => s.writeHead(204, { "x-lanzadera-pase": PASE }).end(), 8_000),
    ],
  ] as [string, Falso["responder"]][])(
    "si la Lanzadera contesta %s, 503 y no se deja pasar",
    async (_caso, responder) => {
      lanzadera.responder = responder;
      expect((await ir("/desarrollo/api/x", [SESION])).estado).toBe(503);
      nadieRecibe();
    },
  );
});

describe("rutas", () => {
  it("lo que no es de una aplicación va a la Lanzadera sin tocar, con sus cookies", async () => {
    const r = await ir("/api/me?x=%2F", [SESION, BEARER]);
    expect(r.cuerpo).toContain("web de la Lanzadera");
    expect(valores(r, "Set-Cookie")).toHaveLength(1);
    expect(valores(r, "x-lanzadera-pase")).toEqual([]);
    const recibida = unica(lanzadera);
    expect(recibida.url).toBe("/api/me?x=%2F");
    expect(valores(recibida, "Cookie")).toEqual([SESION[1]]);
    expect(valores(recibida, "Authorization")).toEqual([]);
    nadieRecibe();
  });

  it("sin la barra final redirige dentro del mismo sitio", async () => {
    const r = await ir("/desarrollo?a=1", [SESION]);
    expect(r.estado).toBe(308);
    expect(valores(r, "Location")).toEqual(["/desarrollo/?a=1"]);
    nadieRecibe();
  });

  it("un nombre que solo empieza igual no es la aplicación", async () => {
    await ir("/desarrollos/api/x", [SESION, BEARER]);
    expect(unica(lanzadera).url).toBe("/desarrollos/api/x");
    lanzadera.recibidas.length = 0;
    await ir("/expedientes-antiguos/api/x", [SESION]);
    expect(unica(lanzadera).url).toBe("/expedientes-antiguos/api/x");
    nadieRecibe();
  });

  it.each([
    "/api/interno/pase",
    "/api/interno/pase?x=1",
    "/api/%69nterno/pase",
    "/%61pi/interno/pas%65",
    "/api/interno/",
    "/-/pase",
    "/-/consulta",
    "/-/maquina",
    "/-/salud-aplicacion",
    "/-/%6daquina",
    "/-/otra-cosa",
  ])("%s no existe desde fuera", async (ruta) => {
    const r = await ir(ruta, [SESION, BEARER]);
    expect(r.estado).toBe(404);
    expect(valores(r, "x-lanzadera-pase")).toEqual([]);
    expect(lanzadera.recibidas).toEqual([]);
    nadieRecibe();
  });

  const AMBIGUAS = [
    "//desarrollo/api/x",
    "/desarrollo//api/x",
    "/desarrollo/../api/interno/pase",
    "/desarrollo/./api/x",
    "/desarrollo/api/..",
    "/desarrollo/%2e%2e/api/interno/pase",
    "/desarrollo/.%2E/api/interno/pase",
    "/desarrollo%2fapi/x",
    "/desarrollo/api%2Finterno",
    "/desarrollo/api%5Cx",
    "/desarrollo\\api\\x",
    "/desarrollo/api/x%00",
    "/desarrollo/api/x#y",
    "/api//interno/pase",
    "/api/x/../interno/pase",
  ];
  it.each(AMBIGUAS)("%s se rechaza con 400, con sesión o con token", async (ruta) => {
    expect((await ir(ruta, [SESION])).estado).toBe(400);
    expect((await ir(ruta, [BEARER])).estado).toBe(400);
    expect(lanzadera.recibidas).toEqual([]);
    nadieRecibe();
  });

  // La dirección completa en la línea de petición es válida en HTTP: solo debe contar su ruta.
  it.each([
    "http://puerta.invalid",
    "http://otro.invalid",
    "https://otro.invalid:8443",
    "HTTP://otro.invalid",
  ])(
    "con %s delante de la ruta se decide igual, y a la aplicación le llega solo la ruta",
    async (origen) => {
      expect((await ir(`${origen}/desarrollo/api/x?y=1`)).estado).toBe(401);
      nadieRecibe();
      expect((await ir(`${origen}/desarrollo/api/x?y=1`, [SESION])).estado).toBe(200);
      expect(unica(comunes).url).toBe("/api/x?y=1");
      expect((await ir(`${origen}/api/interno/pase`, [SESION])).estado).toBe(404);
      // Metida dentro de la ruta, tampoco llega como dirección completa.
      for (const ruta of [
        "/desarrollo/http://otro.invalid/api/x",
        "/desarrollo/http:/otro/api/x",
      ]) {
        await ir(ruta, [SESION]);
      }
      expect(comunes.recibidas.every((r) => r.url.startsWith("/"))).toBe(true);
      for (const r of lanzadera.recibidas) expect(r.url).toBe("/api/interno/pase");
    },
  );

  it("el prefijo codificado no llega nunca a la aplicación", async () => {
    await ir("/%64esarrollo/api/x", [SESION, BEARER]);
    nadieRecibe();
  });
});

describe("salud", () => {
  it.each(["GET", "HEAD"])(
    "%s de la ruta exacta pasa sin sesión, sin pase y sin cookies",
    async (metodo) => {
      const r = await ir(
        "/desarrollo/api/healthz",
        [SESION, BEARER, ["x-lanzadera-pase", FALSO]],
        metodo,
      );
      expect(r.estado).toBe(200);
      const recibida = unica(comunes);
      expect(recibida).toMatchObject({ metodo, url: "/api/healthz" });
      for (const n of ["x-lanzadera-pase", "Cookie", "Authorization"]) {
        expect(valores(recibida, n)).toEqual([]);
      }
      expect(lanzadera.recibidas).toEqual([]);
    },
  );

  it.each([
    ["GET", "/desarrollo/api/healthz/"],
    ["GET", "/desarrollo/api/healthz/x"],
    ["GET", "/desarrollo/api/healthzx"],
    ["GET", "/desarrollo/api/Healthz"],
    ["GET", "/desarrollo/api/health%7A"],
    ["GET", "/desarrollo/x/api/healthz"],
    ["POST", "/desarrollo/api/healthz"],
  ])("%s %s necesita sesión", async (metodo, ruta) => {
    expect((await ir(ruta, [], metodo)).estado).toBe(401);
    nadieRecibe();
  });
});

describe("máquinas con token", () => {
  it.each([
    ["solo con token", []],
    ["también con sesión válida", [SESION]],
    ["también con un pase inventado", [["x-lanzadera-pase", FALSO]]],
  ] as [string, [string, string][]][])(
    "%s: llega el token, sin pase ni cookies, y nadie pregunta a la Lanzadera",
    async (_caso, extra) => {
      comunes.responder = (_req, res) => {
        res.writeHead(401).end("token no válido");
      };
      const r = await ir("/desarrollo/api/x?y=1", [BEARER, ...extra], "POST", "cuerpo");
      expect(r.estado).toBe(401);
      expect(r.cuerpo).toContain("token no válido");
      const recibida = unica(comunes);
      expect(recibida).toMatchObject({ metodo: "POST", url: "/api/x?y=1", cuerpo: "cuerpo" });
      expect(valores(recibida, "Authorization")).toEqual([BEARER[1]]);
      expect(valores(recibida, "x-lanzadera-pase")).toEqual([]);
      expect(valores(recibida, "Cookie")).toEqual([]);
      expect(lanzadera.recibidas).toEqual([]);
    },
  );

  it("al pedir el token, lo que no es un token en Authorization no llega", async () => {
    await ir("/desarrollo/api/token", [["Authorization", "Basic dXNlcjpwYXNz"]], "POST", "{}");
    expect(valores(unica(comunes), "Authorization")).toEqual([]);
  });

  it("«bearer» en minúsculas vale igual", async () => {
    await ir("/desarrollo/api/x", [["authorization", `bearer ${TOKEN}`]]);
    expect(valores(unica(comunes), "Authorization")).toEqual([`bearer ${TOKEN}`]);
  });

  it("pedir el token pasa sin sesión; con otro método, no", async () => {
    expect((await ir("/desarrollo/api/token", [SESION], "POST", "{}")).estado).toBe(200);
    const recibida = unica(comunes);
    expect(recibida).toMatchObject({ url: "/api/token", cuerpo: "{}" });
    expect(valores(recibida, "Cookie")).toEqual([]);
    expect(valores(recibida, "x-lanzadera-pase")).toEqual([]);
    comunes.recibidas.length = 0;
    expect((await ir("/desarrollo/api/token")).estado).toBe(401);
    expect((await ir("/desarrollo/api/token/", [], "POST", "{}")).estado).toBe(401);
    nadieRecibe();
  });

  it.each([
    ["fuera de /api/", "/desarrollo/tareas"],
    ["en una aplicación sin máquinas", "/otra/api/x"],
    ["al pedir un token a una aplicación sin máquinas", "/otra/api/token"],
  ])("%s decide la sesión y el token no llega", async (_caso, ruta) => {
    expect((await ir(ruta, [BEARER], "POST", "x")).estado).toBe(401);
    nadieRecibe();
    expect((await ir(ruta, [BEARER, SESION], "POST", "x")).estado).toBe(200);
    const recibida = [...comunes.recibidas, ...otra.recibidas][0] as Recibida;
    expect(valores(recibida, "Authorization")).toEqual([]);
    expect(valores(recibida, "x-lanzadera-pase")).toEqual([PASE]);
    for (const c of lanzadera.recibidas) expect(valores(c, "Authorization")).toEqual([]);
  });

  it.each(["Basic dXNlcjpwYXNz", "Bearer", "Bearer a b", `Token ${TOKEN}`])(
    "«%s» no es un token: decide la sesión y no llega",
    async (valor) => {
      expect((await ir("/desarrollo/api/x", [["Authorization", valor]])).estado).toBe(401);
      nadieRecibe();
      await ir("/desarrollo/api/x", [["Authorization", valor], SESION]);
      expect(valores(unica(comunes), "Authorization")).toEqual([]);
    },
  );

  it("Authorization repetida se rechaza con 400", async () => {
    expect((await ir("/desarrollo/api/x", [BEARER, BEARER, SESION])).estado).toBe(400);
    expect(lanzadera.recibidas).toEqual([]);
    nadieRecibe();
  });
});

const MEGA = 1024 * 1024;

describe("un cuerpo grande hacia la Lanzadera, sin sesión", () => {
  it("le llega según entra y no se guarda en la puerta", async () => {
    const antes = puerta.temporal();
    const envio = empezarPost(puerta.puerto, "/", 40 * MEGA, 20 * MEGA);
    try {
      // La petición sigue a medias: si la puerta la guardase, la Lanzadera no habría recibido nada.
      await expect.poll(() => lanzadera.octetos, { timeout: 10_000 }).toBe(20 * MEGA);
      expect(lanzadera.recibidas).toEqual([]);
      expect(puerta.temporal() - antes).toBeLessThan(1024);
    } finally {
      envio.cortar();
    }
  });

  it("si la Lanzadera lo rechaza por su tamaño, el 413 llega sin esperar al resto", async () => {
    lanzadera.alLlegar = (_req, res) => {
      // Sin cerrar la conexión, como hacen las aplicaciones: al cortarla, la puerta contestaría a veces 502.
      res.writeHead(413).end("demasiado grande");
    };
    const envio = empezarPost(puerta.puerto, "/api/auth/login", 40 * MEGA, 64 * 1024);
    try {
      expect(await envio.respuesta).toMatch(/^HTTP\/1\.1 413 /);
    } finally {
      envio.cortar();
    }
  });
});

describe("el tamaño máximo de un cuerpo", () => {
  const LIMITE = 55 * MEGA;

  it("con el máximo justo, llega entero a la aplicación", async () => {
    const envio = empezarPost(puerta.puerto, "/desarrollo/api/x", LIMITE, LIMITE, [SESION]);
    try {
      await expect.poll(() => comunes.recibidas.length, { timeout: 20_000 }).toBe(1);
      expect(comunes.octetos).toBe(LIMITE);
    } finally {
      envio.cortar();
    }
  });

  it.each(["/desarrollo/api/x", "/api/auth/login"])(
    "un octeto más en %s da 413 y no llega a ninguna aplicación",
    async (ruta) => {
      const envio = empezarPost(puerta.puerto, ruta, LIMITE + 1, 64 * 1024, [SESION]);
      try {
        // nginx contesta ya y deja la conexión abierta unos segundos más: se mira lo recibido, no el cierre.
        await expect.poll(envio.recibido, { timeout: 5_000 }).toMatch(/^HTTP\/1\.1 413 /);
        expect(lanzadera.recibidas).toEqual([]);
        nadieRecibe();
        expect([lanzadera, comunes, otra].map((f) => f.octetos)).toEqual([0, 0, 0]);
      } finally {
        envio.cortar();
      }
    },
  );
});

describe("la pregunta del menú no cuenta como entrada", () => {
  /** Lo que la Lanzadera ha recibido en cada pregunta sobre `X-Puerta-Sin-Anotar`. */
  const marcas = () =>
    lanzadera.recibidas
      .filter((r) => r.url === "/api/interno/pase")
      .map((r) => valores(r, "X-Puerta-Sin-Anotar"));

  it.each(["/desarrollo/api/me", "/desarrollo/api/catalogos", "/desarrollo/api/confirmaciones"])(
    "GET %s llega a la Lanzadera con «1», una sola vez, y la aplicación lo contesta igual",
    async (ruta) => {
      expect(await ir(ruta, [SESION])).toMatchObject({ estado: 200 });
      expect(marcas()).toEqual([["1"]]);
      expect(unica(comunes).url).toBe(ruta.replace("/desarrollo", ""));
    },
  );

  it.each([
    ["con barra final", "GET", "/desarrollo/api/me/"],
    ["confirmaciones con barra final", "GET", "/desarrollo/api/confirmaciones/"],
    ["confirmación concreta", "GET", "/desarrollo/api/confirmaciones/1"],
    ["otra ruta que empieza igual", "GET", "/desarrollo/api/me2"],
    ["en mayúsculas", "GET", "/desarrollo/api/ME"],
    ["catálogos en mayúsculas", "GET", "/desarrollo/api/Catalogos"],
    ["confirmaciones en mayúsculas", "GET", "/desarrollo/api/Confirmaciones"],
    ["con consulta", "GET", "/desarrollo/api/me?x=1"],
    ["confirmaciones con consulta", "GET", "/desarrollo/api/confirmaciones?x=1"],
    ["con consulta vacía", "GET", "/desarrollo/api/catalogos?"],
    ["HEAD", "HEAD", "/desarrollo/api/me"],
    ["HEAD de confirmaciones", "HEAD", "/desarrollo/api/confirmaciones"],
    ["POST", "POST", "/desarrollo/api/me"],
    ["POST de catálogos", "POST", "/desarrollo/api/catalogos"],
    ["POST de confirmaciones", "POST", "/desarrollo/api/confirmaciones"],
    ["otra aplicación", "GET", "/otra/api/me"],
    ["confirmaciones en otra aplicación", "GET", "/otra/api/confirmaciones"],
    ["el principio de servicios comunes", "GET", "/desarrollo/"],
  ])("%s no se marca", async (_caso, metodo, ruta) => {
    await ir(ruta, [SESION], metodo);
    // Una pregunta y sin marca: si la puerta no llegara a preguntar, el caso no probaría nada.
    expect(marcas()).toEqual([[]]);
  });

  it.each([
    ["la barra codificada", "GET", "/desarrollo/api%2Fme"],
    ["una barra doble", "GET", "/desarrollo//api/me"],
    ["un método en minúsculas", "get", "/desarrollo/api/me"],
  ])(
    "con %s la puerta ni siquiera pregunta, y no llega a la aplicación",
    async (_caso, metodo, ruta) => {
      await ir(ruta, [SESION], metodo);
      expect(marcas()).toEqual([]);
      nadieRecibe();
    },
  );

  it("lo que mande el navegador no llega, ni en otra ruta ni en la misma", async () => {
    for (const inventada of [
      [["X-Puerta-Sin-Anotar", "1"]],
      [["x-puerta-sin-anotar", "1"]],
      [["X-PUERTA-SIN-ANOTAR", "1"]],
      [["X_Puerta_Sin_Anotar", "1"]],
      [
        ["X-Puerta-Sin-Anotar", "1"],
        ["X-Puerta-Sin-Anotar", "1"],
      ],
    ] as [string, string][][]) {
      lanzadera.recibidas.length = 0;
      await ir("/desarrollo/api/x", [SESION, ...inventada]);
      await ir("/otra/api/me", [SESION, ...inventada]);
      await ir("/desarrollo/api/me2", [SESION, ...inventada]);
      expect(marcas()).toEqual([[], [], []]);
      lanzadera.recibidas.length = 0;
      await ir("/desarrollo/api/me", [SESION, ["X-Puerta-Sin-Anotar", "0"]]);
      expect(marcas()).toEqual([["1"]]);
    }
  });
});

// Las aplicaciones cuyo resumen lee la portada de la Lanzadera: lo mismo para todas.
describe.each([
  ["Expedientes", "/expedientes", () => expedientes],
  ["No Conformidades", "/nc", () => nc],
])("la lectura del resumen de %s no cuenta como entrada", (_nombre, P, destino) => {
  const RESUMEN = `${P}/api/resumen`;
  const MAYUS = P.slice(1).replace(/^./, (c) => c.toUpperCase());
  const marcas = () =>
    lanzadera.recibidas
      .filter((r) => r.url === "/api/interno/pase")
      .map((r) => valores(r, "X-Puerta-Sin-Anotar"));

  it("GET llega a la Lanzadera con «entrada», una sola vez, y la aplicación lo contesta igual", async () => {
    expect(await ir(RESUMEN, [SESION])).toMatchObject({ estado: 200 });
    expect(marcas()).toEqual([["entrada"]]);
    expect(unica(destino()).url).toBe("/api/resumen");
  });

  it("lo que ya existía sigue con «1»", async () => {
    await ir("/desarrollo/api/me", [SESION]);
    expect(marcas()).toEqual([["1"]]);
  });

  // Se decide: la consulta no se admite. La puerta compara la dirección entera, y quien añade una consulta no es el
  // portal; se atiende como cualquier otra petición, que sí cuenta como entrada.
  it.each([
    ["con barra final", "GET", `${P}/api/resumen/`],
    ["otra ruta que empieza igual", "GET", `${P}/api/resumen2`],
    ["una ruta debajo", "GET", `${P}/api/resumen/x`],
    ["en mayúsculas", "GET", `${P}/api/RESUMEN`],
    ["con consulta", "GET", `${P}/api/resumen?x=1`],
    ["con consulta vacía", "GET", `${P}/api/resumen?`],
    ["HEAD", "HEAD", `${P}/api/resumen`],
    ["POST", "POST", `${P}/api/resumen`],
    ["PUT", "PUT", `${P}/api/resumen`],
    ["el mismo nombre en servicios comunes", "GET", "/desarrollo/api/resumen"],
    ["el mismo nombre en otra aplicación", "GET", "/otra/api/resumen"],
    ["otra ruta de la misma aplicación", "GET", `${P}/api/tareas`],
  ])("%s no se marca", async (_caso, metodo, ruta) => {
    await ir(ruta, [SESION], metodo);
    // Una pregunta y sin marca: si la puerta no llegara a preguntar, el caso no probaría nada.
    expect(marcas()).toEqual([[]]);
  });

  it.each([
    ["la barra codificada", "GET", `${P}/api%2Fresumen`],
    ["la barra codificada en minúsculas", "GET", `${P}/api%2fresumen`],
    ["una barra doble", "GET", `${P}//api/resumen`],
    ["la aplicación en mayúsculas, que no es una aplicación", "GET", `/${MAYUS}/api/resumen`],
    ["un método en minúsculas", "get", `${P}/api/resumen`],
  ])(
    "con %s la puerta ni siquiera pregunta, y no llega a la aplicación",
    async (_caso, metodo, ruta) => {
      await ir(ruta, [SESION], metodo);
      expect(marcas()).toEqual([]);
      nadieRecibe();
    },
  );

  it("lo que mande el navegador no llega, ni en otra ruta ni en la misma", async () => {
    for (const inventada of [
      [["X-Puerta-Sin-Anotar", "entrada"]],
      [["x-puerta-sin-anotar", "entrada"]],
      [["X-PUERTA-SIN-ANOTAR", "entrada"]],
      [["X_Puerta_Sin_Anotar", "entrada"]],
      [["X-Puerta-Sin-Anotar", "1"]],
    ] as [string, string][][]) {
      lanzadera.recibidas.length = 0;
      await ir(`${P}/api/tareas`, [SESION, ...inventada]);
      await ir("/desarrollo/api/x", [SESION, ...inventada]);
      await ir(`${P}/api/resumen?x=1`, [SESION, ...inventada]);
      expect(marcas()).toEqual([[], [], []]);
      lanzadera.recibidas.length = 0;
      await ir(RESUMEN, [SESION, ...inventada]);
      expect(marcas()).toEqual([["entrada"]]);
    }
  });
});

describe("cabeceras y registros", () => {
  it("añade la dirección, conserva el protocolo de fuera y pone la correlación", async () => {
    await ir("/desarrollo/", [
      SESION,
      ["X-Forwarded-For", "203.0.113.9"],
      ["X-Forwarded-Proto", "https"],
      ["X-Forwarded-Host", "otro.invalid"],
      ["X-Correlation-ID", "0123456789abcdef0123456789abcdef"],
    ]);
    const recibida = unica(comunes);
    expect(valores(recibida, "X-Forwarded-For")[0]).toMatch(/^203\.0\.113\.9, [0-9.]+$/);
    expect(valores(recibida, "X-Forwarded-Proto")).toEqual(["https"]);
    expect(valores(recibida, "X-Forwarded-Host")).toEqual(["puerta.invalid"]);
    expect(valores(recibida, "X-Correlation-ID")).toEqual(["0123456789abcdef0123456789abcdef"]);
    expect(valores(unica(lanzadera), "X-Correlation-ID")).toEqual([
      "0123456789abcdef0123456789abcdef",
    ]);
  });

  it.each([
    ["198.51.100.7, 203.0.113.9", /^203\.0\.113\.9, [0-9.]+$/],
    ["198.51.100.7,2001:db8::9", /^2001:db8::9, [0-9.]+$/],
    ["203.0.113.9, inventada", /^[0-9.]+$/],
  ])(
    "de X-Forwarded-For «%s» solo vale lo último, que lo pone el proxy de fuera",
    async (llega, sale) => {
      await ir("/desarrollo/", [SESION, ["X-Forwarded-For", llega]]);
      for (const f of [comunes, lanzadera]) {
        expect(valores(unica(f), "X-Forwarded-For")).toEqual([expect.stringMatching(sale)]);
      }
    },
  );

  it("si el navegador repite X-Forwarded-For, tampoco vale lo suyo", async () => {
    await ir("/desarrollo/", [
      SESION,
      ["X-Forwarded-For", "198.51.100.7"],
      ["X-Forwarded-For", "203.0.113.9"],
    ]);
    expect(valores(unica(comunes), "X-Forwarded-For")).toEqual([
      expect.stringMatching(/^203\.0\.113\.9, [0-9.]+$/),
    ]);
  });

  it("una escritura de la misma página pasa, y la de otro sitio la rechaza la aplicación", async () => {
    const anfitrion = "puerta.invalid:8443";
    // Como las aplicaciones: compara el origen con el Host que recibe.
    comunes.responder = (req, res) => {
      const { origin, host, "sec-fetch-site": sitio } = req.headers;
      const propia = origin === `https://${host}` && sitio === "same-origin";
      res.writeHead(propia ? 200 : 403).end();
    };
    const escribir = (origen: string, sitio: string) => {
      const cabeceras: [string, string][] = [
        ["Host", anfitrion],
        ["X-Forwarded-Host", "otro.invalid"],
        ["Origin", origen],
        ["Sec-Fetch-Site", sitio],
      ];
      return ir("/desarrollo/api/x", [SESION, ...cabeceras], "POST", "x");
    };
    expect((await escribir(`https://${anfitrion}`, "same-origin")).estado).toBe(200);
    expect((await escribir("https://otro.invalid", "cross-site")).estado).toBe(403);
    expect((await escribir("https://otro.invalid", "same-origin")).estado).toBe(403);

    expect(comunes.recibidas).toHaveLength(3);
    const ajena = comunes.recibidas[1] as Recibida;
    expect(valores(ajena, "Host")).toEqual([anfitrion]);
    expect(valores(ajena, "X-Forwarded-Host")).toEqual([anfitrion]);
    expect(valores(ajena, "Origin")).toEqual(["https://otro.invalid"]);
    expect(valores(ajena, "Sec-Fetch-Site")).toEqual(["cross-site"]);
  });

  it("un protocolo de fuera que no es http ni https se sustituye por el de la conexión", async () => {
    await ir("/desarrollo/", [SESION, ["X-Forwarded-Proto", "inventado"]]);
    for (const f of [comunes, lanzadera]) {
      expect(valores(unica(f), "X-Forwarded-Proto")).toEqual(["http"]);
    }
  });

  it("una correlación mal formada se sustituye", async () => {
    for (const valor of ['x" roto', "persona.prueba07", `${"a".repeat(32)}.x`]) {
      comunes.recibidas.length = 0;
      await ir("/desarrollo/", [SESION, ["X-Correlation-ID", valor]]);
      expect(valores(unica(comunes), "X-Correlation-ID")[0]).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  // Va la última: revisa lo que ha escrito la puerta durante todas las anteriores.
  it("en ningún registro hay pases, cookies, tokens ni consultas", async () => {
    await ir("/desarrollo/api/x?clave=consultaSECRETA", [BEARER]);
    await ir("/desarrollo/api//x?clave=consultaSECRETA", [SESION]);
    await ir("/api/interno/pase?clave=consultaSECRETA", [SESION]);
    comunes.responder = (req) => void req.socket.destroy();
    expect((await ir("/desarrollo/api/x?clave=consultaSECRETA", [SESION])).estado).toBe(502);
    const texto = puerta.registros();
    expect(texto).not.toMatch(/SECRET[AO]/);
    const lineas = texto
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l));
    expect(lineas.length).toBeGreaterThan(100);
    expect(lineas).toContainEqual(
      expect.objectContaining({
        method: "GET",
        kind: "api",
        status: 502,
        reason: "aplicacion_caida",
        application: "servicios-comunes",
        via: "consulta",
      }),
    );
  });
});
