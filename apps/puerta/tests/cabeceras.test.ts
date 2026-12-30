import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import {
  arrancarPuerta,
  empezarPost,
  type Falso,
  type Puerta,
  pedir,
  type Respuesta,
  servidorFalso,
  valores,
} from "./ayudas.js";

/** La política que se espera por defecto. Se repite aquí a propósito: un cambio de la puerta debe cambiar también esta línea. */
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; " +
  "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const POR_DEFECTO = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": CSP,
};
const SESION: [string, string] = ["Cookie", "lanzadera_sid=cookieSECRETA"];
const NAVEGADOR: [string, string][] = [
  ["Sec-Fetch-Mode", "navigate"],
  ["Accept", "text/html"],
];
const PASE = "cabecera.datos.firma";

let lanzadera: Falso;
let comunes: Falso;
let seguridad: Falso;
let hps: Falso;
let condor: Falso;
let apgedys: Falso;
let parada: Falso;
let puerta: Puerta;

/** Con la cookie de sesión da el pase; sin ella, 401. Las demás rutas son la web de la Lanzadera. */
const lanzaderaNormal: Falso["responder"] = (req, res) => {
  if (req.url !== "/api/interno/pase") {
    res.end("web de la Lanzadera");
  } else if (req.headers.cookie?.includes("cookieSECRETA")) {
    res.writeHead(204, { "x-lanzadera-pase": PASE }).end();
  } else {
    res.writeHead(401).end();
  }
};
const aplicacionNormal: Falso["responder"] = (_req, res) => void res.end("aplicacion");

beforeAll(async () => {
  lanzadera = await servidorFalso(lanzaderaNormal);
  comunes = await servidorFalso(aplicacionNormal);
  seguridad = await servidorFalso(aplicacionNormal);
  hps = await servidorFalso(aplicacionNormal);
  condor = await servidorFalso(aplicacionNormal);
  apgedys = await servidorFalso(aplicacionNormal);
  parada = await servidorFalso(aplicacionNormal);
  const en = (f: Falso) => `${inject("anfitrion")}:${f.puerto}`;
  // «Otra» tiene su ajuste pero no contesta; NC y Riesgos no tienen ajuste y responden 404.
  await parada.cerrar();
  puerta = await arrancarPuerta({
    lanzadera: en(lanzadera),
    comunes: en(comunes),
    seguridad: en(seguridad),
    hps: en(hps),
    condor: en(condor),
    apgedys: en(apgedys),
    otra: en(parada),
    // Solo uno de los dos ficheros de la tipografía: el otro da su 404.
    letra: { "telefonica-sans-400.woff2": "wOF2" },
  });
});
beforeEach(() => {
  lanzadera.responder = lanzaderaNormal;
  comunes.responder = aplicacionNormal;
  seguridad.responder = aplicacionNormal;
  hps.responder = aplicacionNormal;
  condor.responder = aplicacionNormal;
  apgedys.responder = aplicacionNormal;
});
afterAll(async () => {
  puerta?.parar();
  await Promise.all([lanzadera, comunes, seguridad, hps, condor, apgedys].map((f) => f?.cerrar()));
});

const ir = (ruta: string, cabeceras: [string, string][] = [], metodo = "GET", cuerpo = "") =>
  pedir(puerta.puerto, metodo, ruta, cabeceras, cuerpo);

/** Cada una de las cuatro, exactamente una vez, con el valor dado (por defecto, el de la puerta). */
const conSeguridad = (r: { cabeceras: [string, string][] }, esperadas = POR_DEFECTO) => {
  for (const [nombre, valor] of Object.entries(esperadas)) {
    expect(valores(r, nombre), nombre).toEqual([valor]);
  }
};

/** La respuesta en bruto de `empezarPost`, con la misma forma que la de `pedir`. */
const interpretar = (texto: string): Respuesta => {
  const [cabecera = "", ...resto] = texto.split("\r\n\r\n")[0]?.split("\r\n") ?? [];
  return {
    estado: Number(cabecera.split(" ")[1]),
    cabeceras: resto.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]),
    cuerpo: "",
  };
};

