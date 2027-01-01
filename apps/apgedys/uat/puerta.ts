import {
  createServer,
  type IncomingMessage,
  request as pedir,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { pipeline } from "node:stream";

const PREFIJO = "/apgedys";
const PUERTO_CERRADO = 1;

export type ModoMarco = "contesta" | "no-esta" | "falla" | "invalido" | "lento";

const aplicacion = (clave: string, nombre: string, url: string | null) => ({ clave, nombre, url });
const APLICACIONES = [
  aplicacion("apgedys", "APGEDYS", "/apgedys/"),
  aplicacion("expedientes", "Expedientes", "/expedientes/"),
  aplicacion("riesgos", "Riesgos", null),
];

export type Puerta = {
  url: string;
  marco: ModoMarco;
  pase: () => Promise<string | undefined>;
  sesionCerrada: boolean;
  apiCaida: boolean;
  enviado: string | undefined;
  cerrar: () => void;
};

/**
 * Test gateway matching `apps/puerta`: strips `/apgedys`, never forwards cookies, replaces any
 * browser-provided pass header with its own signed pass, and simulates Lanzadera.
 */
export async function abrirPuerta(
  puertoApp: number,
  pase: () => Promise<string | undefined>,
): Promise<Puerta> {
  const atender = async (req: IncomingMessage, res: ServerResponse) => {
    const ruta = req.url ?? "/";
    if (ruta.startsWith("/desarrollo/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><title>Servicios comunes</title><h1>Servicios comunes de prueba</h1><p>Dirección: ${encodeURI(ruta)}</p>`,
      );
      return;
    }
    if (ruta === "/api/marco" && puerta.marco !== "no-esta") {
      if (puerta.marco === "lento") return;
      if (puerta.marco === "invalido") {
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end('{"aplicaciones":"ninguna"}');
        return;
      }
      const actual = await puerta.pase();
      const bien = puerta.marco === "contesta" && actual !== undefined;
      res.writeHead(bien ? 200 : 502, { "content-type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          persona: { nombre: "Persona Prueba01", cargo: "APGEDYS" },
          aplicaciones: APLICACIONES,
          suplantacion: null,
        }),
      );
      return;
    }
    if (!ruta.startsWith(`${PREFIJO}/`)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<!doctype html><title>Lanzadera</title><h1>Lanzadera de prueba</h1>");
      return;
    }
    const rutaApp = ruta.slice(PREFIJO.length);
    const esSalud = rutaApp === "/api/healthz";
    if (puerta.sesionCerrada && !esSalud) {
      if (req.headers["sec-fetch-mode"] === "navigate") {
        res.writeHead(302, { location: `/?volver=${ruta}`, "cache-control": "no-store" }).end();
        return;
      }
      res.writeHead(401, { "content-type": "application/json; charset=utf-8" });
      res.end('{"error":"Inicie sesión en la Lanzadera."}');
      return;
    }
    const {
      cookie: _cookie,
      authorization: _autorizacion,
      "x-lanzadera-pase": _pase,
      ...cabeceras
    } = req.headers;
    const propio = esSalud ? undefined : await puerta.pase();
    if (!esSalud) puerta.enviado = propio;
    if (propio) cabeceras["x-lanzadera-pase"] = propio;
    const destino = pedir(
      {
        host: "127.0.0.1",
        port: puerta.apiCaida && rutaApp.startsWith("/api/") ? PUERTO_CERRADO : puertoApp,
        method: req.method,
        path: rutaApp,
        headers: cabeceras,
      },
      (r) => {
        // The browser may have left already; piping into a closed response throws.
        if (res.destroyed) {
          r.destroy();
          return;
        }
        const { "set-cookie": _s, "x-lanzadera-pase": _p, ...salida } = r.headers;
        res.writeHead(r.statusCode ?? 502, salida);
        // Destroys the browser response when the application dies halfway.
        pipeline(r, res, () => {});
      },
    );
    destino.on("error", () => {
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html><h1>502 Bad Gateway</h1></html>");
    });
    req.pipe(destino);
  };
  const servidor = createServer((req, res) => {
    atender(req, res).catch(() => res.writeHead(502).end());
  });
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  const puerta: Puerta = {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    marco: "contesta",
    pase,
    sesionCerrada: false,
    apiCaida: false,
    enviado: undefined,
    cerrar: () => {
      servidor.close();
      servidor.closeAllConnections();
    },
  };
  return puerta;
}
