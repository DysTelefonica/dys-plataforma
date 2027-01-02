import {
  createServer,
  type IncomingMessage,
  request as pedir,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

const PREFIJO = "/condor";
const PUERTO_CERRADO = 1;

export type ModoMarco = "contesta" | "no-esta" | "falla" | "invalido" | "lento";

const aplicacion = (clave: string, nombre: string, url: string | null) => ({ clave, nombre, url });
const APLICACIONES = [
  aplicacion("condor", "Condor", "/condor/"),
  aplicacion("expedientes", "Expedientes", "/expedientes/"),
  aplicacion("riesgos", "Riesgos", null),
];

export type Puerta = {
  url: string;
  marco: ModoMarco;
  pase: () => Promise<string | undefined>;
  sesionCerrada: boolean;
  apiCaida: boolean;
  /** End of the only address of the API that fails. */
  rutaCaida: string | undefined;
  /** What the server would say when the address of `rutaCaida` cannot read a file; without it, the page of the gateway. */
  textoCaida: string | undefined;
  /** The API does not answer until it ends. */
  espera: Promise<void> | undefined;
  enviado: string | undefined;
  cerrar: () => void;
};

/**
 * Test gateway matching `apps/puerta`: strips `/condor`, never forwards cookies, replaces any
 * browser-provided pass header with its own signed pass, and simulates Lanzadera + servicios-comunes.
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
          persona: { nombre: "Persona Prueba01", cargo: "Condor" },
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
    const esApi = rutaApp.startsWith("/api/");
    if (esApi) await puerta.espera;
    const caida =
      puerta.apiCaida || (puerta.rutaCaida !== undefined && rutaApp.endsWith(puerta.rutaCaida));
    const destino = pedir(
      {
        host: "127.0.0.1",
        port: caida && esApi ? PUERTO_CERRADO : puertoApp,
        method: req.method,
        path: rutaApp,
        headers: cabeceras,
      },
      (r) => {
        const { "set-cookie": _s, "x-lanzadera-pase": _p, ...salida } = r.headers;
        res.writeHead(r.statusCode ?? 502, salida);
        r.pipe(res);
      },
    );
    destino.on("error", () => {
      if (puerta.textoCaida) {
        res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: puerta.textoCaida }));
        return;
      }
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html><h1>502 Bad Gateway</h1></html>");
    });
    req.pipe(destino);
  };
  const servidor = createServer((req, res) => void atender(req, res));
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
  const puerta: Puerta = {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
    marco: "contesta",
    pase,
    sesionCerrada: false,
    apiCaida: false,
    rutaCaida: undefined,
    textoCaida: undefined,
    espera: undefined,
    enviado: undefined,
    cerrar: () => {
      servidor.close();
      servidor.closeAllConnections();
    },
  };
  return puerta;
}