describe("S1: toda respuesta lleva las cuatro cabeceras, una vez", () => {
  it.each([
    ["una página de la Lanzadera", 200, "/", []],
    ["la API de la Lanzadera", 200, "/api/x", []],
    ["una aplicación, tras la consulta de sesión", 200, "/desarrollo/api/x", [SESION]],
    ["Seguridad, tras la consulta de sesión", 200, "/seguridad/api/x", [SESION]],
    ["HPS, tras la consulta de sesión", 200, "/hps/api/x", [SESION]],
    ["Condor, tras la consulta de sesión", 200, "/condor/api/x", [SESION]],
    ["APGEDYS, tras la consulta de sesión", 200, "/apgedys/api/x", [SESION]],
    ["la salud de la puerta", 200, "/-/salud", []],
    ["la salud de una aplicación", 200, "/desarrollo/api/healthz", []],
    ["la salud de Seguridad", 200, "/seguridad/api/healthz", []],
    ["la salud de HPS", 200, "/hps/api/healthz", []],
    ["la salud de Condor", 200, "/condor/api/healthz", []],
    ["la salud de APGEDYS", 200, "/apgedys/api/healthz", []],
    ["la redirección a falta de barra", 308, "/desarrollo", [SESION]],
    ["la redirección a la Lanzadera sin sesión", 302, "/desarrollo/", NAVEGADOR],
    ["401 de la puerta", 401, "/desarrollo/api/x", []],
    ["404 de una aplicación sin ajuste", 404, "/nc/", [SESION]],
    ["404 de riesgos sin ajuste", 404, "/riesgos/", [SESION]],
    ["404 de una ruta reservada", 404, "/-/consulta", []],
    ["400 de una ruta ambigua", 400, "/desarrollo//x", []],
    ["400 de una cabecera demasiado larga", 400, "/", [["X-Largo", "a".repeat(70_000)]]],
    ["502 de una aplicación parada", 502, "/otra/x", [SESION]],
    ["la tipografía", 200, "/-/letra/telefonica-sans-400.woff2", []],
    ["404 de la tipografía sin instalar", 404, "/-/letra/telefonica-sans-500.woff2", []],
  ] as [string, number, string, [string, string][]][])(
    "%s",
    async (_caso, estado, ruta, cabeceras) => {
      const r = await ir(ruta, cabeceras);
      expect(r.estado).toBe(estado);
      conSeguridad(r);
    },
  );

  it("405 de la tipografía", async () => {
    const r = await ir("/-/letra/telefonica-sans-400.woff2", [], "POST");
    expect([r.estado, valores(r, "allow")]).toEqual([405, ["GET, HEAD"]]);
    conSeguridad(r);
  });

  it("403 de la puerta, en la API y en una página", async () => {
    lanzadera.responder = (_req, res) => void res.writeHead(403).end();
    for (const cabeceras of [[SESION], [SESION, ...NAVEGADOR]] as [string, string][][]) {
      const r = await ir("/desarrollo/x", cabeceras);
      expect(r.estado).toBe(403);
      conSeguridad(r);
    }
  });

  it("503 cuando la Lanzadera no contesta a la consulta", async () => {
    lanzadera.responder = (_req, res) => void res.writeHead(500).end();
    const r = await ir("/desarrollo/api/x", [SESION]);
    expect(r.estado).toBe(503);
    conSeguridad(r);
  });

  it("5xx de la propia aplicación", async () => {
    comunes.responder = (_req, res) => void res.writeHead(500).end("falla");
    const r = await ir("/desarrollo/api/x", [SESION]);
    expect(r).toMatchObject({ estado: 500, cuerpo: expect.stringContaining("falla") });
    conSeguridad(r);
  });

  it("413 por un cuerpo mayor que el máximo", async () => {
    const envio = empezarPost(puerta.puerto, "/desarrollo/api/x", 56 * 1024 * 1024, 0, [SESION]);
    await expect.poll(envio.recibido, { timeout: 5_000 }).toMatch(/^HTTP\/1\.1 413 /);
    envio.cortar();
    const r = interpretar(await envio.respuesta);
    expect(r.estado).toBe(413);
    conSeguridad(r);
  });
});

