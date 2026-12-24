import { parseArgs } from "node:util";
import type { Kysely } from "kysely";
import { ALCANCES } from "../shared/maquinas.js";
import {
  altaCliente,
  altaClienteSchema,
  ErrorClientes,
  listarClientes,
  revocarCliente,
  rotarCliente,
} from "./clientes.js";
import { loadDatabaseUrl } from "./config.js";
import { createDb, type Database } from "./db.js";

// Clientes de la entrada de máquinas, para quien opera el servidor:
//   alta <client_id> <nombre> --alcances leer,actualizar[,administrar] [--autorizado-por <nombre>]
//   rotar <client_id>      secreto nuevo (el anterior y los tokens ya emitidos dejan de valer) y caducidad reiniciada
//   revocar <client_id>    solo este cliente; los demás siguen funcionando
//   listar                 clientes, alcances y estado (nunca hashes ni secretos)
// `administrar` (crear, planificar, fechas y descartar) solo se concede aquí, con quién lo autoriza. El secreto se
// imprime una sola vez; la base guarda su hash. Códigos de salida: 0 bien, 1 error, 2 uso incorrecto.
export const USO = `Uso: clientes <orden>
  alta <client_id> <nombre> --alcances leer,actualizar[,administrar] [--autorizado-por <nombre>]
  rotar <client_id>
  revocar <client_id>
  listar`;

export type Salida = { out(texto: string): void; err(texto: string): void };

/** Un fallo de uso: se imprime el mensaje y la ayuda, y sale con 2. */
class ErrorUso extends Error {}

/** Solo clase y código (SQLSTATE, errno): el mensaje de PostgreSQL puede incluir valores de las filas. */
function describir(error: unknown): string {
  if (!(error instanceof Error)) return "error desconocido";
  const codigo = (error as { code?: unknown }).code;
  return `${error.name}${typeof codigo === "string" ? ` [${codigo}]` : ""}`;
}

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);

function alcancesDe(texto: string | undefined): string[] {
  if (texto === undefined) throw new ErrorUso("Falta --alcances.");
  const alcances = texto.split(",").map((a) => a.trim());
  const desconocido = alcances.find((a) => !(ALCANCES as readonly string[]).includes(a));
  if (desconocido !== undefined) {
    throw new ErrorUso(
      `Alcance desconocido «${desconocido}»: use ${ALCANCES.join(", ")} separados por comas.`,
    );
  }
  return alcances;
}

function leerAlta(argumentos: string[]) {
  const { values, positionals } = parseArgs({
    args: argumentos,
    allowPositionals: true,
    options: { alcances: { type: "string" }, "autorizado-por": { type: "string" } },
  });
  const [clientId, nombre, ...sobran] = positionals;
  if (!clientId || !nombre || sobran.length > 0) {
    throw new ErrorUso("Hacen falta <client_id> y <nombre> (entre comillas si lleva espacios).");
  }
  const datos = altaClienteSchema.safeParse({
    clientId,
    nombre,
    alcances: alcancesDe(values.alcances),
    autorizadoPor: values["autorizado-por"],
  });
  if (!datos.success) throw new ErrorUso(datos.error.issues[0]?.message ?? "Datos no válidos.");
  return datos.data;
}

function unClienteId(argumentos: string[]): string {
  const { positionals } = parseArgs({ args: argumentos, allowPositionals: true, options: {} });
  const [clientId, ...sobran] = positionals;
  if (!clientId || sobran.length > 0) throw new ErrorUso("Hace falta <client_id>.");
  return clientId;
}

/** Ejecuta una orden y devuelve el código de salida; nunca lanza. */
export async function ejecutarClientes(
  [orden, ...argumentos]: string[],
  env: NodeJS.ProcessEnv,
  salida: Salida,
  ahora: () => Date = () => new Date(),
): Promise<number> {
  const imprimirSecreto = (clientId: string, secreto: string, caducaEn: Date) => {
    salida.out(`cliente: ${clientId}`);
    salida.out(`el secreto caduca el ${dia(caducaEn)}: rótelo antes con «rotar».`);
    salida.out(`secreto (se muestra una sola vez; guárdelo ahora): ${secreto}`);
  };
  let db: Kysely<Database> | undefined;
  try {
    if (orden !== "alta" && orden !== "rotar" && orden !== "revocar" && orden !== "listar") {
      throw new ErrorUso("Falta una orden válida.");
    }
    // Los argumentos se validan antes de abrir la base: un fallo de uso no la toca.
    const alta = orden === "alta" ? leerAlta(argumentos) : undefined;
    const clientId = orden === "rotar" || orden === "revocar" ? unClienteId(argumentos) : undefined;
    if (orden === "listar" && argumentos.length > 0) {
      throw new ErrorUso("«listar» no lleva argumentos.");
    }
    let url: string;
    try {
      url = loadDatabaseUrl(env);
    } catch {
      throw new ErrorClientes("Falta DATABASE_URL (o no es válida); no se ha hecho nada.");
    }
    db = createDb(url);
    if (alta) {
      const { secreto, caducaEn } = await altaCliente(db, ahora, alta);
      salida.out(`alcances: ${ALCANCES.filter((a) => alta.alcances.includes(a)).join(",")}`);
      imprimirSecreto(alta.clientId, secreto, caducaEn);
    } else if (orden === "rotar" && clientId) {
      const { secreto, caducaEn } = await rotarCliente(db, ahora, clientId);
      imprimirSecreto(clientId, secreto, caducaEn);
    } else if (orden === "revocar" && clientId) {
      await revocarCliente(db, ahora, clientId);
      salida.out(`cliente: ${clientId}: revocado`);
    } else {
      const momento = ahora().getTime();
      for (const c of await listarClientes(db)) {
        const estado = c.revocado_en
          ? `revocado el ${dia(c.revocado_en)}`
          : c.secreto_caduca_en.getTime() <= momento
            ? "secreto caducado"
            : "activo";
        const autorizado = c.autorizado_por ? `; autorizado por ${c.autorizado_por}` : "";
        salida.out(
          `${c.client_id}\t${c.nombre}\t${c.alcances.join(",")}\t${estado}; el secreto caduca el ${dia(c.secreto_caduca_en)}${autorizado}`,
        );
      }
    }
    return 0;
  } catch (error) {
    if (error instanceof ErrorUso) {
      salida.err(`clientes: ${error.message}\n${USO}`);
      return 2;
    }
    if (error instanceof ErrorClientes) {
      salida.err(`clientes: ${error.message}`);
      return 1;
    }
    if ((error as { code?: unknown }).code?.toString().startsWith("ERR_PARSE_ARGS")) {
      salida.err(`clientes: ${(error as Error).message}\n${USO}`);
      return 2;
    }
    salida.err(`clientes: error inesperado (${describir(error)}).`);
    return 1;
  } finally {
    await db?.destroy();
  }
}
