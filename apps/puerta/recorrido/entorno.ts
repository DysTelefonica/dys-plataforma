import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { join, resolve } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { inject } from "vitest";
import type { Jwks } from "./aplicacion.js";

const azar = () => randomBytes(12).toString("hex");
export const VISITANTE = "203.0.113.9";
export const ADMIN = { correo: `a${azar()}@ejemplo.invalid`, clave: `clave-${azar()}` };

export type Respuesta = {
  estado: number;
  cabeceras: Record<string, string | string[] | undefined>;
  texto: string;
  octetos: Buffer;
};
/** Una cabecera a `undefined` no se envía: así se quita una de las que `ir` pone por defecto. */
export type Peticion = {
  metodo?: string;
  cabeceras?: Record<string, string | undefined>;
  cuerpo?: unknown;
};

function pedir(puerto: number, ruta: string, { metodo = "GET", cabeceras = {}, cuerpo }: Peticion) {
  const enBruto = Buffer.isBuffer(cuerpo);
  const datos = cuerpo === undefined || enBruto ? cuerpo : JSON.stringify(cuerpo);
  return new Promise<Respuesta>((bien, mal) => {
    const r = request(
      {
        ...{ host: "127.0.0.1", port: puerto, path: ruta, method: metodo, agent: false },
        headers: Object.fromEntries(
          Object.entries({
            ...(datos === undefined
              ? {}
              : {
                  "Content-Type": enBruto ? "application/octet-stream" : "application/json",
                  "Content-Length": Buffer.byteLength(datos),
                }),
            ...cabeceras,
          }).filter(([, valor]) => valor !== undefined),
        ),
      },
      (res) => {
        const trozos: Buffer[] = [];
        res.on("data", (t: Buffer) => trozos.push(t));
        res.on("error", mal);
        res.on("end", () =>
          bien({
            estado: res.statusCode ?? 0,
            cabeceras: res.headers,
            texto: Buffer.concat(trozos).toString(),
            octetos: Buffer.concat(trozos),
          }),
        );
      },
    );
    r.on("error", mal);
    r.end(datos);
  });
}

const EN_LA_PUERTA = {
  expedientes: { ajuste: "PUERTA_EXPEDIENTES", ruta: "/expedientes" },
  "servicios-comunes": { ajuste: "PUERTA_SERVICIOS_COMUNES", ruta: "/desarrollo" },
  "no-conformidades": { ajuste: "PUERTA_NO_CONFORMIDADES", ruta: "/nc" },
};

/** Lo que da el arranque de las pruebas (`global-setup`): quien levanta el entorno sin vitest lo pasa en `contexto`. */
export type Contexto = { imagen: string; red: string; anfitrion: string };
export type Opciones = {
  /** Con la función de tokens personales encendida para la persona administradora que se da de alta. */
  conTokens?: boolean;
  contexto?: Contexto;
  /** Dónde se publica la puerta, como en `docker run -p`; sin decir, un puerto libre solo en este equipo. */
  publicar?: string;
};

/** Levanta PostgreSQL, la Lanzadera y la puerta como en un despliegue. `aplicaciones` da los puertos de las mínimas;
 * con el nombre de una aplicación, detrás de la puerta va solo su imagen real. */
