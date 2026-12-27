import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { type ClientRequest, type IncomingMessage, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import {
  abrirCarpeta,
  borrarFichero,
  ficheroDe,
  partesDe,
} from "../src/server/fichero-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "./ayudas.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const MB = 1024 * 1024;
const DOCUMENTOS = "/api/nc-proyecto/4/documentos";
const DE_TAREA = "/api/nc-proyecto/4/tareas/411/documentos";
const RUTAS = [
  ["POST", DOCUMENTOS],
  ["POST", DE_TAREA],
  ["PUT", `${DOCUMENTOS}/1`],
  ["DELETE", `${DOCUMENTOS}/1`],
] as const;

let base: string;
let carpeta: string;
let claves: Claves;
let app: FastifyInstance;
/** Nadie llega a conectarse a esta base: lo que se prueba aquí se decide antes. */
const crear = (env: Record<string, string | undefined>, conBase = true) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ...env }), {
    logger,
    ...(conBase && { db: createDb<Database>("postgres://localhost:1/ninguna", logger) }),
  });
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "nc-sin-base-"));
  carpeta = join(base, "Anexos");
  await mkdir(carpeta);
  claves = await crearClaves();
  app = await crear({ ANEXOS_FS_RAIZ: carpeta, ANEXOS_MAX_MB: "1" });
});
afterAll(async () => {
  await app.close();
  await rm(base, { recursive: true });
});