describe("S2: Referrer-Policy", () => {
  it("por defecto, strict-origin-when-cross-origin", async () => {
    const r = await ir("/");
    expect(valores(r, "Referrer-Policy")).toEqual(["strict-origin-when-cross-origin"]);
  });

  it("si la Lanzadera ya envía la suya, vale la suya y no se repite", async () => {
    lanzadera.responder = (_req, res) => {
      res.setHeader("Referrer-Policy", "no-referrer");
      res.end("acceso");
    };
    const r = await ir("/acceso");
    expect(valores(r, "Referrer-Policy")).toEqual(["no-referrer"]);
    conSeguridad(r, { ...POR_DEFECTO, "referrer-policy": "no-referrer" });
  });
});

describe("S3: si la aplicación ya envía una, solo hay una, la suya", () => {
  it.each([
    ["X-Content-Type-Options", "nosniff", "x-content-type-options"],
    ["X-Frame-Options", "SAMEORIGIN", "x-frame-options"],
    ["Referrer-Policy", "origin", "referrer-policy"],
    ["Content-Security-Policy", "default-src 'none'", "content-security-policy"],
  ])("%s de una aplicación, que pasa por la consulta de sesión", async (nombre, valor, clave) => {
    comunes.responder = (_req, res) => {
      res.setHeader(nombre, valor);
      res.end("aplicacion");
    };
    const r = await ir("/desarrollo/api/x", [SESION]);
    expect(r.estado).toBe(200);
    conSeguridad(r, { ...POR_DEFECTO, [clave]: valor });
  });

  it("las cuatro a la vez, en la web de la Lanzadera", async () => {
    const propias = {
      "x-content-type-options": "nosniff",
      "x-frame-options": "SAMEORIGIN",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    };
    lanzadera.responder = (_req, res) => void res.writeHead(200, propias).end("pagina");
    conSeguridad(await ir("/pagina"), propias);
  });

  it("lo que diga la consulta de sesión no llega a la respuesta de la aplicación", async () => {
    lanzadera.responder = (_req, res) =>
      void res
        .writeHead(204, {
          "x-lanzadera-pase": PASE,
          "x-frame-options": "SAMEORIGIN",
          "referrer-policy": "no-referrer",
          "content-security-policy": "default-src *",
          "cache-control": "max-age=999",
        })
        .end();
    const r = await ir("/desarrollo/api/x", [SESION]);
    conSeguridad(r);
    expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
  });

  it("ni lo que diga la Lanzadera al rechazar la consulta", async () => {
    lanzadera.responder = (_req, res) =>
      void res
        .writeHead(401, { "x-frame-options": "SAMEORIGIN", "referrer-policy": "no-referrer" })
        .end();
    conSeguridad(await ir("/desarrollo/api/x"));
  });
});

describe("S4: la política de contenido", () => {
  it("es la esperada y no admite scripts en línea ni eval", async () => {
    const [csp = ""] = valores(await ir("/"), "Content-Security-Policy");
    expect(csp).toBe(CSP);
    for (const directiva of [
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
    ]) {
      expect(csp.split("; ")).toContain(directiva);
    }
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
  });
});

