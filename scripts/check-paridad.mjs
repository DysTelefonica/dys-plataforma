// Compuerta de paridad con el legacy, en construcción.
// `apps/<app>/paridad.json` desglosa cada función del catálogo público en comportamientos, cada uno con su referencia
// al legacy y, o las pruebas que lo cubren, o la issue donde está pendiente. El estado se calcula; no se escribe.
// Por ahora solo comprueba que ese fichero está bien formado (R2).
// En modo de aviso (por defecto) los hallazgos no hacen fallar; con PARIDAD_MODO=exigente, sí (código 1).
// Lo que impide comprobar (modo o argumentos incorrectos) sale con 2 en los dos modos.
//
// Límites: todavía no compara con el catálogo ni con la base, y no comprueba que las pruebas declaradas existan, se
// ejecutaran ni pasaran: el estado que muestra es solo el declarado.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const TIPOS = ["servidor", "navegador"];
const FUNCION = /^[A-Z]+-\d+$/;
const COMPORTAMIENTO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCIA_LEGACY = /^[^\s:@][^:@]*:[1-9]\d* @ \S(?:.*\S)?$/;

const esObjeto = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const esTexto = (v) => typeof v === "string" && v.trim() !== "";
const hallazgo = (regla, fichero, id, mensaje) => ({ regla, fichero, id, mensaje });

function claveRepetida(texto) {
  const pila = [];
  for (const [parte, cadena, dosPuntos] of texto.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\]]/g)) {
    if (parte === "{" || parte === "[") pila.push(new Set());
    else if (parte === "}" || parte === "]") pila.pop();
    else if (dosPuntos) {
      const clave = JSON.parse(cadena);
      if (pila.at(-1).has(clave)) return clave;
      pila.at(-1).add(clave);
    }
  }
  return null;
}

/** Lee un JSON escrito a mano. `JSON.parse` se queda con la última clave repetida sin avisar: aquí es un error. */
export function leerJson(texto) {
  let datos;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new Error("no se puede leer como JSON");
  }
  const repetida = claveRepetida(texto);
  if (repetida !== null) throw new Error(`clave repetida «${repetida}»`);
  return datos;
}

/** R2. Devuelve `{ datos, hallazgos }`; `comportamientos` va por etiqueta (`ABC-001/caducada`). */
export function validarParidad(texto, fichero) {
  const hallazgos = [];
  const anotar = (id, mensaje) => hallazgos.push(hallazgo("R2", fichero, id, mensaje));
  const sinDesconocidos = (id, objeto, admitidos) => {
    for (const campo of Object.keys(objeto)) {
      if (!admitidos.includes(campo)) anotar(id, `campo desconocido «${campo}»; el estado se calcula, no se escribe`);
    }
  };
  let json;
  try {
    json = leerJson(texto);
  } catch (error) {
    anotar("", error.message);
    return { datos: null, hallazgos };
  }
  if (!esObjeto(json) || !esTexto(json.huella) || !esObjeto(json.funciones)) {
    anotar("", "debe ser un objeto con «huella» y «funciones»");
    return { datos: null, hallazgos };
  }
  sinDesconocidos("", json, ["huella", "funciones"]);
  const datos = { huella: json.huella, funciones: new Map(), comportamientos: new Map() };
  for (const [id, funcion] of Object.entries(json.funciones)) {
    if (!FUNCION.test(id)) anotar(id, "identificador de función no válido (ejemplo: ABC-001)");
    if (!esObjeto(funcion) || !esObjeto(funcion.comportamientos)) {
      anotar(id, "falta «comportamientos»");
      continue;
    }
    sinDesconocidos(id, funcion, ["comportamientos"]);
    const nombres = Object.entries(funcion.comportamientos);
    if (nombres.length === 0) anotar(id, "no tiene ningún comportamiento");
    datos.funciones.set(id, []);
    for (const [nombre, valor] of nombres) {
      const clave = `${id}/${nombre}`;
      if (!COMPORTAMIENTO.test(nombre)) anotar(clave, "nombre no válido: minúsculas, cifras y guiones");
      if (!esObjeto(valor)) {
        anotar(clave, "debe ser un objeto");
        continue;
      }
      sinDesconocidos(clave, valor, ["legacy", "pruebas", "pendiente"]);
      if (typeof valor.legacy !== "string" || !REFERENCIA_LEGACY.test(valor.legacy)) {
        anotar(clave, "«legacy» debe ser «<fichero>:<línea> @ <versión>»");
      }
      const { pruebas, pendiente } = valor;
      if (Object.hasOwn(valor, "pruebas") === Object.hasOwn(valor, "pendiente")) {
        anotar(clave, "debe tener o «pruebas» o «pendiente»: ni los dos ni ninguno");
      } else if (Object.hasOwn(valor, "pendiente")) {
        if (!Number.isSafeInteger(pendiente) || pendiente < 1) anotar(clave, "«pendiente» debe ser el número de la issue");
      } else if (
        !Array.isArray(pruebas) ||
        pruebas.length === 0 ||
        new Set(pruebas).size !== pruebas.length ||
        !pruebas.every((tipo) => TIPOS.includes(tipo))
      ) {
        anotar(clave, `«pruebas» debe ser una lista sin repetir de: ${TIPOS.join(", ")}`);
      }
      const comportamiento = { legacy: valor.legacy, pruebas: Array.isArray(pruebas) ? pruebas : [], pendiente };
      datos.funciones.get(id).push(comportamiento);
      datos.comportamientos.set(clave, comportamiento);
    }
  }
  return { datos: hallazgos.length === 0 ? datos : null, hallazgos };
}

