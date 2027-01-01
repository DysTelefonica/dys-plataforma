import {
  createServer,
  type IncomingMessage,
  request as pedir,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

const PREFIJO = "/riesgos";
/** Port 1 has no listener, simulating an unreachable backend. */
const PUERTO_CERRADO = 1;

export type ModoMarco = "contesta" | "no-esta" | "falla" | "invalido" | "lento";

const aplicacion = (clave: string, nombre: string, url: string | null) => ({ clave, nombre, url });
const APLICACIONES = [
  aplicacion("riesgos", "Gestión de Riesgos", "/riesgos/"),
  aplicacion("nc", "No Conformidades", "/nc/"),
  aplicacion("expedientes", "Expedientes", "/expedientes/"),
];

export type RespuestaSimuladaApi = {
  estado: number;
  cuerpo: unknown;
  cabeceras?: Record<string, string>;
};

export type Puerta = {
  url: string;
  marco: ModoMarco;
  pase: () => Promise<string | undefined>;
  sesionCerrada: boolean;
  apiCaida: boolean;
  interceptarApi?: (
    rutaApp: string,
    metodo: string,
    cuerpo?: string,
    cabeceras?: IncomingMessage["headers"],
  ) => RespuestaSimuladaApi | undefined;
  enviado: string | undefined;
  cerrar: () => void;
};

/** Test gateway mirroring `apps/puerta`: strips `/riesgos`, injects `x-lanzadera-pase`, serves mock `/api/marco`. */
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
      const token = await puerta.pase();
      const bien = puerta.marco === "contesta" && token !== undefined;
      res.writeHead(bien ? 200 : 502, { "content-type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          persona: { nombre: "Persona de prueba", cargo: "Cargo de prueba" },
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
    let cuerpoBuf: Buffer | undefined;
    if (puerta.interceptarApi && rutaApp.startsWith("/api/")) {
      const metodo = req.method ?? "GET";
      if (metodo !== "GET" && metodo !== "HEAD") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        }
        cuerpoBuf = Buffer.concat(chunks);
      }
      const simulada = puerta.interceptarApi(
        rutaApp,
        metodo,
        cuerpoBuf ? cuerpoBuf.toString("utf8") : undefined,
        req.headers,
      );
      if (simulada) {
        res.writeHead(simulada.estado, {
          "content-type": "application/json; charset=utf-8",
          ...simulada.cabeceras,
        });
        res.end(
          typeof simulada.cuerpo === "string" ? simulada.cuerpo : JSON.stringify(simulada.cuerpo),
        );
        return;
      }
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
        const { "set-cookie": _s, "x-lanzadera-pase": _p, ...salida } = r.headers;
        res.writeHead(r.statusCode ?? 502, salida);
        r.pipe(res);
      },
    );
    destino.on("error", () => {
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html><h1>502 Bad Gateway</h1></html>");
    });
    if (cuerpoBuf !== undefined) {
      destino.end(cuerpoBuf);
    } else {
      req.pipe(destino);
    }
  };
  const servidor = createServer((req, res) => void atender(req, res));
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
