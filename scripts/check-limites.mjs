// Límites entre módulos del monorepo (decisión D103 del blueprint).
// - Una aplicación (apps/<a>) no importa código de otra aplicación (apps/<b>).
// - Un paquete compartido (paquetes/<p>) no importa código de ninguna aplicación.
// Lo compartido se mueve a paquetes/ y se importa por su nombre de paquete.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSIONES = /\.(?:[cm]?[jt]sx?)$/;
const IGNORADAS = new Set(["node_modules", "dist", ".git", "coverage"]);
const IMPORTACION =
  /(?:\bimport\s+(?:[^'"]*?\sfrom\s+)?|\bexport\s+[^'"]*?\sfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

function ficheros(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    if (IGNORADAS.has(nombre)) continue;
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) salida.push(...ficheros(ruta));
    else if (EXTENSIONES.test(nombre)) salida.push(ruta);
  }
  return salida;
}

function modulos(raiz, carpeta) {
  const base = join(raiz, carpeta);
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((n) => statSync(join(base, n)).isDirectory())
    .map((n) => {
      const dir = join(base, n);
      const pj = join(dir, "package.json");
      const nombrePaquete = existsSync(pj) ? JSON.parse(readFileSync(pj, "utf8")).name : undefined;
      return { tipo: carpeta, nombre: n, dir, nombrePaquete };
    });
}

export function comprobarLimites(raiz) {
  const apps = modulos(raiz, "apps");
  const paquetes = modulos(raiz, "paquetes");
  const todos = [...apps, ...paquetes];
  const propietario = (ruta) =>
    todos.find((m) => ruta === m.dir || ruta.startsWith(m.dir + sep));
  const infracciones = [];

  for (const origen of todos) {
    for (const fichero of ficheros(origen.dir)) {
      const texto = readFileSync(fichero, "utf8");
      for (const m of texto.matchAll(IMPORTACION)) {
        const especificador = m[1];
        let destino;
        if (especificador.startsWith(".")) {
          destino = propietario(resolve(dirname(fichero), especificador));
        } else {
          destino = apps.find(
            (a) => a.nombrePaquete && (especificador === a.nombrePaquete || especificador.startsWith(a.nombrePaquete + "/")),
          );
        }
        if (!destino || destino.tipo !== "apps" || destino === origen) continue;
        infracciones.push({
          fichero: relative(raiz, fichero).split(sep).join("/"),
          especificador,
          motivo:
            origen.tipo === "apps"
              ? `apps/${origen.nombre} importa código de apps/${destino.nombre}`
              : `paquetes/${origen.nombre} importa código de apps/${destino.nombre}`,
        });
      }
    }
  }
  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = process.argv[2] ? resolve(process.argv[2]) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const infracciones = comprobarLimites(raiz);
  for (const i of infracciones) console.error(`LÍMITE ${i.fichero}: '${i.especificador}' (${i.motivo})`);
  if (infracciones.length) {
    console.error(`${infracciones.length} infracción(es). Lo compartido va en paquetes/.`);
    process.exit(1);
  }
  console.log("Límites entre módulos: correctos.");
}
