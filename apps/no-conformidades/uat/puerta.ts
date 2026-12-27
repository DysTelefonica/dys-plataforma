import {
  createServer,
  type IncomingMessage,
  request as pedir,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

const PREFIJO = "/nc";
/** Nadie escucha en el puerto 1: conectar falla, como con la aplicación parada. */
const PUERTO_CERRADO = 1;

/** Cómo contesta la Lanzadera a `/api/marco`: bien, con una página que no lo es, con un error, con otra cosa o nunca. */
export type ModoMarco = "contesta" | "no-esta" | "falla" | "invalido" | "lento";

const aplicacion = (clave: string, nombre: string, url: string | null) => ({ clave, nombre, url });
/** Las de quien ha entrado y las de la persona a la que se ve. */
const APLICACIONES = [
  aplicacion("nc", "No Conformidades", "/nc/"),
  aplicacion("expedientes", "Expedientes", "/expedientes/"),
  aplicacion("riesgos", "Riesgos", null),
];
const APLICACIONES_VISTA = [
  aplicacion("nc", "No Conformidades", "/nc/"),
  aplicacion("hps", "Solicitudes HPS", null),
];

export type Puerta = {
  url: string;
  marco: ModoMarco;
  /** El pase que añade a cada petición; `undefined` si no hay. */
  pase: () => Promise<string | undefined>;
  /** Con la sesión cerrada, la puerta contesta ella misma. */
  sesionCerrada: boolean;
  /** La aplicación deja de responder a la API. */
  apiCaida: boolean;
  /** El último pase que ha enviado a la aplicación. */
  enviado: string | undefined;
  cerrar: () => void;
};

/**
 * Una puerta de prueba con el contrato de la real (`apps/puerta`): quita el prefijo, no pasa cookies en ningún
 * sentido, descarta el pase y la autorización que traiga el navegador y pone su pase. La raíz hace de Lanzadera.
 *
 * La real corta antes a quien no tiene sesión o permiso. Esta deja pasar esas peticiones, para comprobar que la
 * aplicación las rechaza por sí misma; solo contesta como la real con `sesionCerrada`.
 */
export async function abrirPuerta(
  puertoApp: number,
  pase: () => Promise<string | undefined>,
): Promise<Puerta> {
  const atender = async (req: IncomingMessage, res: ServerResponse) => {
    const ruta = req.url ?? "/";
    // Los servicios comunes: una página mínima que enseña la dirección a la que se ha llegado.
    if (ruta.startsWith("/desarrollo/")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><title>Servicios comunes</title><h1>Servicios comunes de prueba</h1><p>Dirección: ${encodeURI(ruta)}</p>`,
      );
      return;
    }
    if (ruta === "/api/marco" && puerta.marco !== "no-esta") {
      if (puerta.marco === "lento") return; // No contesta nunca: la página se rinde pasado su plazo.
      if (puerta.marco === "invalido") {
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end('{"aplicaciones":"ninguna"}');
        return;
      }
      const pase = await puerta.pase();
      const bien = puerta.marco === "contesta" && pase !== undefined;
      const datos = Buffer.from(pase?.split(".")[1] ?? "", "base64url").toString("utf8");
      const vista = bien && JSON.parse(datos).suplantacion !== undefined;
      res.writeHead(bien ? 200 : 502, { "content-type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          persona: { nombre: "Persona de prueba", cargo: "Cargo de prueba" },
          aplicaciones: vista ? APLICACIONES_VISTA : APLICACIONES,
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
        const { "set-cookie": _s, "x-lanzadera-pase": _p, ...salida } = r.headers;
        res.writeHead(r.statusCode ?? 502, salida);
        r.pipe(res);
      },
    );
    destino.on("error", () => {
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
    enviado: undefined,
    cerrar: () => {
      servidor.close();
      servidor.closeAllConnections();
    },
  };
  return puerta;
}
