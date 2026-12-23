// El repositorio es público: ni backends ni copias de bases de datos, ni claves de conexión escritas.
// Revisa los ficheros versionados y nunca muestra el valor encontrado.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASE_DE_DATOS = /\.(?:accdb|accde|accdr|laccdb|mdb|mde|ldb|bak|dump|backup|sqlite3?|db)$/i;
// Clave literal en una cadena de conexión. Se admiten variables y marcadores.
const CLAVE_CONEXION = /(?:^|[;"'\s])(?:PWD|DATABASE PASSWORD)\s*=\s*([^;"'\s`)]+)/gi;
const MARCADOR = /^(?:$|\*+|\.{3}|…|["'&+]|<|\$|%|\{|\[|x{3,}$|process\.|env)/i;

export function comprobarPublico(raiz, ficheros) {
  const infracciones = [];
  for (const fichero of ficheros) {
    if (BASE_DE_DATOS.test(fichero)) {
      infracciones.push({ fichero, motivo: "backend o copia de base de datos" });
      continue;
    }
    const ruta = join(raiz, fichero);
    if (!existsSync(ruta) || !statSync(ruta).isFile()) continue;
    const contenido = readFileSync(ruta);
    if (contenido.includes(0)) continue;
    contenido.toString("utf8").split(/\r?\n/).forEach((linea, i) => {
      if ([...linea.matchAll(CLAVE_CONEXION)].some((m) => !MARCADOR.test(m[1]))) {
        infracciones.push({ fichero: `${fichero}:${i + 1}`, motivo: "clave escrita en una cadena de conexión" });
      }
    });
  }
  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const ficheros = execFileSync("git", ["ls-files", "-z"], { cwd: raiz, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\0")
    .filter(Boolean);
  const infracciones = comprobarPublico(raiz, ficheros);
  for (const i of infracciones) console.error(`PÚBLICO ${i.fichero}: ${i.motivo}`);
  if (infracciones.length) process.exit(1);
  console.log(`Repositorio público: ${ficheros.length} ficheros revisados, correctos.`);
}
