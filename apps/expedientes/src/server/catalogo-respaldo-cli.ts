import { readFile, writeFile } from "node:fs/promises";
import type { Kysely } from "kysely";
import {
  ErrorRespaldo,
  exportarCatalogo,
  importarCatalogo,
  leerRespaldo,
} from "./catalogo-respaldo.js";
import { escribirTraslado, leerParaTrasladar } from "./catalogo-trasladar.js";
import { loadDatabaseUrl } from "./config.js";
import { createDb, type Database } from "./db.js";

// Uso: node dist/server/catalogo-respaldo-cli.js exportar|importar|comprobar|trasladar <fichero.json>
//   exportar:  vuelca el catálogo al fichero.
//   comprobar: lee el fichero con el esquema real y muestra sus recuentos (no usa la base).
//   importar:  restaura el fichero sin pisar datos más recientes.
//   trasladar: escribe las respuestas vigentes en el formato que importa servicios-comunes; solo lee la base
//              y no pisa un fichero existente. Si alguna persona no tiene identificador válido, no escribe nada.
// Solo imprime recuentos: el fichero contiene respuestas de personas reales.
const [orden, fichero] = process.argv.slice(2);
if (
  (orden !== "exportar" &&
    orden !== "importar" &&
    orden !== "comprobar" &&
    orden !== "trasladar") ||
  !fichero
) {
  console.error(
    "Uso: catalogo-respaldo-cli (exportar|importar|comprobar|trasladar) <fichero.json>",
  );
  process.exit(2);
}

/** Solo clase y código (SQLSTATE, errno): el mensaje de PostgreSQL puede incluir valores de las filas. */
function describir(error: unknown): string {
  if (!(error instanceof Error)) return "error desconocido";
  const codigo = (error as { code?: unknown }).code;
  return `${error.name}${typeof codigo === "string" ? ` [${codigo}]` : ""}`;
}

let db: Kysely<Database> | undefined;
let escribiendoFichero = false;
try {
  if (orden === "comprobar") {
    const r = leerRespaldo(await readFile(fichero, "utf8"));
    console.log(
      `respaldo: comprobadas ${r.respuestas.length} respuestas y ${r.cierres.length} cierres`,
    );
  } else {
    let url: string;
    try {
      url = loadDatabaseUrl();
    } catch {
      throw new ErrorRespaldo("Falta DATABASE_URL (o no es válida); no se ha hecho nada.");
    }
    db = createDb(url);
    if (orden === "trasladar") {
      const lectura = await leerParaTrasladar(db);
      if (lectura.sinIdentificador.length > 0) {
        for (const p of lectura.sinIdentificador) {
          console.error(`respaldo: usuario ${p.usuario}: ${p.motivo}`);
        }
        throw new ErrorRespaldo(
          `${lectura.sinIdentificador.length} persona(s) no se pueden trasladar; no se ha escrito ningún fichero.`,
        );
      }
      if (lectura.fichero.personas.length === 0) {
        console.log(
          "respaldo: no hay personas con respuestas ni cierres que trasladar; no se ha escrito ningún fichero",
        );
      } else {
        await escribirTraslado(fichero, lectura.fichero);
        console.log(
          `respaldo: trasladadas ${lectura.fichero.personas.length} personas, ${lectura.respuestas} respuestas y ${lectura.cierres} cierres`,
        );
      }
    } else if (orden === "exportar") {
      const respaldo = await exportarCatalogo(db);
      escribiendoFichero = true;
      await writeFile(fichero, `${JSON.stringify(respaldo, null, 2)}\n`, { mode: 0o600 });
      console.log(
        `respaldo: exportadas ${respaldo.respuestas.length} respuestas y ${respaldo.cierres.length} cierres`,
      );
    } else {
      const respaldo = leerRespaldo(await readFile(fichero, "utf8"));
      const n = await importarCatalogo(db, respaldo);
      console.log(
        `respaldo: importadas ${n.respuestas} respuestas y ${n.cierres} cierres; conservadas (más recientes o iguales): ${n.conservadasRespuestas} respuestas y ${n.conservadasCierres} cierres`,
      );
    }
  }
} catch (error) {
  if (error instanceof ErrorRespaldo) {
    console.error(`respaldo: ${error.message}`);
  } else {
    const consecuencia = escribiendoFichero
      ? "el fichero puede haber quedado incompleto; no lo uses"
      : orden === "importar"
        ? "la importación es una sola transacción: no ha quedado nada a medias"
        : orden === "trasladar"
          ? "la base no se ha modificado"
          : "no se ha escrito ningún fichero";
    console.error(`respaldo: error inesperado (${describir(error)}); ${consecuencia}.`);
  }
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
