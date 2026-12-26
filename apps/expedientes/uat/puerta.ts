import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, createWriteStream, rmSync } from "node:fs";
import { createServer, request as pedir, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { crearLanzadera } from "../scripts/cert/pases";

/*
 * Expedientes detrás de una puerta de mentira que hace lo que la real: quita `/expedientes`, no deja pasar cookies
 * ni un pase que venga de fuera, y pone uno recién firmado a quien ha entrado. La aplicación es otra copia, compilada
 * para `/expedientes/`, sobre la misma base desechable que el resto de la UAT.
 */

const RAIZ = join(import.meta.dirname, "..");
const COMPILADA = join(RAIZ, "dist", "con-pase");
const PREFIJO = "/expedientes";

/** Cómo contesta la puerta a `/api/marco`: como la Lanzadera, con una página que no lo es, sin contestar o con un error. */
export type ModoMarco = "contesta" | "no-esta" | "lento" | "falla";

/** Las aplicaciones de la persona que ha entrado, y las de la persona a la que se ve en una suplantación. */
const APLICACIONES = [
  { clave: "expedientes", nombre: "Expedientes", url: "/expedientes/", estado: "web" },
  { clave: "nc", nombre: "No Conformidades", url: "/no-conformidades/", estado: "web" },
  { clave: "riesgos", nombre: "Riesgos", url: null, estado: "access" },
];
const APLICACIONES_VISTA = [
  { clave: "expedientes", nombre: "Expedientes", url: "/expedientes/", estado: "web" },
  { clave: "hps", nombre: "Solicitudes HPS", url: null, estado: "access" },
];

export type Puerta = {
  url: string;
  /** Quién ha entrado en la Lanzadera (lo que cambia respecto a un pase técnico); `null`, nadie. */
  entrar: (claims: Record<string, unknown> | null) => void;
  /** Las aplicaciones que la persona tramita en el tablero; `null`, los servicios comunes no están. */
  tramitar: (claves: string[] | null) => void;
  /** Qué contesta a `/api/marco`; por defecto `contesta`, como la Lanzadera real. */
  marco: (modo: ModoMarco) => void;
  /** Peticiones que han pasado por la puerta desde la última llamada, como `GET /api/me`. */
  peticiones: () => string[];
  cerrar: () => Promise<void>;
};

const escuchar = (servidor: Server) =>
  new Promise<number>((resolver) =>
    servidor.listen(0, "127.0.0.1", () => resolver((servidor.address() as AddressInfo).port)),
  );
const cerrarServidor = (servidor: Server) =>
  new Promise<void>((resolver) => {
    servidor.close(() => resolver());
    servidor.closeAllConnections();
  });

async function puertoLibre(): Promise<number> {
  const servidor = createServer();
  const puerto = await escuchar(servidor);
  await cerrarServidor(servidor);
  return puerto;
}

function compilar(): void {
  rmSync(COMPILADA, { recursive: true, force: true });
  execFileSync(
    "pnpm",
    ["exec", "vite", "build", "--outDir", "dist/con-pase/web", "--emptyOutDir"],
    { cwd: RAIZ, env: { ...process.env, BASE_WEB: `${PREFIJO}/` }, stdio: "ignore", shell: true },
  );
  for (const carpeta of ["server", "shared"])
    cpSync(join(RAIZ, "dist", carpeta), join(COMPILADA, carpeta), { recursive: true });
}

export async function abrirPuerta(): Promise<Puerta> {
  compilar();
  const lanzadera = crearLanzadera();
  let persona: Record<string, unknown> | null = null;
  let tramita: string[] | null = null;
  let modoMarco: ModoMarco = "contesta";
  let vistas: string[] = [];

  const puertoApp = await puertoLibre();
  const app: ChildProcess = spawn(process.execPath, [join(COMPILADA, "server", "index.js")], {
    cwd: RAIZ,
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: process.env.UAT_DATABASE_URL,
      SESSION_SECRET: randomBytes(32).toString("hex"),
      PORT: String(puertoApp),
      APP_COMMIT: "uat",
      TRUST_PROXY: "1",
      LANZADERA_JWKS: JSON.stringify(lanzadera.jwks),
      SUPLANTACION_PERMITIDA: "1",
      ANEXOS_ALMACEN: "fs",
      ANEXOS_FS_RAIZ: process.env.UAT_CARPETA_ANEXOS,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const registro = createWriteStream(join(import.meta.dirname, ".resultados", "app-con-pase.log"));
  app.stdout?.pipe(registro, { end: false });
  app.stderr?.pipe(registro, { end: false });

  const puerta = createServer((peticion, respuesta) => {
    const ruta = peticion.url ?? "/";
    if (ruta === "/desarrollo/api/me" && tramita) {
      respuesta.setHeader("content-type", "application/json");
      const aplicaciones = tramita.map((clave) => ({ clave }));
      respuesta.end(JSON.stringify({ adminGeneral: false, aplicaciones }));
      return;
    }
    if (ruta === "/api/marco" && modoMarco !== "no-esta") {
      if (modoMarco === "lento") return; // No contesta nunca: la página se rinde pasado su plazo.
      respuesta.setHeader("content-type", "application/json");
      if (modoMarco === "falla" || !persona) {
        respuesta.statusCode = modoMarco === "falla" ? 502 : 401;
        respuesta.end(JSON.stringify({ error: "No" }));
        return;
      }
      const suplantacion = persona.suplantacion as { modo: string } | undefined;
      respuesta.end(
        JSON.stringify({
          persona: { nombre: String(persona.nombre), cargo: "Cargo de prueba" },
          aplicaciones: suplantacion ? APLICACIONES_VISTA : APLICACIONES,
          suplantacion: suplantacion
            ? {
                modo: suplantacion.modo,
                nombre: String(persona.nombre),
                finPrevisto: "2099-01-01T00:00:00.000Z",
              }
            : null,
        }),
      );
      return;
    }
    if (ruta !== PREFIJO && !ruta.startsWith(`${PREFIJO}/`)) {
      respuesta.setHeader("content-type", "text/html; charset=utf-8");
      respuesta.end("<title>Lanzadera</title><h1>Lanzadera de prueba</h1>");
      return;
    }
    const interna = ruta.slice(PREFIJO.length) || "/";
    if (interna.startsWith("/api/"))
      vistas.push(`${peticion.method} ${interna.replace(/\?.*/, "")}`);
    const { cookie: _cookie, "x-lanzadera-pase": _pase, ...cabeceras } = peticion.headers;
    const pase = persona && { "x-lanzadera-pase": lanzadera.pase(persona)["x-lanzadera-pase"] };
    const haciaApp = pedir(
      {
        host: "127.0.0.1",
        port: puertoApp,
        method: peticion.method,
        path: interna,
        headers: { ...cabeceras, ...pase },
      },
      (deApp) => {
        respuesta.writeHead(deApp.statusCode ?? 502, deApp.headers);
        deApp.pipe(respuesta);
      },
    );
    haciaApp.on("error", () => respuesta.writeHead(502).end());
    peticion.pipe(haciaApp);
  });
  const url = `http://127.0.0.1:${await escuchar(puerta)}`;

  const cerrar = async () => {
    await cerrarServidor(puerta);
    app.kill();
    registro.end();
    rmSync(COMPILADA, { recursive: true, force: true });
  };
  for (let i = 0; ; i++) {
    const viva = await fetch(`http://127.0.0.1:${puertoApp}/api/healthz`).then(
      (r) => r.ok,
      () => false,
    );
    if (viva) break;
    if (i === 60) {
      await cerrar();
      throw new Error("La aplicación con pase no arranca: mira uat/.resultados/app-con-pase.log");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    url,
    entrar: (claims) => {
      persona = claims;
    },
    tramitar: (claves) => {
      tramita = claves;
    },
    marco: (modo) => {
      modoMarco = modo;
    },
    peticiones: () => {
      const hasta = vistas;
      vistas = [];
      return hasta;
    },
    cerrar,
  };
}