/** Estado calculado con lo declarado: sin ninguna prueba de navegador, una función nunca está hecha. */
export function estadoDeFuncion(comportamientos) {
  const probados = comportamientos.filter((c) => c.pruebas.length > 0);
  if (probados.length === 0) return "pendiente";
  const completa = probados.length === comportamientos.length;
  return completa && probados.some((c) => c.pruebas.includes("navegador")) ? "hecha" : "parcial";
}

function leerFichero(raiz, ruta) {
  try {
    return readFileSync(join(raiz, ruta), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function comprobarArbol(raiz, app) {
  const fichero = `apps/${app}/paridad.json`;
  const texto = leerFichero(raiz, fichero);
  const { datos, hallazgos } = validarParidad(texto, fichero);
  const lineas = [];
  if (!datos) return { datos, hallazgos, lineas };
  lineas.push(app);
  for (const id of [...datos.funciones.keys()].sort()) {
    const suyos = datos.funciones.get(id);
    const probados = suyos.filter((c) => c.pruebas.length > 0).length;
    lineas.push(`  ${id}: ${estadoDeFuncion(suyos)} (${probados} de ${suyos.length} con pruebas declaradas)`);
  }
  return { datos, hallazgos, lineas };
}

/** Comprobación estática de todas las aplicaciones que tienen paridad.json. */
export function comprobarEstatico(raiz) {
  const apps = new Set();
  for (const entrada of readdirSync(join(raiz, "apps"), { withFileTypes: true })) {
    if (entrada.isDirectory() && existsSync(join(raiz, "apps", entrada.name, "paridad.json"))) apps.add(entrada.name);
  }
  const total = { hallazgos: [], lineas: [] };
  if (apps.size === 0) total.lineas.push("Ninguna aplicación tiene paridad.json.");
  for (const app of [...apps].sort()) {
    const parcial = comprobarArbol(raiz, app);
    for (const campo of Object.keys(total)) total[campo].push(...parcial[campo]);
  }
  return total;
}

/** Un modo mal escrito no puede dejar la compuerta en aviso sin que nadie lo note. */
export function esExigente(entorno) {
  const modo = entorno.PARIDAD_MODO ?? "";
  if (!["", "ensayo", "exigente"].includes(modo)) throw new Error(`PARIDAD_MODO no válido: «${modo}»`);
  return modo === "exigente";
}

// GitHub interpreta cada línea que empieza por `::`: los textos que vienen de ficheros no pueden abrir otra.
const escapar = (texto) => texto.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const anotaciones = (nivel, hallazgos) =>
  [
    ...new Set(
      hallazgos.map(({ regla, fichero, id, mensaje }) =>
        `::${nivel} file=${escapar(fichero)}::${escapar(`[${regla}] ${id ? `${id}: ` : ""}${mensaje}`)}`,
      ),
    ),
  ].sort();

function main() {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  parseArgs({ options: {} }); // no admite argumentos
  const exigente = esExigente(process.env);
  const { hallazgos, lineas } = comprobarEstatico(raiz);
  const errores = anotaciones(exigente ? "error" : "warning", hallazgos);
  for (const linea of [...lineas, ...errores]) console.log(linea);
  console.log(`Paridad con el legacy (modo ${exigente ? "exigente" : "aviso"}): ${errores.length} hallazgo(s).`);
  if (exigente && errores.length > 0) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.log(`::error::Paridad con el legacy: no se ha podido comprobar. ${escapar(String(error?.message ?? error))}`);
    process.exitCode = 2;
  }
}
