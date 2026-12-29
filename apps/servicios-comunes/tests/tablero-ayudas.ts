import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adaptadorAnexosFs, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { createLogger, type StructuredLogger } from "@dys/registro";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import type { OpcionesMaquinas } from "../src/server/maquinas.js";
import { crearMigrator } from "../src/server/migrator.js";
import type { LeerVersion } from "../src/server/version.js";
import {
  APLICACIONES,
  CABECERA_PASE,
  type Claves,
  crearClaves,
  entorno,
  firmarPase,
  type OpcionesPase,
} from "./ayudas.js";
import { jpeg, png } from "./imagenes-ayudas.js";

/** Imágenes mínimas pero completas: el servidor comprueba su estructura y les quita los metadatos al guardarlas. */
export const PNG = png();
export const JPEG = jpeg();

type Papel = { clave: string; permisos: string[] };
export type Persona = { nombre: string; sub: string; adminGeneral?: boolean; permisos: Papel[] };

const tramitador = (nombre: string, sub: string, clave: string, permiso: string): Persona => ({
  nombre,
  sub,
  permisos: [{ clave, permisos: [permiso] }],
});

/** Personas inventadas. alfa se tramita con EsUsuarioTecnico y beta con EsUsuarioCalidad (ayudas.ts). */
export const PERSONAS = {
  admin: { nombre: "Persona Prueba02", sub: "1", adminGeneral: true, permisos: [] },
  alfa: tramitador("Persona Prueba03", "2", "alfa", "EsUsuarioTecnico"),
  alfa2: tramitador("Persona Prueba04", "3", "alfa", "EsUsuarioTecnico"),
  beta: tramitador("Persona Prueba05", "4", "beta", "EsUsuarioCalidad"),
  sinPapel: { nombre: "Persona Prueba06", sub: "5", permisos: [] },
  sinAcceso: {
    nombre: "Persona Prueba07",
    sub: "6",
    permisos: [{ clave: "alfa", permisos: ["EsUsuarioTecnico", "EsUsuarioSinAcceso"] }],
  },
  // Tiene un permiso en alfa, pero no el de tramitador de alfa.
  otroPermiso: tramitador("Persona Prueba08", "7", "alfa", "EsUsuarioCalidad"),
} satisfies Record<string, Persona>;

export type Quien = keyof typeof PERSONAS;

export type Banco = {
  app: FastifyInstance;
  db: Kysely<Database>;
  raiz: string;
  claves: Claves;
  /** La versión que «devuelve» la aplicación evaluada; `null` simula que no responde o no trae commit. */
  version: { actual: string | null };
  /** Una petición de `quien`; `extra` ajusta su pase (suplantación) y `cabeceras` añade cabeceras. */
  pedir(
    quien: Quien,
    metodo: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    cuerpo?: object | Buffer,
    extra?: { pase?: OpcionesPase; cabeceras?: Record<string, string> },
  ): Promise<LightMyRequestResponse>;
  /**
   * Una petición como la reenvía la puerta con el pase de un token de `quien`: sin las cabeceras de un navegador
   * (`Sec-Fetch-Site`, `Origin`); `cabeceras` añade las que la prueba quiera (una cookie, por ejemplo).
   */
  pedirConToken(
    quien: Quien,
    token: TokenPrueba,
    metodo: "GET" | "HEAD" | "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    cuerpo?: object | Buffer,
    cabeceras?: Record<string, string>,
  ): Promise<LightMyRequestResponse>;
  /** Los ficheros que hay en el almacén de la prueba. */
  ficheros(): Promise<string[]>;
};

export type TokenPrueba = NonNullable<OpcionesPase["token"]>;

export type OpcionesBanco = {
  aplicaciones?: (Omit<(typeof APLICACIONES)[number], "permisoTramitador"> & {
    permisoTramitador: string | string[];
  })[];
  almacen?: PuertoAlmacenAnexos;
  leerVersion?: LeerVersion;
  /** Usa la lectura real del healthz configurado, en vez de la versión simulada. */
  versionReal?: boolean;
  logger?: StructuredLogger;
  ahora?: () => Date;
  /** Variables de entorno que se suman a las de la prueba (DESARROLLO_JWT_SECRET, TRUST_PROXY). */
  env?: Record<string, string>;
  /** Verificación del secreto y límites de la entrada de máquinas. */
  maquinas?: OpcionesMaquinas;
  /** Carpeta de los catálogos de funciones. */
  carpetaCatalogos?: string;
};

export type BaseDeDatos = { bd: BdTemporal<Kysely<Database>>; db: Kysely<Database> };

/** Una base propia del fichero de pruebas, migrada con las migraciones de la aplicación. */
export async function crearBaseDeDatos(): Promise<BdTemporal<Kysely<Database>>> {
  return crearBd<Kysely<Database>>({
    conectar: createDb,
    migrar: async (db) => {
      const { error } = await crearMigrator(db).migrateToLatest();
      if (error) throw error;
    },
  });
}

export async function vaciar(db: Kysely<Database>): Promise<void> {
  await sql`TRUNCATE desarrollo.tareas RESTART IDENTITY CASCADE`.execute(db);
}