export async function levantar(
  aplicaciones:
    | ((jwks: Jwks) => Promise<{ comunes: number; expedientes: number }>)
    | "servicios-comunes"
    | "expedientes"
    | "no-conformidades",
  { conTokens = false, contexto, publicar = "127.0.0.1::8080" }: Opciones = {},
) {
  const marca = `recorrido-${randomBytes(4).toString("hex")}`;
  const imagen = `${marca}-lanzadera`;
  const raiz = resolve(import.meta.dirname, "../../..");
  const {
    red,
    imagen: imagenPuerta,
    anfitrion,
  } = contexto ?? {
    red: inject("red"),
    imagen: inject("imagen"),
    anfitrion: inject("anfitrion"),
  };
  const nombres = {
    bd: `${marca}-bd`,
    lanzadera: `${marca}-lanzadera`,
    puerta: `${marca}-puerta`,
    real: `${marca}-real`,
  };
  const imagenReal = `${marca}-imagen-real`;
  const real = typeof aplicaciones === "string" ? aplicaciones : null;
  /** Lo que escribió la Lanzadera antes de que se la sustituyera por otra con otra lista de personas. */
  const anteriores: string[] = [];
  const secretos = [azar(), `${azar()}${azar()}`, `${azar()}${azar()}`, ADMIN.clave];
  const [claveBd, claveSesion, claveMaquinas] = secretos;

  const docker = (...args: string[]) =>
    execFileSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
  const registros = (nombre: string) => {
    const r = spawnSync("docker", ["logs", nombre], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return r.stdout + r.stderr;
  };
  const parar = () => {
    spawnSync("docker", ["rm", "-f", "-v", ...Object.values(nombres)]);
    spawnSync("docker", ["volume", "rm", "-f", marca]);
    spawnSync("docker", ["rmi", "-f", imagen, imagenReal]);
  };
  const hasta = async (que: string, fn: () => Promise<boolean> | boolean) => {
    for (let i = 0; i < 120; i++) {
      if (await Promise.resolve(fn()).catch(() => false)) return;
      await esperar(500);
    }
    throw new Error(`No responde: ${que}.`);
  };

  /** La orden de las claves, con la carpeta en escritura solo mientras dura. */
  const claves = (...args: string[]) =>
    docker(
      ...["run", "--rm", "-v", `${marca}:/claves`, "-e", "PASE_CLAVES=/claves"],
      ...["--entrypoint", "node", imagen, "dist/server/claves-pase.js", ...args],
    );
  const jwks = (): Jwks =>
    JSON.parse(
      docker(
        ...["run", "--rm", "-v", `${marca}:/claves:ro`, "--entrypoint", "cat"],
        ...[imagen, "/claves/jwks.json"],
      ),
    );
  const psql = (orden: string, base = "lanzadera") =>
    docker("exec", nombres.bd, "psql", "-U", "lanzadera", "-d", base, "-tAc", orden);
  const volcar = (base: string) =>
    docker("exec", nombres.bd, "pg_dump", "-U", "lanzadera", "-d", base, "--no-owner");
  const arrancarLanzadera = (personas?: string) =>
    docker(
      ...["run", "-d", "--name", nombres.lanzadera, "--network", red, "-p", "127.0.0.1::8000"],
      ...["-e", `DATABASE_URL=postgres://lanzadera:${claveBd}@${nombres.bd}:5432/lanzadera`],
      ...["-e", `SESSION_SECRET=${claveSesion}`, "-e", "TRUST_PROXY=2", "-e", "MIGRAR_REPLICA=1"],
      ...["-e", "PASE_CLAVES=/claves", "-e", "APLICACIONES_WEB=expedientes=/expedientes/,nc=/nc/"],
      ...(personas ? ["-e", `TOKENS_PERSONAS=${personas}`] : []),
      ...["-v", `${marca}:/claves:ro`, imagen],
    );

  try {
    docker(
      ...["build", "-q", "-t", imagen, "-f", join(raiz, "apps/lanzadera/Dockerfile")],
      ...["--build-arg", "APP_COMMIT=recorrido", raiz],
    );
    docker("volume", "create", marca);
    docker(
      ...["run", "--rm", "--user", "0", "-v", `${marca}:/claves`, "--entrypoint", "chown"],
      ...[imagen, "node:node", "/claves"],
    );
    claves();

    docker(
      ...["run", "-d", "--name", nombres.bd, "--network", red, "-e", "POSTGRES_USER=lanzadera"],
      ...["-e", `POSTGRES_PASSWORD=${claveBd}`, "-e", "POSTGRES_DB=lanzadera"],
      ...["-e", "POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=es-ES", "postgres:16"],
    );
    // Por TCP: mientras se crea la base, PostgreSQL solo escucha en su socket.
    await hasta(
      "PostgreSQL",
      () =>
        spawnSync("docker", [
          ...["exec", nombres.bd, "pg_isready", "-h", "127.0.0.1", "-U", "lanzadera"],
        ]).status === 0,
    );
    arrancarLanzadera();
    let destinos: string[];
    if (typeof aplicaciones === "string") {
      docker(
        ...["build", "-q", "-t", imagenReal, "-f", join(raiz, `apps/${aplicaciones}/Dockerfile`)],
        ...["--build-arg", "APP_COMMIT=recorrido", raiz],
      );
      docker("exec", nombres.bd, "createdb", "-U", "lanzadera", "aplicacion");
      const evaluadas = [
        {
          ...{ clave: "expedientes", nombre: "Expedientes", repositorio: "ejemplo/ejemplo" },
          permisoTramitador: "EsUsuarioAdministrador",
        },
      ];
      docker(
        ...["run", "-d", "--name", nombres.real, "--network", red, "-e", "TRUST_PROXY=2"],
        ...["-e", `DATABASE_URL=postgres://lanzadera:${claveBd}@${nombres.bd}:5432/aplicacion`],
        ...["-e", `LANZADERA_JWKS=${JSON.stringify(jwks())}`, "-e", "SUPLANTACION_PERMITIDA=1"],
        ...{
          expedientes: [
            ...["-e", `SESSION_SECRET=${claveSesion}`, "-e", "MIGRAR_REPLICA=1"],
            ...["-e", "ANEXOS_ALMACEN=fs", "-e", "ANEXOS_FS_RAIZ=/tmp"],
          ],
          "servicios-comunes": [
            ...["-e", `APLICACIONES=${JSON.stringify(evaluadas)}`, "-e", "ALMACEN_DIR=/tmp"],
            ...["-e", `DESARROLLO_JWT_SECRET=${claveMaquinas}`],
          ],
          "no-conformidades": [],
        }[aplicaciones],
        imagenReal,
      );
      destinos = ["-e", `${EN_LA_PUERTA[aplicaciones].ajuste}=${nombres.real}:8000`];
    } else {
      const puertos = await aplicaciones(jwks());
      destinos = [
        ...["-e", `PUERTA_SERVICIOS_COMUNES=${anfitrion}:${puertos.comunes}`],
        ...["-e", `PUERTA_EXPEDIENTES=${anfitrion}:${puertos.expedientes}`],
      ];
    }
    docker(
      ...["run", "-d", "--name", nombres.puerta, "--network", red, "--read-only", "--tmpfs"],
      ...["/tmp", "-p", publicar, "-e", `PUERTA_LANZADERA=${nombres.lanzadera}:8000`],
      ...[...destinos, imagenPuerta],
    );
    const publicado = (nombre: string, puerto: number) =>
      Number(docker("port", nombre, `${puerto}/tcp`).split("\n")[0]?.split(":").pop());
    const puerta = publicado(nombres.puerta, 8080);

    /** Como el proxy de fuera: añade el protocolo y la dirección del visitante. */
    const ir = (ruta: string, { cabeceras, ...resto }: Peticion = {}) =>
      pedir(puerta, ruta, {
        ...resto,
        cabeceras: {
          Host: "lanzadera.invalid",
          "X-Forwarded-Proto": "https",
          "X-Forwarded-For": VISITANTE,
          "Sec-Fetch-Site": "same-origin",
          ...cabeceras,
        },
      });
    const lista = () =>
      hasta("la Lanzadera a través de la puerta", async () => {
        const r = await ir("/api/healthz");
        return r.estado === 200 && JSON.parse(r.texto).commit === "recorrido";
      });
    await lista();
    if (real) {
      const salud = `${EN_LA_PUERTA[real].ruta}/api/healthz`;
      await hasta(`${real} a través de la puerta`, async () => (await ir(salud)).estado === 200);
    }
    docker(
      ...["exec", "-e", `LANZADERA_ADMIN_EMAIL=${ADMIN.correo}`],
      ...["-e", "LANZADERA_ADMIN_NOMBRE=Administrador de pruebas"],
      ...["-e", `LANZADERA_ADMIN_PASSWORD=${ADMIN.clave}`, nombres.lanzadera],
      ...["node", "dist/server/alta-admin.js"],
    );

    /** Sustituye la Lanzadera por otra, con las mismas bases y claves, que da tokens a estas personas (`TOKENS_PERSONAS`). */
    const personasConToken = async (personas: string) => {
      anteriores.push(registros(nombres.lanzadera));
      docker("rm", "-f", nombres.lanzadera);
      arrancarLanzadera(personas);
      await lista();
    };
    /** El identificador en el legacy de la persona que dio de alta `alta-admin`: el que lleva `TOKENS_PERSONAS`. */
    const idAdmin = () =>
      psql(
        `SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${ADMIN.correo}'`,
      );
    if (conTokens) await personasConToken(idAdmin());

    return {
      ir,
      claves,
      jwks,
      psql,
      volcar,
      personasConToken,
      idAdmin,
      parar,
      secretos,
      /** Pregunta a la Lanzadera sin pasar por la puerta: en un despliegue, nadie de fuera puede. */
      directo: (ruta: string, cabeceras: Record<string, string>) =>
        pedir(publicado(nombres.lanzadera, 8000), ruta, { cabeceras }),
      reiniciarLanzadera: async () => {
        docker("restart", nombres.lanzadera);
        await lista();
      },
      pararLanzadera: () => docker("stop", nombres.lanzadera),
      pararAplicacion: () => docker("stop", nombres.real),
      /** Las órdenes con las que quien opera el servidor da de alta y revoca máquinas. */
      clientes: (...args: string[]) =>
        docker("exec", nombres.real, "node", "dist/server/clientes-cli.js", ...args),
      registros: () =>
        anteriores.join("") +
        registros(nombres.lanzadera) +
        registros(nombres.puerta) +
        (real ? registros(nombres.real) : ""),
    };
  } catch (e) {
    const texto = Object.values(nombres)
      .map((n) => `--- ${n}\n${registros(n).slice(-4000)}`)
      .join("\n");
    parar();
    throw new Error(`${e}\n${texto}`);
  }
}
export type Entorno = Awaited<ReturnType<typeof levantar>>;