describe("S5: Cache-Control en las API", () => {
  it.each([
    ["la API de la Lanzadera", "/api/x", []],
    ["la API de una aplicación, tras la consulta", "/desarrollo/api/x", [SESION]],
    ["la API de Seguridad, tras la consulta", "/seguridad/api/x", [SESION]],
    ["la API de HPS, tras la consulta", "/hps/api/x", [SESION]],
    ["la API de Condor, tras la consulta", "/condor/api/x", [SESION]],
    ["la API de APGEDYS, tras la consulta", "/apgedys/api/x", [SESION]],
  ] as [string, string, [string, string][]][])(
    "%s lleva no-store si nadie lo ha puesto",
    async (_caso, ruta, cabeceras) => {
      const r = await ir(ruta, cabeceras);
      expect(r.estado).toBe(200);
      expect(valores(r, "Cache-Control")).toEqual(["no-store"]);
    },
  );

  it.each([
    ["la API de la Lanzadera", "/api/x", []],
    ["la API de una aplicación", "/desarrollo/api/x", [SESION]],
  ] as [string, string, [string, string][]][])(
    "si %s envía el suyo, se queda como está",
    async (_caso, ruta, cabeceras) => {
      const propio = (_req: unknown, res: import("node:http").ServerResponse) =>
        void res.writeHead(200, { "Cache-Control": "private, max-age=60" }).end("imagen");
      lanzadera.responder = (req, res) =>
        req.url === "/api/interno/pase" ? lanzaderaNormal(req, res) : propio(req, res);
      comunes.responder = propio;
      const r = await ir(ruta, cabeceras);
      expect(valores(r, "Cache-Control")).toEqual(["private, max-age=60"]);
    },
  );

  it("la salud no lleva Cache-Control, ni lo que no es API", async () => {
    for (const [ruta, cabeceras] of [
      ["/-/salud", []],
      ["/api/healthz", []],
      ["/desarrollo/api/healthz", []],
      ["/seguridad/api/healthz", []],
      ["/hps/api/healthz", []],
      ["/condor/api/healthz", []],
      ["/apgedys/api/healthz", []],
      ["/", []],
      ["/desarrollo/", [SESION]],
      ["/seguridad/", [SESION]],
      ["/hps/", [SESION]],
      ["/condor/", [SESION]],
      ["/apgedys/", [SESION]],
    ] as [string, [string, string][]][]) {
      expect(valores(await ir(ruta, cabeceras), "Cache-Control"), ruta).toEqual([]);
    }
  });

  it("lo estático conserva su caché", async () => {
    const larga = "public, max-age=31536000, immutable";
    const estatico: Falso["responder"] = (_req, res) =>
      void res.writeHead(200, { "Cache-Control": larga }).end("js");
    lanzadera.responder = (req, res) =>
      req.url === "/api/interno/pase" ? lanzaderaNormal(req, res) : estatico(req, res);
    comunes.responder = estatico;
    for (const [ruta, cabeceras] of [
      ["/assets/index-abc.js", []],
      ["/desarrollo/assets/index-abc.js", [SESION]],
    ] as [string, [string, string][]][]) {
      expect(valores(await ir(ruta, cabeceras), "Cache-Control"), ruta).toEqual([larga]);
    }
  });

  it("las respuestas de la puerta que ya llevaban no-store lo siguen llevando, una vez", async () => {
    const sinSesion = await ir("/desarrollo/api/x");
    expect(sinSesion.estado).toBe(401);
    expect(valores(sinSesion, "Cache-Control")).toEqual(["no-store"]);
    const redireccion = await ir("/desarrollo/", NAVEGADOR);
    expect(redireccion.estado).toBe(302);
    expect(valores(redireccion, "Cache-Control")).toEqual(["no-store"]);
    lanzadera.responder = (_req, res) => void res.writeHead(403).end();
    const sinAcceso = await ir("/desarrollo/x", [SESION, ...NAVEGADOR]);
    expect(sinAcceso.estado).toBe(403);
    expect(valores(sinAcceso, "Cache-Control")).toEqual(["no-store"]);
    lanzadera.responder = (_req, res) => void res.writeHead(500).end();
    const caida = await ir("/desarrollo/x", [SESION]);
    expect(caida.estado).toBe(503);
    expect(valores(caida, "Cache-Control")).toEqual(["no-store"]);
  });
});