/** La aplicación entera sobre la base dada, con identidad del pase, almacén temporal y versión controlada. */
export async function crearBanco(
  bd: BdTemporal<Kysely<Database>>,
  opciones: OpcionesBanco = {},
): Promise<{ banco: Banco; cerrar: () => Promise<void> }> {
  const claves = await crearClaves();
  const raiz = await mkdtemp(join(tmpdir(), "tablero-"));
  const version = { actual: "v1" as string | null };
  const logger =
    opciones.logger ??
    createLogger({ serviceName: "prueba", environment: "test", version: "test", enabled: false });
  const config = loadConfig(
    entorno({
      DATABASE_URL: bd.url,
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      SUPLANTACION_PERMITIDA: "1",
      ALMACEN_DIR: raiz,
      APLICACIONES: JSON.stringify(opciones.aplicaciones ?? APLICACIONES),
      ...opciones.env,
    }),
  );
  const app = await buildApp(config, {
    logger,
    db: bd.db,
    almacen: opciones.almacen ?? adaptadorAnexosFs(raiz),
    ...(!opciones.versionReal && {
      leerVersion: opciones.leerVersion ?? (async () => version.actual),
    }),
    ...(opciones.ahora && { ahora: opciones.ahora }),
    ...(opciones.maquinas && { maquinas: opciones.maquinas }),
    ...(opciones.carpetaCatalogos && { carpetaCatalogos: opciones.carpetaCatalogos }),
  });
  const banco: Banco = {
    app,
    db: bd.db,
    raiz,
    claves,
    version,
    async pedir(quien, metodo, url, cuerpo, extra = {}) {
      const persona: Persona = PERSONAS[quien];
      const pase = await firmarPase(claves, {
        nombre: persona.nombre,
        sub: persona.sub,
        adminGeneral: persona.adminGeneral ?? false,
        permisos: persona.permisos,
        ...extra.pase,
      });
      const peticion: InjectOptions = {
        method: metodo,
        url,
        // Como el navegador de una persona que usa la propia aplicación.
        headers: {
          [CABECERA_PASE]: pase,
          "sec-fetch-site": "same-origin",
          ...extra.cabeceras,
        },
      };
      if (Buffer.isBuffer(cuerpo)) peticion.payload = cuerpo;
      else if (cuerpo) peticion.payload = cuerpo;
      return app.inject(peticion);
    },
    async pedirConToken(quien, token, metodo, url, cuerpo, cabeceras = {}) {
      const persona: Persona = PERSONAS[quien];
      const pase = await firmarPase(claves, {
        nombre: persona.nombre,
        sub: persona.sub,
        adminGeneral: persona.adminGeneral ?? false,
        permisos: persona.permisos,
        token,
      });
      return app.inject({
        method: metodo,
        url,
        headers: { [CABECERA_PASE]: pase, ...cabeceras },
        ...(cuerpo && { payload: cuerpo }),
      });
    },
    async ficheros() {
      const carpetas = await readdir(join(raiz, "desarrollo")).catch(() => [] as string[]);
      const todos: string[] = [];
      for (const c of carpetas) {
        for (const f of await readdir(join(raiz, "desarrollo", c))) todos.push(`${c}/${f}`);
      }
      return todos;
    },
  };
  return {
    banco,
    cerrar: async () => {
      await app.close();
      await rm(raiz, { recursive: true, force: true });
    },
  };
}

/** Atajos de la API para preparar el estado de una prueba pasando por las rutas reales. */
export function atajos(b: Banco) {
  const alta = async (quien: Quien = "alfa", extra: object = {}) => {
    const res = await b.pedir(quien, "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "Filtro por estado",
      descripcion: "Quiero filtrar la bandeja por estado.",
      ...extra,
    });
    if (res.statusCode !== 201) throw new Error(`alta: ${res.statusCode} ${res.body}`);
    return res.json().id as number;
  };
  const paso = async (quien: Quien, metodo: "POST" | "PUT", url: string, cuerpo: object) => {
    const res = await b.pedir(quien, metodo, url, cuerpo);
    if (res.statusCode >= 300) throw new Error(`${url}: ${res.statusCode} ${res.body}`);
    return res.json();
  };
  const planificar = (id: number) =>
    paso("admin", "POST", `/api/tareas/${id}/planificar`, {
      fechaPrevista: "2027-01-10",
      motivo: "Entra en la siguiente entrega.",
    });
  const vincular = (id: number, tipo: "issue" | "pr", numero: number, repositorio?: string) =>
    paso("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo,
      numero,
      ...(repositorio && { repositorio }),
    });
  const issue = (id: number, numero: number, repositorio?: string) =>
    vincular(id, "issue", numero, repositorio);
  const pr = (id: number, numero: number, repositorio?: string) =>
    vincular(id, "pr", numero, repositorio);
  const aPrueba = (id: number) => paso("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
  /** Sin otra cosa, de la ronda en que está la tarea. */
  const ficha = async (id: number, cuerpo: object, quien: Quien = "alfa") =>
    paso(quien, "POST", `/api/tareas/${id}/ficha`, { ronda: (await detalle(id)).ronda, ...cuerpo });
  const detalle = async (id: number, quien: Quien = "admin") =>
    (await b.pedir(quien, "GET", `/api/tareas/${id}`)).json();

  /** Lleva una tarea nueva de alfa hasta la columna pedida por el camino permitido. */
  async function en(
    columna: "backlog" | "planificada" | "desarrollo" | "prueba" | "rechazada" | "aprobada",
  ) {
    const id = await alta();
    if (columna === "backlog") return id;
    await planificar(id);
    if (columna === "planificada") return id;
    await issue(id, 100);
    await pr(id, 200);
    if (columna === "desarrollo") return id;
    await aPrueba(id);
    if (columna === "prueba") return id;
    await ficha(id, {
      resultado: columna,
      probado: "Probado el flujo completo.",
      ...(columna === "rechazada" && { mal: "El filtro no recuerda la selección." }),
    });
    return id;
  }
  return { alta, planificar, vincular, issue, pr, aPrueba, ficha, detalle, en };
}
