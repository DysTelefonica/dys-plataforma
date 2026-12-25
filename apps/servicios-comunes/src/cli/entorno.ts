import { readFileSync } from "node:fs";
import type { Valores } from "./analizar.js";
import { type Configuracion, ErrorCli, type Fetch } from "./cliente.js";
import type { Orden } from "./tipos.js";

/*
 * Todo lo que el CLI necesita del exterior llega aquí: el entorno, la red y la salida. Así las pruebas lo
 * ejecutan dentro del mismo proceso contra la aplicación real, y un ejecutable de Windows solo tendrá que
 * rellenar este objeto con lo de `process`.
 */
export type Entorno = {
  env: Record<string, string | undefined>;
  fetch: Fetch;
  /** Salida estándar. */
  out(texto: string): void;
  /** Error estándar. */
  err(texto: string): void;
  ahora(): Date;
  /** El contenido de `@dys/ui/variables.css`, incrustado al compilar. */
  variablesCss: string;
};

export type Resultado = {
  /** Lo que sale en la salida estándar con `--json`. */
  json: unknown;
  /** Lo que se lee sin `--json`. */
  texto: string[];
  /** Órdenes listas para copiar. */
  siguiente: string[];
  avisos?: string[];
  /** Código de salida si no es 0. */
  codigo?: 0 | 1;
};

export type Contexto = {
  entorno: Entorno;
  orden: Orden;
  valores: Valores;
  /** Los argumentos tal como llegaron, sin la orden (para repetirla sin `--simular`). */
  argv: readonly string[];
  /** Solo se crea cuando una orden necesita la red. */
  cliente(): import("./cliente.js").Cliente;
};

export const VARIABLES = {
  url: "DESARROLLO_URL",
  id: "DESARROLLO_CLIENT_ID",
  secreto: "DESARROLLO_CLIENT_SECRET",
  fichero: "DESARROLLO_CLIENT_SECRET_FILE",
} as const;

const AYUDA_VARIABLES = [
  "Pon estas variables de entorno (sin escribir el secreto en la orden):",
  `  ${VARIABLES.url}              dirección del servicio, p. ej. https://servidor.example/desarrollo`,
  `  ${VARIABLES.id}        el id del cliente que te dieron`,
  `  ${VARIABLES.secreto}   el secreto  (o ${VARIABLES.fichero} con la ruta de un fichero que lo contiene)`,
  "Después ejecuta: desarrollo comprobar",
];

/** Qué falta de la configuración, sin leer ni mostrar el secreto. */
export function faltas(env: Entorno["env"]): string[] {
  const f: string[] = [];
  if (!env[VARIABLES.url]?.trim()) f.push(`Falta ${VARIABLES.url} (la dirección del servicio).`);
  if (!env[VARIABLES.id]?.trim()) f.push(`Falta ${VARIABLES.id} (el id del cliente).`);
  const hayVar = Boolean(env[VARIABLES.secreto]);
  const hayFichero = Boolean(env[VARIABLES.fichero]?.trim());
  if (!hayVar && !hayFichero) {
    f.push(`Falta el secreto: define ${VARIABLES.secreto} o ${VARIABLES.fichero}.`);
  }
  if (hayVar && hayFichero) {
    f.push(`Hay dos secretos: usa solo uno, ${VARIABLES.secreto} o ${VARIABLES.fichero}.`);
  }
  return f;
}

/** La dirección debe ser http o https. */
export function direccionValida(texto: string): boolean {
  try {
    const u = new URL(texto);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Lee el secreto del fichero o de la variable. Nunca lo imprime: un fallo no lo cita. */
export function leerSecreto(env: Entorno["env"]): string {
  const ruta = env[VARIABLES.fichero]?.trim();
  if (ruta) {
    let texto: string;
    try {
      texto = readFileSync(ruta, "utf8");
    } catch {
      throw new ErrorCli(`No se puede leer el fichero del secreto (${VARIABLES.fichero}).`, 2, [
        "Comprueba la ruta y que tu usuario puede leerlo.",
      ]);
    }
    const s = texto.replace(/^\uFEFF/, "").trim();
    if (!s) throw new ErrorCli(`El fichero del secreto (${VARIABLES.fichero}) está vacío.`, 2);
    return s;
  }
  const s = env[VARIABLES.secreto]?.trim();
  if (!s) throw new ErrorCli(`${VARIABLES.secreto} está vacío.`, 2);
  return s;
}

export function leerConfiguracion(env: Entorno["env"]): Configuracion {
  const f = faltas(env);
  if (f.length > 0) throw new ErrorCli(f.join("\n"), 2, AYUDA_VARIABLES);
  const url = (env[VARIABLES.url] as string).trim();
  if (!direccionValida(url)) {
    throw new ErrorCli(`${VARIABLES.url} no es una dirección http o https válida.`, 2, [
      "Ejemplo: https://servidor.example/desarrollo",
    ]);
  }
  return {
    url,
    clientId: (env[VARIABLES.id] as string).trim(),
    secreto: leerSecreto(env),
  };
}
