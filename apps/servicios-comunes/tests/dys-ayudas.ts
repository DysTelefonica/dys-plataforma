import type { Fetch } from "../src/cli/cliente.js";
import { ejecutar } from "../src/cli/dys/ejecutar.js";
import { ErrorInstalador } from "../src/cli/dys/instalar.js";
import type {
  Almacen,
  Credencial,
  EntornoDys,
  Instalador,
  PathUsuario,
  SincronizadorGit,
} from "../src/cli/dys/tipos.js";
import type { Dato, Orden } from "../src/shared/ordenes.js";
import { type Banco, PNG, type Quien } from "./tablero-ayudas.js";

/*
 * Lo que comparten las pruebas de `dys`: una Lanzadera y su puerta de mentira (sirve `/api/token/yo`, rechaza toda
 * petición con cookie, quita `Authorization` y reenvía a cada aplicación lo que va bajo su base, con el pase del token), el tablero real
 * detrás de una de ellas y una aplicación inventada («fichas») cuyas órdenes `dys` no ha visto nunca.
 */

export const DIRECCION = "https://lanzadera.example";
/** Un token inventado con la forma real: `dys_` y 32 bytes en base64url. */
export const TOKEN = `dys_${"Pr0b4Inv3nt4d0".padEnd(42, "z")}Q`;
export const AHORA = new Date("2026-12-28T10:00:00.000Z");

/** Si un texto lleva algo que una terminal obedecería: escapes, avisos, nulos, retornos de carro o cambios de dirección. */
export const conPeligrosos = (texto: string): boolean =>
  [..."\u001b\u0007\u0000\u202e\r"].some((c) => texto.includes(c));

export type Pet = {
  url: string;
  metodo: string;
  cabeceras: Record<string, string>;
  cuerpo?: string;
  redirect?: string;
  credentials?: string;
};
type Servir = (
  metodo: string,
  ruta: string,
  cuerpo: string | undefined,
  cabeceras: Record<string, string>,
) => Response | Promise<Response>;

export const json = (estado: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { "content-type": "application/json", ...cabeceras },
  });