const cabeceras = async (permisos: object = { EsUsuarioCalidad: true }) => ({
  [CABECERA_PASE]: await firmarPase(claves, permisos),
  "sec-fetch-site": "same-origin",
});
const mandar = async (
  method: "POST" | "PUT",
  url: string,
  campos: Record<string, string | File>,
  en = app,
) => {
  const { headers, payload } = await formulario(campos);
  const res = await en.inject({
    method,
    url,
    headers: { ...(await cabeceras()), ...headers },
    payload,
  });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const deTamano = (bytes: number) => new File([Buffer.alloc(bytes)], "grande.pdf");

const LLENO = {
  estado: 503,
  error:
    "Se están subiendo otros ficheros en este momento. No se ha guardado nada: espere un momento y vuelva a grabar.",
};
/** Con la máquina cargada, admitir o soltar una subida puede tardar más que el segundo de serie. */
const POCO_A_POCO = { timeout: 15_000 };
/** Subidas de verdad, por la red, contra el servidor de ese puerto. */
const subir = async (port: number) => {
  const headers = { ...(await cabeceras()), "content-type": "multipart/form-data; boundary=x" };
  /** Empieza una subida y deja el fichero a medias. */
  const empezar = (path: string, method = "POST") => {
    const peticion: ClientRequest = request({ port, path, method, headers });
    const respuesta = new Promise<{ estado?: number; error: string }>((si, no) => {
      peticion.on("error", no);
      peticion.on("response", async (r: IncomingMessage) => {
        const { error } = JSON.parse((await r.toArray()).join(""));
        si({ estado: r.statusCode, error });
      });
    });
    peticion.write("--x");
    return { peticion, respuesta };
  };
  /** Lo que responde, sin acabar de mandarla; si no responde, es que la ha admitido. */
  const queDice = ({ respuesta }: ReturnType<typeof empezar>) =>
    Promise.race([respuesta, new Promise((r) => setTimeout(r, 1_000, "admitida"))]);
  const unaMas = async () => {
    const una = empezar(DOCUMENTOS);
    const que = await queDice(una);
    una.respuesta.catch(() => {});
    una.peticion.destroy();
    return que;
  };
  /**
   * Ocupa un sitio, y no sigue hasta tenerlo. Si se prueba con otra a la vez, puede ser la otra la que se lo quede: esta
   * recibiría el 503 y ya nadie lo ocuparía.
   */
  const ocupar = async (path: string, method?: string) => {
    for (;;) {
      const una = empezar(path, method);
      if ((await queDice(una)) === "admitida") return una;
    }
  };
  return { ocupar, unaMas };
};

describe("escribir documentos, antes de llegar a la base", () => {
  it.each(RUTAS)("%s %s: un técnico recibe 403 sin que se lea el cuerpo", async (method, url) => {
    let leido = false;
    const payload = new Readable({
      read() {
        leido = true;
        this.push(null);
      },
    });
    const headers = {
      ...(await cabeceras({ EsUsuarioTecnico: true })),
      "content-type": "multipart/form-data; boundary=x",
    };
    const res = await app.inject({ method, url, headers, payload });
    expect([res.statusCode, leido]).toEqual([403, false]);
  });

  it.each(RUTAS)("%s %s: sin carpeta, o si no está montada, 503", async (method, url) => {
    for (const ANEXOS_FS_RAIZ of [undefined, join(base, "no-montada")]) {
      const otra = await crear({ ANEXOS_FS_RAIZ });
      const res = await otra.inject({ method, url, headers: await cabeceras() });
      expect([res.statusCode, res.json()]).toEqual([
        503,
        { error: "Los documentos no están disponibles en esta instalación." },
      ]);
      await otra.close();
    }
    expect(await readdir(base)).toEqual(["Anexos"]);
  });

  it.each(RUTAS)("%s %s: sin base de datos, 503", async (method, url) => {
    const otra = await crear({ ANEXOS_FS_RAIZ: carpeta }, false);
    const res = await otra.inject({ method, url, headers: await cabeceras() });
    expect([res.statusCode, res.json()]).toEqual([
      503,
      { error: "La edición no está disponible: esta instalación no tiene base de datos." },
    ]);
    await otra.close();
  });

  it.each([
    ["por un byte", MB + 1],
    ["por mucho", 3 * MB],
  ])("un fichero que pasa del máximo %s, 413 y lo dice", async (_caso, bytes) => {
    const grande = {
      estado: 413,
      cuerpo: { error: "El fichero supera el tamaño máximo de 1 MB." },
    };
    const fichero = deTamano(bytes);
    expect(await mandar("POST", DOCUMENTOS, { titulo: "Grande", fichero })).toMatchObject(grande);
    expect(await mandar("POST", DE_TAREA, { titulo: "Grande", fichero })).toMatchObject(grande);
    const evidencia = { datos: "{}", evidencia: fichero };
    const deAccion = "/api/nc-proyecto/4/acciones/41/tareas";
    expect(await mandar("POST", deAccion, evidencia)).toMatchObject(grande);
    expect(await readdir(carpeta)).toEqual([]);
  });

  it("tres subidas a la vez y ninguna más: la cuarta, 503 sin esperar su fichero, hasta que acaba o se corta una", {
    timeout: 60_000,
  }, async () => {
    const otra = await crear({ ANEXOS_FS_RAIZ: carpeta, ANEXOS_MAX_MB: "1" });
    await otra.listen({ port: 0, host: "127.0.0.1" });
    const { port } = otra.server.address() as AddressInfo;
    const { ocupar, unaMas } = await subir(port);
    const subidas = [
      await ocupar(DOCUMENTOS),
      await ocupar(DE_TAREA),
      await ocupar("/api/nc-proyecto/4/tareas/411", "PUT"),
    ];
    await expect.poll(unaMas, POCO_A_POCO).toEqual(LLENO);
    // Lo que no lleva fichero no espera.
    const { estado } = await fetch(`http://127.0.0.1:${port}/api/healthz`).then((r) => ({
      estado: r.status,
    }));
    expect(estado).toBe(200);

    subidas[0]?.respuesta.catch(() => {});
    subidas[0]?.peticion.destroy();
    const cuarta = await ocupar(DOCUMENTOS);
    await expect.poll(unaMas, POCO_A_POCO).toEqual(LLENO);

    // Mal formada: acaba en error, y también deja su sitio.
    cuarta.peticion.end("nada");
    expect(await cuarta.respuesta).toEqual({ estado: 400, error: "La petición no es válida." });
    await expect.poll(unaMas, POCO_A_POCO).toBe("admitida");
    for (const { peticion, respuesta } of subidas.slice(1)) {
      respuesta.catch(() => {});
      peticion.destroy();
    }
    await otra.close();
  });

  it("una subida que deja de mandar sin cerrarse pierde su sitio al pasar el plazo", {
    timeout: 60_000,
  }, async () => {
    const otra = await crear({ ANEXOS_FS_RAIZ: carpeta, ANEXOS_MAX_MB: "1" });
    expect(otra.server.requestTimeout).toBe(5 * 60 * 1000);
    // Node mira cada cierto tiempo las que han caducado, con el plazo que haya entonces.
    Object.assign(otra.server, { connectionsCheckingInterval: 100 });
    await otra.listen({ port: 0, host: "127.0.0.1" });
    const { ocupar, unaMas } = await subir((otra.server.address() as AddressInfo).port);
    const colgadas = [await ocupar(DOCUMENTOS), await ocupar(DOCUMENTOS), await ocupar(DE_TAREA)];
    for (const { respuesta } of colgadas) respuesta.catch(() => {});
    await expect.poll(unaMas, POCO_A_POCO).toEqual(LLENO);
    // Ya ocupan los tres sitios: ahora, un plazo que se pueda esperar.
    Object.assign(otra.server, { requestTimeout: 1_000, headersTimeout: 1_000 });
    await expect.poll(unaMas, POCO_A_POCO).toBe("admitida");
    for (const { peticion } of colgadas) peticion.destroy();
    await otra.close();
  });

  it("una tarea con evidencia, sin carpeta, 503", async () => {
    const otra = await crear({});
    const evidencia = { datos: "{}", evidencia: deTamano(1) };
    const { estado } = await mandar(
      "POST",
      "/api/nc-proyecto/4/acciones/41/tareas",
      evidencia,
      otra,
    );
    expect(estado).toBe(503);
    await otra.close();
  });

  it("un formulario que no se entiende, 400", async () => {
    const headers = {
      ...(await cabeceras()),
      "content-type": "multipart/form-data; boundary=x",
    };
    const res = await app.inject({ method: "POST", url: DOCUMENTOS, headers, payload: "nada" });
    expect([res.statusCode, res.json().error]).toEqual([400, "La petición no es válida."]);
  });
});

describe("el tamaño máximo", () => {
  it("es de 50 MB si no se dice otro", () => {
    expect(loadConfig({ NODE_ENV: "test" }).maxBytesAnexos).toBe(50 * MB);
    expect(loadConfig({ NODE_ENV: "test", ANEXOS_MAX_MB: "8" }).maxBytesAnexos).toBe(8 * MB);
    for (const ANEXOS_MAX_MB of ["0", "x", "1.5", "51"]) {
      expect(() => loadConfig({ NODE_ENV: "test", ANEXOS_MAX_MB })).toThrow();
    }
  });
});

describe("el fichero", () => {
  it.each([
    ["Informe v1.2.PDF", "Informe v1.2", "PDF"],
    ["sin", "sin", ""],
    [".pdf", "", "pdf"],
  ])("%s: su nombre y su extensión", (nombre, sinExtension, extension) => {
    expect(partesDe(nombre)).toEqual({ base: sinExtension, extension });
  });

  it("el que no se ha elegido llega sin nombre y no cuenta; uno vacío, sí", () => {
    const datos = new FormData();
    datos.append("ninguno", new File([], ""));
    datos.append("texto", "a.pdf");
    datos.append("vacio", new File([], "a.pdf"));
    expect(ficheroDe(datos, "ninguno")).toBeUndefined();
    expect(ficheroDe(datos, "texto")).toBeUndefined();
    expect(ficheroDe(datos, "vacio")?.size).toBe(0);
  });

  it("solo se borra uno de la propia carpeta, nunca por una ruta ni por un enlace", async () => {
    const raiz = join(base, "Borrar");
    const fuera = join(base, "fuera.pdf");
    await mkdir(join(raiz, "dentro"), { recursive: true });
    await writeFile(fuera, "fuera");
    await writeFile(join(raiz, "dentro", "a.pdf"), "dentro");
    await writeFile(join(raiz, "suyo.pdf"), "suyo");
    // Windows deja crear este tipo de enlace sin permisos especiales; en los demás es uno normal.
    await symlink(join(raiz, "dentro"), join(raiz, "enlace.pdf"), "junction");
    const donde = abrirCarpeta(raiz, MB);
    if (!donde) throw new Error("Falta la carpeta");
    const peligrosos = ["../fuera.pdf", "..\\fuera.pdf", fuera, "dentro/a.pdf", "dentro\\a.pdf"];
    for (const nombre of [...peligrosos, "..", ".", "", "suyo.pdf.", "enlace.pdf"]) {
      await expect(borrarFichero(donde, nombre), nombre).rejects.toMatchObject({
        causa: "clave-invalida",
      });
    }
    expect((await readdir(raiz)).toSorted()).toEqual(["dentro", "enlace.pdf", "suyo.pdf"]);
    expect(await readdir(join(raiz, "dentro"))).toEqual(["a.pdf"]);
    expect(await readdir(base)).toContain("fuera.pdf");
    await borrarFichero(donde, "suyo.pdf");
    // Que ya no esté no es un error.
    await borrarFichero(donde, "suyo.pdf");
    expect((await readdir(raiz)).toSorted()).toEqual(["dentro", "enlace.pdf"]);
    await rm(raiz, { recursive: true });
    await rm(fuera);
  });
});
