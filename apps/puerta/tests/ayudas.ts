import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inject } from "vitest";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim();

/** Lo que ha recibido un servidor de mentira, sin interpretar. */
export type Recibida = {
  metodo: string;
  url: string;
  cabeceras: [string, string][];
  cuerpo: string;
};

/** Todos los valores de una cabecera, uno por cada vez que aparece. */
export const valores = (r: { cabeceras: [string, string][] }, nombre: string) =>
  r.cabeceras.filter(([n]) => n.toLowerCase() === nombre.toLowerCase()).map(([, v]) => v);

export type Falso = {
  puerto: number;
  recibidas: Recibida[];
  responder: (req: IncomingMessage, res: ServerResponse) => void;
  /** Octetos de cuerpo recibidos hasta ahora, también de una petición sin terminar. */
  octetos: number;
  /** Si está, contesta en cuanto llegan las cabeceras, sin esperar el cuerpo. */
  alLlegar: Falso["responder"] | null;
  cerrar: () => Promise<void>;
};

/** Servidor que anota lo que le llega y contesta con `responder`, que cada prueba puede cambiar. */
export async function servidorFalso(responder: Falso["responder"]): Promise<Falso> {
  const falso = {
    recibidas: [] as Recibida[],
    responder,
    octetos: 0,
    alLlegar: null,
  } as unknown as Falso;
  const servidor: Server = createServer({ maxHeaderSize: 128 * 1024 }, (req, res) => {
    if (falso.alLlegar) return falso.alLlegar(req, res);
    const trozos: Buffer[] = [];
    req.on("data", (t: Buffer) => {
      falso.octetos += t.length;
      trozos.push(t);
    });
    req.on("end", () => {
      const cabeceras: [string, string][] = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        cabeceras.push([req.rawHeaders[i] ?? "", req.rawHeaders[i + 1] ?? ""]);
      }
      falso.recibidas.push({
        metodo: req.method ?? "",
        url: req.url ?? "",
        cabeceras,
        cuerpo: Buffer.concat(trozos).toString(),
      });
      falso.responder(req, res);
    });
  });
  await new Promise<void>((r) => servidor.listen(0, "0.0.0.0", r));
  falso.puerto = (servidor.address() as AddressInfo).port;
  falso.cerrar = () =>
    new Promise((r) => {
      servidor.closeAllConnections();
      servidor.close(() => r());
    });
  return falso;
}

