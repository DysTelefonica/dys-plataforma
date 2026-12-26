import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Kysely } from "kysely";
import {
  ErrorImportacion,
  ejecutarImportacion,
  interpretarFichero,
  personasSchema,
  prepararImportacion,
  respuestasSchema,
} from "./catalogo-importar.js";
import { cargarCatalogos } from "./catalogos.js";
import type { Salida } from "./clientes-orden.js";
import { CLAVE_APLICACION, ErrorConfiguracion, loadDatabaseUrl } from "./config.js";
import { createDb, type Database } from "./db.js";

// Importa en este servicio las respuestas de un catálogo dadas en otra aplicación, para quien opera el servidor:
//   importar-catalogo <aplicacion> --respuestas <fichero> --personas <fichero> [--aplicar]
// Sin --aplicar hace todas las comprobaciones y cuenta lo que haría, pero no escribe nada. Los ficheros y los
// argumentos se validan antes de abrir la base. Códigos de salida: 0 bien, 1 error o importación rechazada, 2 uso
// incorrecto.
export const USO = `Uso: importar-catalogo <aplicacion> --respuestas <fichero> --personas <fichero> [--aplicar]`;

/** Un fallo de uso: se imprime el mensaje y la ayuda, y sale con 2. */
class ErrorUso extends Error {}

/** Solo clase y código (SQLSTATE, errno): el mensaje de PostgreSQL puede incluir valores de las filas. */
function describir(error: unknown): string {
  if (!(error instanceof Error)) return "error desconocido";
  const codigo = (error as { code?: unknown }).code;
  return `${error.name}${typeof codigo === "string" ? ` [${codigo}]` : ""}`;
}

function leerArgumentos(argumentos: string[]) {
  const { values, positionals } = parseArgs({
    args: argumentos,
    allowPositionals: true,
    options: {
      respuestas: { type: "string", multiple: true },
      personas: { type: "string", multiple: true },
      aplicar: { type: "boolean" },
    },
  });
  const [aplicacion, ...sobran] = positionals;
  if (!aplicacion || sobran.length > 0 || !CLAVE_APLICACION.test(aplicacion)) {
    throw new ErrorUso("Hace falta <aplicacion>, con la clave de una aplicación.");
  }
  // Repetida, valdría solo la última y la otra se perdería sin avisar.
  const unFichero = (opcion: "respuestas" | "personas"): string => {
    const [ruta, ...otras] = values[opcion] ?? [];
    if (!ruta) throw new ErrorUso(`Falta --${opcion}.`);
    if (otras.length > 0) throw new ErrorUso(`--${opcion} solo puede ponerse una vez.`);
    return ruta;
  };
  return {
    aplicacion,
    respuestas: unFichero("respuestas"),
    personas: unFichero("personas"),
    aplicar: values.aplicar === true,
  };
}

function leerTexto(ruta: string, nombre: string): string {
  try {
    return readFileSync(ruta, "utf8");
  } catch {
    throw new ErrorImportacion(`No se puede leer el fichero ${nombre}.`);
  }
}

/** Ejecuta la orden y devuelve el código de salida; nunca lanza. */
export async function ejecutarImportarCatalogo(
  argumentos: string[],
  env: NodeJS.ProcessEnv,
  salida: Salida,
  carpetaCatalogos?: string,
): Promise<number> {
  let db: Kysely<Database> | undefined;
  try {
    // Argumentos y ficheros se validan antes de abrir la base: un fallo aquí no la toca.
    const { aplicacion, respuestas, personas, aplicar } = leerArgumentos(argumentos);
    const datos = interpretarFichero(
      leerTexto(respuestas, "--respuestas"),
      respuestasSchema,
      "--respuestas",
    );
    const actuales = interpretarFichero(
      leerTexto(personas, "--personas"),
      personasSchema,
      "--personas",
    );
    let catalogos: ReturnType<typeof cargarCatalogos>;
    try {
      catalogos = cargarCatalogos(carpetaCatalogos);
    } catch (error) {
      if (error instanceof ErrorConfiguracion) throw new ErrorImportacion(error.message);
      throw error;
    }
    const plan = prepararImportacion(catalogos, aplicacion, datos, actuales);
    let url: string;
    try {
      url = loadDatabaseUrl(env);
    } catch {
      throw new ErrorImportacion("Falta DATABASE_URL (o no es válida); no se ha hecho nada.");
    }
    db = createDb(url);
    const r = await ejecutarImportacion(db, plan, aplicar);
    salida.out(
      aplicar
        ? r.personas > 0
          ? "Importación hecha."
          : "No había nada nuevo que importar: no se ha escrito nada."
        : "Simulación: no se ha escrito nada. Para importar de verdad, repita la orden con --aplicar.",
    );
    const verbo = aplicar ? "importadas" : "por importar";
    salida.out(`personas ${verbo}: ${r.personas}`);
    salida.out(`respuestas ${verbo}: ${r.respuestas}`);
    salida.out(`cierres ${aplicar ? "importados" : "por importar"}: ${r.cierres}`);
    salida.out(`personas que ya estaban: ${r.yaEstaban}`);
    return 0;
  } catch (error) {
    if (error instanceof ErrorUso) {
      salida.err(`importar-catalogo: ${error.message}\n${USO}`);
      return 2;
    }
    if (error instanceof ErrorImportacion) {
      salida.err(`importar-catalogo: ${error.message}`);
      return 1;
    }
    if ((error as { code?: unknown }).code?.toString().startsWith("ERR_PARSE_ARGS")) {
      salida.err(`importar-catalogo: una opción no existe o no lleva su valor.\n${USO}`);
      return 2;
    }
    salida.err(`importar-catalogo: error inesperado (${describir(error)}).`);
    return 1;
  } finally {
    await db?.destroy();
  }
}
