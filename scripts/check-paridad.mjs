// Compuerta de paridad con el legacy, en construcción.
// `apps/<app>/paridad.json` desglosa cada función del catálogo público en comportamientos, cada uno con su referencia
// al legacy y, o las pruebas que lo cubren, o la issue donde está pendiente. El estado se calcula; no se escribe.
// Comprueba el fichero, el catálogo y las etiquetas de las pruebas.
// En modo de aviso (por defecto) los hallazgos no hacen fallar; con PARIDAD_MODO=exigente, sí (código 1).
// Lo que impide comprobar (sin Git, modo o argumentos incorrectos) sale con 2 en los dos modos.
//
// Límites: todavía no compara con la base ni mira qué issues cierra la PR, y no comprueba que las pruebas se ejecutaran
// ni que pasaran, solo que hay una con su etiqueta: el estado que muestra es el declarado.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const TIPOS = ["servidor", "navegador"];
const FUNCION = /^[A-Z]+-\d+$/;
const COMPORTAMIENTO = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCIA_LEGACY = /^[^\s:@][^:@]*:[1-9]\d* @ \S(?:.*\S)?$/;
// Solo la carpeta de catálogos: con otra ruta, una PR podría traer un catálogo recortado con su propia huella.
const RUTA_CATALOGO = /^apps\/servicios-comunes\/catalogo\/[\w-][\w.-]*\.json$/;
const CODIGO = /\.[cm]?[jt]sx?$/;
const DE_PRUEBAS = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
// Más amplia que la forma válida (`[ABC-001/caducada]`) para que una etiqueta mal escrita se vea y falle.
const ETIQUETA = /\[\s*[A-Za-z]+-\d+\s*\/[^\]\r\n]*\]/g;
// Heurística: prohíbe toda intercepción de Playwright, no solo la de `/api`, porque el patrón puede ser una variable o
// no nombrar la API (`**/tareas/*`). No ve la intercepción hecha en un fichero auxiliar importado, la que llega por
// desestructuración o corchetes, un `fetch` sustituido con `addInitScript`, ni un servidor de pruebas que sea falso.
const INTERCEPTA = /\.\s*(?:route|routeFromHAR|routeWebSocket)\s*\(/;
const DE_VITEST = /\bfrom\s*["']vitest["']/;
// Una cadena (se conserva: puede llevar `//` o `/*` dentro) o un comentario.
const CADENA_O_COMENTARIO = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;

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
  sinDesconocidos("", json, ["huella", "catalogo", "funciones"]);
  const datos = { huella: json.huella, catalogo: json.catalogo, funciones: new Map(), comportamientos: new Map() };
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

/** Estado calculado. R7: sin ninguna prueba de navegador, una función nunca está hecha. */
export function estadoDeFuncion(comportamientos) {
  const probados = comportamientos.filter((c) => c.pruebas.length > 0);
  if (probados.length === 0) return "pendiente";
  const completa = probados.length === comportamientos.length;
  return completa && probados.some((c) => c.pruebas.includes("navegador")) ? "hecha" : "parcial";
}

/** R1: las funciones son exactamente las del catálogo y la huella coincide. */
export function compararCatalogo(datos, textoCatalogo, fichero) {
  let catalogo;
  try {
    catalogo = leerJson(textoCatalogo);
  } catch (error) {
    return [hallazgo("R1", fichero, "", `el catálogo ${error.message}`)];
  }
  const ids = Array.isArray(catalogo?.funciones) ? catalogo.funciones.map((f) => f?.id) : [];
  if (ids.length === 0 || !ids.every(esTexto)) {
    return [hallazgo("R1", fichero, "", "el catálogo no tiene funciones o alguna no tiene identificador")];
  }
  const hallazgos = [];
  if (new Set(ids).size !== ids.length) hallazgos.push(hallazgo("R1", fichero, "", "el catálogo tiene funciones repetidas"));
  if (catalogo.huella !== datos.huella) {
    hallazgos.push(hallazgo("R1", fichero, "", "la huella no coincide con la del catálogo: revise el desglose"));
  }
  for (const id of ids) {
    if (!datos.funciones.has(id)) hallazgos.push(hallazgo("R1", fichero, id, "está en el catálogo y falta en el fichero"));
  }
  for (const id of datos.funciones.keys()) {
    if (!ids.includes(id)) hallazgos.push(hallazgo("R1", fichero, id, "no está en el catálogo"));
  }
  return hallazgos;
}

/** Etiquetas de un texto, sin corchetes y tal como están escritas. */
export const etiquetasDe = (texto) => [...new Set([...texto.matchAll(ETIQUETA)].map(([e]) => e.slice(1, -1)))];

const desconocida = (fichero, clave) => hallazgo("R4", fichero, "", `la etiqueta [${clave}] no existe en paridad.json`);
const simulada = (fichero, clave) =>
  hallazgo("R7", fichero, clave, "una prueba de navegador no puede interceptar peticiones (route, routeFromHAR)");

const sinComentarios = (texto) => texto.replace(CADENA_O_COMENTARIO, (_, cadena) => cadena ?? " ");

/**
 * Etiquetas que cuentan para un tipo de prueba, o `null` si el fichero no es de pruebas.
 * Es una heurística de texto. No ve si la prueba está omitida, si la cadena es de verdad el título de una prueba, ni
 * si el código llega a ejecutarse. Una expresión regular con comillas o barras puede
 * confundirla, y no reconoce una etiqueta compuesta al ejecutar o escrita en un fichero auxiliar.
 */
export function etiquetasDePrueba(texto, fichero) {
  if (!DE_PRUEBAS.test(fichero)) return null;
  const codigo = sinComentarios(texto);
  return { tipo: DE_VITEST.test(codigo) ? "servidor" : "navegador", claves: etiquetasDe(codigo) };
}

/** R4 y R7 sobre un fichero de código. */
export function revisarCodigo(texto, fichero, comportamientos) {
  const hallazgos = [];
  const deVitest = DE_VITEST.test(sinComentarios(texto));
  for (const clave of etiquetasDe(texto)) {
    const comportamiento = comportamientos.get(clave);
    if (!comportamiento) hallazgos.push(desconocida(fichero, clave));
    else if (comportamiento.pruebas.includes("navegador") && !deVitest && INTERCEPTA.test(texto)) {
      hallazgos.push(simulada(fichero, clave));
    }
  }
  return hallazgos;
}

function git(raiz, ...args) {
  return execFileSync("git", args, {
    cwd: raiz,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}
const lista = (salida) => salida.split("\0").filter(Boolean);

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
  const catalogo = datos.catalogo ?? `apps/servicios-comunes/catalogo/${app}.json`;
  if (typeof catalogo !== "string" || !RUTA_CATALOGO.test(catalogo)) {
    hallazgos.push(hallazgo("R1", fichero, "", "«catalogo» debe ser un fichero .json de apps/servicios-comunes/catalogo/"));
  } else {
    lineas.push(`${app} (catálogo ${catalogo})`);
    hallazgos.push(...compararCatalogo(datos, leerFichero(raiz, catalogo) ?? "", fichero));
  }
  for (const id of [...datos.funciones.keys()].sort()) {
    const suyos = datos.funciones.get(id);
    const probados = suyos.filter((c) => c.pruebas.length > 0).length;
    lineas.push(`  ${id}: ${estadoDeFuncion(suyos)} (${probados} de ${suyos.length} con pruebas declaradas)`);
  }
  const etiquetadas = { servidor: new Set(), navegador: new Set() };
  for (const ruta of lista(git(raiz, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", `apps/${app}`))) {
    const codigo = CODIGO.test(ruta) ? leerFichero(raiz, ruta) : null;
    if (codigo === null) continue;
    hallazgos.push(...revisarCodigo(codigo, ruta, datos.comportamientos));
    const { tipo, claves } = etiquetasDePrueba(codigo, ruta) ?? { claves: [] };
    for (const clave of claves) etiquetadas[tipo].add(clave);
  }
  for (const [clave, { pruebas }] of datos.comportamientos) {
    for (const tipo of pruebas.filter((declarado) => !etiquetadas[declarado].has(clave))) {
      hallazgos.push(hallazgo("R3", fichero, clave, `ningún fichero de pruebas de ${tipo} lleva su etiqueta [${clave}]`));
    }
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