/** La tabla de aplicaciones real con una más, `/otra/`, que no admite máquinas. */
function tablaConOtra(carpeta: string): string {
  const real = readFileSync(
    resolve(import.meta.dirname, "../nginx/aplicaciones.conf.template"),
    "utf8",
  );
  const conOtra = real
    .replace(/( {2}"~\^\/desarrollo.*\n)/, '$1  "~^/otra(/|$$)" otra;\n')
    .replace(/( {2}servicios-comunes "\$\{.*\n)/, "$1  otra $${PUERTA_OTRA};\n");
  if (!conOtra.includes("^/otra(") || !conOtra.includes("PUERTA_OTRA}"))
    throw new Error("La tabla de aplicaciones ha cambiado.");
  const ruta = join(carpeta, "aplicaciones.conf.template");
  writeFileSync(ruta, conOtra);
  return ruta;
}

export type Puerta = {
  puerto: number;
  registros: () => string;
  /** KiB que ocupa `/tmp` dentro de la puerta. */
  temporal: () => number;
  parar: () => void;
};

/**
 * Un volumen de Docker con esos ficheros. Las pruebas pueden correr dentro de un contenedor que habla con el Docker del
 * equipo: una carpeta montada por su ruta tendría que existir también en el equipo, y un volumen se llena con `docker cp`.
 */
function crearVolumenDeLetra(
  nombre: string,
  carpeta: string,
  ficheros: Record<string, Buffer | string>,
) {
  const volumen = `${nombre}-letra`;
  const origen = join(carpeta, "letra");
  mkdirSync(origen);
  for (const [fichero, contenido] of Object.entries(ficheros))
    writeFileSync(join(origen, fichero), contenido);
  docker("volume", "create", volumen);
  const ayudante = `${nombre}-ayudante`;
  docker("create", "--name", ayudante, "-v", `${volumen}:/letra`, inject("imagen"));
  try {
    docker("cp", `${origen}/.`, `${ayudante}:/letra`);
  } catch (e) {
    docker("volume", "rm", "-f", volumen);
    throw e;
  } finally {
    docker("rm", "-f", "-v", ayudante);
  }
  return volumen;
}

/** Arranca la imagen con el disco de solo lectura. */
export async function arrancarPuerta(ajustes: {
  lanzadera: string;
  comunes?: string;
  expedientes?: string;
  noConformidades?: string;
  riesgos?: string;
  seguridad?: string;
  hps?: string;
  condor?: string;
  apgedys?: string;
  otra?: string;
  /** La carpeta de la tipografía, con estos ficheros: `{}` es una carpeta vacía; sin ella, la carpeta no existe. */
  letra?: Record<string, Buffer | string>;
}): Promise<Puerta> {
  const nombre = `puerta-pruebas-${randomBytes(4).toString("hex")}`;
  const carpeta = mkdtempSync(join(tmpdir(), "puerta-"));
  const conOtra = ajustes.otra
    ? [
        ...["-e", `PUERTA_OTRA=${ajustes.otra}`],
        ...["-v", `${tablaConOtra(carpeta)}:/etc/nginx/puerta/aplicaciones.conf.template:ro`],
      ]
    : [];
  const volumen = ajustes.letra ? crearVolumenDeLetra(nombre, carpeta, ajustes.letra) : null;
  docker(
    ...["run", "-d", "--name", nombre, "--read-only", "--tmpfs", "/tmp", "--network"],
    ...[inject("red"), "-p", "127.0.0.1::8080", "-e", `PUERTA_LANZADERA=${ajustes.lanzadera}`],
    ...(ajustes.comunes ? ["-e", `PUERTA_SERVICIOS_COMUNES=${ajustes.comunes}`] : []),
    ...(ajustes.expedientes ? ["-e", `PUERTA_EXPEDIENTES=${ajustes.expedientes}`] : []),
    ...(ajustes.noConformidades
      ? ["-e", `PUERTA_NO_CONFORMIDADES=${ajustes.noConformidades}`]
      : []),
    ...(ajustes.riesgos ? ["-e", `PUERTA_RIESGOS=${ajustes.riesgos}`] : []),
    ...(ajustes.seguridad ? ["-e", `PUERTA_SEGURIDAD=${ajustes.seguridad}`] : []),
    ...(ajustes.hps ? ["-e", `PUERTA_HPS=${ajustes.hps}`] : []),
    ...(ajustes.condor ? ["-e", `PUERTA_CONDOR=${ajustes.condor}`] : []),
    ...(ajustes.apgedys ? ["-e", `PUERTA_APGEDYS=${ajustes.apgedys}`] : []),
    ...(volumen ? ["-v", `${volumen}:/etc/nginx/letra:ro`] : []),
    ...[...conOtra, inject("imagen")],
  );
  const registros = () => {
    const r = spawnSync("docker", ["logs", nombre], { encoding: "utf8" });
    return r.stdout + r.stderr;
  };
  const temporal = () => Number(docker("exec", nombre, "du", "-sk", "/tmp").split("\t")[0]);
  const parar = () => {
    docker("rm", "-f", "-v", nombre);
    if (volumen) docker("volume", "rm", "-f", volumen);
    rmSync(carpeta, { recursive: true, force: true });
  };
  try {
    const puerto = Number(docker("port", nombre, "8080/tcp").split("\n")[0]?.split(":").pop());
    for (let i = 0; i < 60; i++) {
      const r = await pedir(puerto, "GET", "/-/salud").catch(() => null);
      if (r?.estado === 200) return { puerto, registros, temporal, parar };
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("La puerta no arranca.");
  } catch (e) {
    const texto = registros();
    parar();
    throw new Error(`${e}\n${texto}`);
  }
}

/** Identificador del usuario con el que se ejecuta la imagen. */
export const usuarioDeLaImagen = () =>
  docker("run", "--rm", "--entrypoint", "id", inject("imagen"), "-u");

/** Ejecuta la imagen esperando que se niegue a arrancar. */
export function arranqueFallido(ajustes: Record<string, string>) {
  const variables = Object.entries(ajustes).flatMap(([n, v]) => ["-e", `${n}=${v}`]);
  return spawnSync("docker", ["run", "--rm", ...variables, inject("imagen")], {
    encoding: "utf8",
    timeout: 12_000,
  });
}

export type Respuesta = { estado: number; cabeceras: [string, string][]; cuerpo: string };

/** Petición por el socket: la ruta y las cabeceras llegan tal cual, sin que ningún cliente las arregle. */
export function pedir(
  puerto: number,
  metodo: string,
  ruta: string,
  cabeceras: [string, string][] = [],
  cuerpo = "",
): Promise<Respuesta> {
  const lineas = [
    `${metodo} ${ruta} HTTP/1.1`,
    ...(cabeceras.some(([n]) => n === "Host") ? [] : ["Host: puerta.invalid"]),
    "Connection: close",
    ...cabeceras.map(([n, v]) => `${n}: ${v}`),
    ...(cuerpo ? [`Content-Length: ${Buffer.byteLength(cuerpo)}`] : []),
  ];
  return new Promise((bien, mal) => {
    const s = connect(puerto, "127.0.0.1");
    const trozos: Buffer[] = [];
    s.on("connect", () => s.write(`${lineas.join("\r\n")}\r\n\r\n${cuerpo}`));
    s.on("data", (t: Buffer) => trozos.push(t));
    s.on("error", mal);
    s.on("close", () => {
      const texto = Buffer.concat(trozos).toString();
      const corte = texto.indexOf("\r\n\r\n");
      if (corte < 0) return mal(new Error("Sin respuesta."));
      const [primera = "", ...resto] = texto.slice(0, corte).split("\r\n");
      bien({
        estado: Number(primera.split(" ")[1]),
        cabeceras: resto.map((l) => {
          const i = l.indexOf(":");
          return [l.slice(0, i), l.slice(i + 1).trim()];
        }),
        cuerpo: texto.slice(corte + 4),
      });
    });
  });
}

/** Empieza un POST de `total` octetos y envía solo los primeros `ahora`: la petición queda a medias. */
export function empezarPost(
  puerto: number,
  ruta: string,
  total: number,
  ahora: number,
  cabeceras: [string, string][] = [],
): {
  respuesta: Promise<string>;
  recibido: () => string;
  seguir: (octetos: number) => void;
  cortar: () => void;
} {
  const s = connect(puerto, "127.0.0.1");
  let texto = "";
  const respuesta = new Promise<string>((bien) => {
    s.on("data", (t: Buffer) => {
      texto += t.toString();
    });
    // Si la puerta contesta antes de tiempo, puede cerrar mientras aún se envía.
    s.on("error", () => bien(texto));
    s.on("close", () => bien(texto));
  });
  const extra = cabeceras.map(([nombre, valor]) => `${nombre}: ${valor}\r\n`).join("");
  s.write(
    `POST ${ruta} HTTP/1.1\r\nHost: puerta.invalid\r\nContent-Length: ${total}\r\n${extra}\r\n`,
  );
  s.write(Buffer.alloc(ahora, "a"));
  const seguir = (octetos: number) => void s.write(Buffer.alloc(octetos, "a"));
  return { respuesta, recibido: () => texto, seguir, cortar: () => s.destroy() };
}