export const yoPorDefecto = (cambios: Record<string, unknown> = {}) => ({
  version: 1,
  persona: { nombre: "Persona Prueba01" },
  token: {
    nombre: "PC de casa",
    caduca: "2027-12-28T00:00:00Z",
    ambitos: ["tablero.tareas:leer", "fichas:leer"],
  },
  versionMinima: "0.1.0",
  aplicaciones: [
    { clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" },
    { clave: "fichas", nombre: "Fichas", base: "/fichas/" },
  ],
  ...cambios,
});

export type Lanzadera = {
  fetch: Fetch;
  peticiones: Pet[];
  /** Lo que `/api/token/yo` responde: cámbiese para cada prueba. */
  yo: { cuerpo: unknown; fallo?: Response };
  /** Cada aplicación por su base, sin el `/` final: `/fichas`. */
  aplicaciones: Map<string, Servir>;
  /** Las que llevan el token, en orden. */
  conToken(): Pet[];
  /** Lo que se publica bajo `/desarrollo/descargas/dys/`, por nombre de fichero. Sin nada, 404. */
  descargas: Map<string, () => Response>;
  /** Las peticiones a `/desarrollo/descargas/dys/`. */
  pedidasDeDescargas(): Pet[];
};

export const RUTA_DESCARGAS = "/desarrollo/descargas/dys/";

export function crearLanzadera(
  opciones: { yo?: unknown; tablero?: Banco; quien?: Quien; fichas?: EstadoFichas } = {},
): Lanzadera {
  const peticiones: Pet[] = [];
  const aplicaciones = new Map<string, Servir>();
  const descargas = new Map<string, () => Response>();
  const yo = { cuerpo: opciones.yo ?? yoPorDefecto() } as Lanzadera["yo"];
  if (opciones.tablero) {
    const b = opciones.tablero;
    aplicaciones.set("/desarrollo", async (metodo, ruta, cuerpo, cabeceras) => {
      // Como la Lanzadera: el pase es el del TOKEN de la persona, con los ámbitos que `/api/token/yo` dice que tiene
      // en esta aplicación; no el pase de su sesión en la web.
      const token = (yo.cuerpo as { token?: { nombre?: string; ambitos?: string[] } }).token;
      const payload =
        cuerpo !== undefined && cabeceras["content-type"]?.includes("application/json")
          ? JSON.parse(cuerpo)
          : cuerpo;
      const r = await b.pedirConToken(
        opciones.quien ?? "admin",
        {
          id: 5,
          nombre: token?.nombre ?? "Token de prueba",
          ambitos: (token?.ambitos ?? []).filter((a) => a.startsWith("tablero.")),
        },
        metodo as "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
        ruta,
        payload,
      );
      return new Response(r.rawPayload as unknown as BodyInit, {
        status: r.statusCode,
        headers: { "content-type": String(r.headers["content-type"] ?? "application/json") },
      });
    });
  }
  if (opciones.fichas) aplicaciones.set("/fichas", servirFichas(opciones.fichas));

  const fetch: Fetch = async (url, init) => {
    const cabeceras = Object.fromEntries(new Headers(init?.headers).entries());
    const cuerpo = typeof init?.body === "string" ? init.body : undefined;
    peticiones.push({
      url,
      metodo: init?.method ?? "GET",
      cabeceras,
      ...(cuerpo !== undefined && { cuerpo }),
      redirect: init?.redirect,
      credentials: init?.credentials,
    });
    const u = new URL(url);
    if (u.origin !== DIRECCION) return json(404, { error: "Otro servidor." });
    // Lo público no admite ni token ni cookies: una petición con cualquiera de los dos es un fallo de quien la hace.
    if (u.pathname.startsWith(RUTA_DESCARGAS)) {
      if (cabeceras.authorization !== undefined || cabeceras.cookie !== undefined)
        return json(400, { error: "Con credenciales." });
      const publicar = descargas.get(u.pathname.slice(RUTA_DESCARGAS.length));
      return publicar ? publicar() : json(404, { error: "No existe." });
    }
    // La puerta no admite cookies junto a un token, y a las aplicaciones solo les llega el pase de la persona.
    if (cabeceras.cookie !== undefined) return json(400, { error: "Con cookie." });
    if (cabeceras.authorization !== `Bearer ${TOKEN}`)
      return json(401, { codigo: "token_desconocido" });
    if (u.pathname === "/api/token/yo") return yo.fallo ?? json(200, yo.cuerpo);
    for (const [prefijo, servir] of aplicaciones) {
      if (u.pathname.startsWith(`${prefijo}/`))
        return servir(
          init?.method ?? "GET",
          u.pathname.slice(prefijo.length) + u.search,
          cuerpo,
          cabeceras,
        );
    }
    return json(404, { error: "No existe." });
  };
  return {
    fetch,
    peticiones,
    yo,
    aplicaciones,
    conToken: () => peticiones.filter((p) => p.cabeceras.authorization !== undefined),
    descargas,
    pedidasDeDescargas: () =>
      peticiones.filter((p) => new URL(p.url).pathname.startsWith(RUTA_DESCARGAS)),
  };
}

/* ---- la aplicación inventada ---- */

type Ficha = { numero: number; titulo: string; estado: string; etiquetas: string[]; notas: object };
export type EstadoFichas = {
  ordenes: unknown[];
  fichas: Ficha[];
  /** Una respuesta propia para una ruta (con su consulta), o `undefined` para seguir como siempre. */
  forzar?: (ruta: string, metodo?: string, cuerpo?: string) => Response | undefined;
};

const dato = (nombre: string, donde: "ruta" | "consulta", extra: Partial<Dato> = {}): Dato => ({
  nombre,
  tipo: "texto",
  requerido: false,
  donde,
  ayuda: `El dato ${nombre}.`,
  limites: {},
  ...extra,
});

export const ordenFicha = (nombre: string, extra: Partial<Orden> = {}): Orden => ({
  nombre,
  explicacion: `Hace ${nombre}.`,
  cuando: "Cuando haga falta.",
  parte: "fichas",
  nivel: "leer",
  confirmacionFuerte: false,
  metodo: "GET",
  ruta: "/api/fichas",
  devuelve: ["application/json"],
  datos: [],
  ejemplo: { ruta: {}, consulta: {} },
  siguientes: [],
  ...extra,
});

const NUMERO = dato("numero", "ruta", {
  tipo: "entero",
  requerido: true,
  limites: { minimo: 1, maximo: 9999 },
});

export const ORDENES_FICHAS: Orden[] = [
  ordenFicha("listar-fichas", {
    explicacion: "Lista las fichas.",
    datos: [
      dato("estado", "consulta", { limites: { valores: ["abierta", "cerrada"] } }),
      dato("etiquetas", "consulta", {
        tipo: "lista",
        limites: { largoMax: 3 },
        elemento: { largoMax: 10 },
      }),
      dato("limite", "consulta", { tipo: "entero", limites: { minimo: 1, maximo: 50 } }),
      dato("revisar", "consulta", { tipo: "booleano" }),
    ],
    ejemplo: { ruta: {}, consulta: { estado: "abierta", etiquetas: "uno,dos" } },
    siguientes: ["ver-ficha", "crear-ficha"],
  }),
  ordenFicha("ver-ficha", {
    explicacion: "Enseña una ficha.",
    ruta: "/api/fichas/:numero",
    datos: [NUMERO],
    ejemplo: { ruta: { numero: "5" }, consulta: {} },
    siguientes: ["ver-adjunto", "archivar-ficha", "ver-fecha"],
  }),
  ordenFicha("ver-adjunto", {
    explicacion: "Descarga el adjunto de una ficha.",
    ruta: "/api/fichas/:numero/adjuntos/:adjunto",
    devuelve: ["image/png"],
    datos: [NUMERO, dato("adjunto", "ruta", { tipo: "entero", requerido: true })],
    ejemplo: { ruta: { numero: "5", adjunto: "2" }, consulta: {} },
    siguientes: ["ver-ficha"],
  }),
  ordenFicha("ver-fecha", {
    explicacion: "Enseña una ficha en una fecha.",
    ruta: "/api/fichas/:numero/fecha",
    datos: [NUMERO, dato("dia", "consulta", { requerido: true })],
    ejemplo: { ruta: { numero: "5" }, consulta: { dia: 'con comillas "raras" y $dolares' } },
    siguientes: [],
  }),
  ordenFicha("crear-ficha", {
    explicacion: "Crea una ficha.",
    nivel: "cambiar",
    metodo: "POST",
    datos: [{ ...dato("titulo", "consulta"), donde: "cuerpo", requerido: true }],
    ejemplo: { ruta: {}, consulta: {}, cuerpo: { titulo: "Nueva" } },
  }),
  ordenFicha("archivar-ficha", {
    explicacion: "Archiva una ficha.",
    nivel: "cambiar",
    metodo: "POST",
    ruta: "/api/fichas/:numero/archivar",
    datos: [NUMERO],
    ejemplo: { ruta: { numero: "5" }, consulta: {} },
  }),
];

export const estadoFichas = (ordenes: unknown[] = ORDENES_FICHAS): EstadoFichas => ({
  ordenes: [...ordenes],
  fichas: Array.from({ length: 30 }, (_, i) => ({
    numero: i + 1,
    titulo: `Ficha ${i + 1}`,
    estado: "abierta",
    etiquetas: ["uno", "dos"],
    notas: { a: 1, b: [1, 2, 3] },
  })),
});

function servirFichas(est: EstadoFichas): Servir {
  return (metodo, ruta, cuerpo) => {
    const propia = est.forzar?.(ruta, metodo, cuerpo);
    if (propia) return propia;
    const u = new URL(ruta, "https://interno.invalid");
    if (u.pathname === "/api/ordenes") return json(200, { version: 1, ordenes: est.ordenes });
    if (u.pathname === "/api/fichas" && metodo === "GET") return json(200, est.fichas);
    if (u.pathname === "/api/fichas" && metodo === "POST") {
      const datos = cuerpo ? (JSON.parse(cuerpo) as { titulo?: string }) : {};
      const numero = (est.fichas.at(-1)?.numero ?? 0) + 1;
      const creada: Ficha = {
        numero,
        titulo: datos.titulo ?? "Sin título",
        estado: "abierta",
        etiquetas: [],
        notas: {},
      };
      est.fichas.push(creada);
      return json(201, creada);
    }
    const archivar = /^\/api\/fichas\/(\d+)\/archivar$/.exec(u.pathname);
    if (archivar && metodo === "POST") {
      const f = est.fichas.find((x) => x.numero === Number(archivar[1]));
      if (!f) return json(404, { error: "No existe esa ficha." });
      f.estado = "cerrada";
      return json(200, f);
    }
    if (/^\/api\/fichas\/\d+\/adjuntos\/\d+$/.test(u.pathname))
      return new Response(PNG as unknown as BodyInit, {
        status: 200,
        headers: { "content-type": "image/png" },
      });
    const m = /^\/api\/fichas\/(\d+)(?:\/fecha)?$/.exec(u.pathname);
    if (m) {
      const f = est.fichas.find((x) => x.numero === Number(m[1]));
      return f ? json(200, f) : json(404, { error: "No existe esa ficha." });
    }
    return json(404, { error: "No existe." });
  };
}

/* ---- el entorno de `dys` ---- */

export type AlmacenPrueba = Almacen & { actual: Credencial | undefined; quitados: number };

export function almacenEnMemoria(inicial?: Credencial): AlmacenPrueba {
  const a: AlmacenPrueba = {
    actual: inicial,
    quitados: 0,
    leer: async () => a.actual,
    guardar: async (c) => {
      a.actual = c;
    },
    quitar: async () => {
      const habia = a.actual !== undefined;
      a.actual = undefined;
      a.quitados += 1;
      return habia;
    },
  };
  return a;
}

export type InstaladorPrueba = Instalador & {
  path: PathUsuario | undefined;
  escrituras: number;
  /** Si se pone, leer o escribir el Path falla como falla el registro. */
  fallarLectura: boolean;
  fallarEscritura: boolean;
};

/** El Path de usuario en memoria, con su tipo, para probar `instalar` en cualquier sistema. */
export function instaladorEnMemoria(carpeta: string, path?: PathUsuario): InstaladorPrueba {
  const i: InstaladorPrueba = {
    carpeta,
    path,
    escrituras: 0,
    fallarLectura: false,
    fallarEscritura: false,
    leerPath: async () => {
      if (i.fallarLectura) throw new ErrorInstalador("No se puede leer.");
      return i.path;
    },
    escribirPath: async (nuevo) => {
      if (i.fallarEscritura) throw new ErrorInstalador("No se puede escribir.");
      i.path = nuevo;
      i.escrituras += 1;
    },
  };
  return i;
}

export type Salida = { codigo: number; out: string; err: string };

export type OpcionesCorrer = {
  almacen?: Almacen;
  terminal?: boolean;
  pedirToken?: () => Promise<string>;
  ahora?: () => Date;
  /** Sin él, este equipo no es Windows. */
  instalador?: Instalador;
  /** El fichero que se ejecuta. */
  programa?: string;
  /** Consulta git/GitHub para `dys sincronizar`. */
  sincronizador?: SincronizadorGit;
};

/** Ejecuta `dys` en este proceso con la Lanzadera de mentira. Sin otra cosa, quien llama ya ha entrado. */
export async function correr(
  argumentos: string[],
  lanzadera: Lanzadera,
  opciones: OpcionesCorrer = {},
): Promise<Salida> {
  let out = "";
  let err = "";
  const entorno: EntornoDys = {
    fetch: lanzadera.fetch,
    out: (t) => {
      out += t;
    },
    err: (t) => {
      err += t;
    },
    ahora: opciones.ahora ?? (() => AHORA),
    instalador: opciones.instalador,
    programa: opciones.programa ?? "dys.cjs",
    almacen: opciones.almacen ?? almacenEnMemoria({ direccion: DIRECCION, token: TOKEN }),
    terminal: opciones.terminal ?? false,
    pedirToken:
      opciones.pedirToken ??
      (async () => {
        throw new Error("no debía pedirse el token");
      }),
    ...(opciones.sincronizador !== undefined && { sincronizador: opciones.sincronizador }),
  };
  const codigo = await ejecutar(argumentos, entorno);
  return { codigo, out, err };
}

/** Los argumentos de un ejemplo declarado, tal como los escribiría quien lo copia. */
export function argumentosDeEjemplo(orden: Orden): string[] {
  const pares = { ...orden.ejemplo.ruta, ...orden.ejemplo.consulta };
  return Object.entries(pares).flatMap(([k, v]) => [`--${k}`, v]);
}
