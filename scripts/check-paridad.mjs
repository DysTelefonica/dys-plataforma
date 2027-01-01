// Compuerta de paridad con el legacy: una función no puede darse por hecha sin una prueba ejecutada que haya pasado.
// `apps/<app>/paridad.json` desglosa cada función del catálogo público en comportamientos, cada uno con su referencia
// al legacy y, o las pruebas que lo cubren, o la issue donde está pendiente. El estado se calcula; no se escribe.
// - Estático:   node scripts/check-paridad.mjs
// - Evidencia:  node scripts/check-paridad.mjs --app <app> --tipo servidor|navegador --informe <informe.json>
//   (informe JSON de Vitest para `servidor` y de Playwright para `navegador`, de esa misma ejecución).
// En modo de aviso (por defecto) los hallazgos no hacen fallar; con PARIDAD_MODO=exigente, sí (código 1).
// Lo que impide comprobar (sin base de Git, evento ilegible, argumentos incorrectos) sale con 2 en modo exigente; en
// modo de aviso solo avisa, para no bloquear una PR. Un PARIDAD_MODO mal escrito sale siempre con 2.
//
// Límites: no detecta un comportamiento que nadie desglosó, ni una prueba que no comprueba nada, ni si el informe es de
// otra ejecución (solo rechaza uno versionado): quien lo genera debe hacerlo en el mismo job.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, posix, relative, resolve } from "node:path";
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
// Vitest informa como «passed» una prueba que se espera que falle; solo se distingue en el código.
const SE_ESPERA_FALLO = /\.\s*fails\b|\bfails\s*:/;
const CIERRE =
  /\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)[\s:*_[(<]+(?:https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/|([\w.-]+\/[\w.-]+)#|#|GH-)(\d+)/gi;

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

/** R5: cambios que hay que declarar, por etiqueta. Pasar de pendiente a probado es avanzar y no se declara. */
export function cambiosDeDesglose(antes, ahora) {
  const cambios = new Map();
  for (const clave of new Set([...antes.keys(), ...ahora.keys()])) {
    const a = antes.get(clave);
    const b = ahora.get(clave);
    const textos = [];
    if (!b) textos.push(a.pruebas.length > 0 ? "estaba probado y desaparece" : "estaba pendiente y desaparece");
    else if (!a) textos.push("comportamiento nuevo en el desglose");
    else {
      const perdidas = a.pruebas.filter((tipo) => !b.pruebas.includes(tipo));
      if (perdidas.length > 0) textos.push(`deja de estar probado en: ${perdidas.join(", ")}`);
      if (a.legacy !== b.legacy) textos.push("cambia la referencia al legacy");
      if (a.pendiente && b.pendiente && a.pendiente !== b.pendiente) {
        textos.push(`cambia de la issue #${a.pendiente} a la #${b.pendiente}`);
      }
    }
    if (textos.length > 0) cambios.set(clave, textos.join("; "));
  }
  return cambios;
}

/** Declaraciones de paridad-cambios.json: `{ "cambios": [{ "funcion", "comportamiento", "motivo" }] }`. */
export function leerDeclaraciones(texto) {
  const json = leerJson(texto);
  if (!esObjeto(json) || !Array.isArray(json.cambios) || Object.keys(json).length !== 1) {
    throw new Error("debe ser un objeto con la lista «cambios» y nada más");
  }
  return json.cambios.map((entrada) => {
    const campos = ["funcion", "comportamiento", "motivo"];
    if (!esObjeto(entrada) || !campos.every((campo) => esTexto(entrada[campo]))) {
      throw new Error("cada cambio lleva «funcion», «comportamiento» y «motivo», con texto");
    }
    const desconocido = Object.keys(entrada).find((campo) => !campos.includes(campo));
    if (desconocido) throw new Error(`campo desconocido «${desconocido}»`);
    return { clave: `${entrada.funcion}/${entrada.comportamiento}`, motivo: entrada.motivo };
  });
}

/**
 * R5 y R8: cruza los cambios con las declaraciones nuevas de la PR. Las que ya estaban en la base son historia: ni sobran
 * ni autorizan otro cambio. Devuelve `{ hallazgos, avisos }`.
 */
export function cruzarDeclaraciones(cambios, declaradas, deLaBase, { fichero, ficheroCambios }) {
  const huella = (d) => JSON.stringify([d.clave, d.motivo]);
  const historia = new Set(deLaBase.map(huella));
  const nuevas = declaradas.filter((d) => !historia.has(huella(d)));
  const hallazgos = [];
  const avisos = [];
  const vistas = new Set();
  for (const { clave, motivo } of nuevas) {
    if (vistas.has(clave)) hallazgos.push(hallazgo("R5", ficheroCambios, clave, "declaración repetida"));
    else if (!cambios.has(clave)) {
      hallazgos.push(hallazgo("R5", ficheroCambios, clave, "la declaración no corresponde a ningún cambio de esta PR"));
    } else {
      const mensaje = `CAMBIO DECLARADO, necesita la conformidad de Coordinación: ${cambios.get(clave)}. Motivo: ${motivo}`;
      avisos.push(hallazgo("R5", ficheroCambios, clave, mensaje));
    }
    vistas.add(clave);
  }
  for (const [clave, texto] of cambios) {
    if (!vistas.has(clave)) {
      hallazgos.push(hallazgo("R5", fichero, clave, `${texto}, sin declarar en ${ficheroCambios} (una entrada nueva)`));
    }
  }
  return { hallazgos, avisos };
}

/** R6: issues de este repositorio que cierra un texto de la PR. Sin saber el repositorio, cuentan todas. */
export function issuesQueCierra(texto, repositorio) {
  const numeros = new Set();
  for (const [, deUrl, deReferencia, numero] of texto.matchAll(CIERRE)) {
    const otro = deUrl ?? deReferencia;
    if (!otro || !repositorio || otro.toLowerCase() === repositorio.toLowerCase()) numeros.add(Number(numero));
  }
  return numeros;
}

/** Etiquetas de un texto, sin corchetes y tal como están escritas. */
export const etiquetasDe = (texto) => [...new Set([...texto.matchAll(ETIQUETA)].map(([e]) => e.slice(1, -1)))];

const desconocida = (fichero, clave) => hallazgo("R4", fichero, "", `la etiqueta [${clave}] no existe en paridad.json`);
const simulada = (fichero, clave) =>
  hallazgo("R7", fichero, clave, "una prueba de navegador no puede interceptar peticiones (route, routeFromHAR)");

const sinComentarios = (texto) => texto.replace(CADENA_O_COMENTARIO, (_, cadena) => cadena ?? " ");

/**
 * Mitad estática de R3: etiquetas que cuentan para un tipo de prueba, o `null` si el fichero no es de pruebas.
 * Es una heurística de texto. No ve si la prueba está omitida, si la cadena es de verdad el título de una prueba, ni
 * si el código llega a ejecutarse: eso lo dice el informe. Una expresión regular con comillas o barras puede
 * confundirla, y no reconoce una etiqueta compuesta al ejecutar o escrita en un fichero auxiliar.
 */
export function etiquetasDePrueba(texto, fichero) {
  if (!DE_PRUEBAS.test(fichero)) return null;
  const codigo = sinComentarios(texto);
  return { tipo: DE_VITEST.test(codigo) ? "servidor" : "navegador", claves: etiquetasDe(codigo) };
}

/** Mitad estática de R4 y R7 sobre un fichero de código. */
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

const conBarras = (ruta) => ruta.replaceAll("\\", "/");

/** Pruebas de un informe de Vitest: `{ correcta, pruebas: [{ ruta, titulos, fallo }] }`. Lanza si no tiene esa forma. */
export function leerVitest(informe) {
  const pruebas = informe.testResults.flatMap(({ name, assertionResults }) =>
    assertionResults.map(({ ancestorTitles, title, status, failureMessages }) => {
      let fallo = status === "passed" ? null : `resultado «${status}»`;
      // Con reintentos, Vitest da «passed» y conserva los errores de los intentos anteriores.
      if (!fallo && failureMessages.length > 0) fallo = "solo pasó tras un reintento";
      return { ruta: conBarras(name), titulos: [...ancestorTitles, title], fallo };
    }),
  );
  return { correcta: informe.success === true, pruebas };
}

/** Lo mismo para Playwright: cada proyecto en que se ejecuta una prueba cuenta por separado. */
export function leerPlaywright(informe) {
  const pruebas = [];
  const recorrer = (suite, titulosPadre) => {
    const titulos = [...titulosPadre, suite.title];
    for (const spec of suite.specs) {
      const comun = { ruta: posix.normalize(conBarras(`${informe.config.rootDir}/${spec.file}`)), titulos: [...titulos, spec.title] };
      if (spec.tests.length === 0) pruebas.push({ ...comun, fallo: "no se ejecutó" });
      for (const { expectedStatus, status, results } of spec.tests) {
        const paso = expectedStatus === "passed" && status === "expected" && results.at(-1)?.status === "passed";
        pruebas.push({ ...comun, fallo: paso ? null : `resultado «${status}», se esperaba «${expectedStatus}»` });
      }
    }
    for (const hija of suite.suites ?? []) recorrer(hija, titulos);
  };
  for (const suite of informe.suites) recorrer(suite, []);
  return { correcta: informe.errors.length === 0 && informe.stats.unexpected === 0, pruebas };
}

/** R3 y mitad ejecutada de R4 y R7. `leerFuente` devuelve el texto de un fichero del repositorio, o `null`. */
export function evaluarEvidencia({ app, tipo, texto, comportamientos, ficheroInforme, leerFuente }) {
  let ejecucion;
  try {
    ejecucion = (tipo === "servidor" ? leerVitest : leerPlaywright)(JSON.parse(texto));
  } catch {
    return [hallazgo("R3", ficheroInforme, "", `el informe de ${tipo} no se puede leer o no tiene la forma esperada`)];
  }
  const { correcta, pruebas } = ejecucion;
  const hallazgos = [];
  if (pruebas.length === 0) hallazgos.push(hallazgo("R3", ficheroInforme, "", "el informe no contiene ninguna prueba"));
  if (!correcta) hallazgos.push(hallazgo("R3", ficheroInforme, "", "la ejecución del informe no terminó bien"));

  const fuentes = new Map();
  for (const ruta of new Set(pruebas.map((p) => p.ruta))) {
    const inicio = ruta.lastIndexOf(`/apps/${app}/`);
    const fichero = inicio < 0 ? null : ruta.slice(inicio + 1);
    const fuente = fichero && leerFuente(fichero);
    if (!fichero) hallazgos.push(hallazgo("R3", ficheroInforme, "", `${ruta} no es de apps/${app}`));
    else if (fuente === null) hallazgos.push(hallazgo("R3", ficheroInforme, "", `${fichero} no existe en el repositorio`));
    fuentes.set(ruta, { fichero, fuente: fuente ?? "" });
  }

  const porEtiqueta = new Map();
  for (const prueba of pruebas) {
    for (const clave of new Set(prueba.titulos.flatMap(etiquetasDe))) {
      if (comportamientos.has(clave)) porEtiqueta.set(clave, [...(porEtiqueta.get(clave) ?? []), prueba]);
      else hallazgos.push(desconocida(fuentes.get(prueba.ruta).fichero ?? ficheroInforme, clave));
    }
  }
  for (const [clave, { pruebas: tipos }] of comportamientos) {
    if (!tipos.includes(tipo)) continue;
    const suyas = porEtiqueta.get(clave) ?? [];
    if (suyas.length === 0) {
      hallazgos.push(hallazgo("R3", ficheroInforme, clave, `ninguna prueba de ${tipo} ejecutada lleva su etiqueta`));
    }
    for (const { ruta, titulos, fallo } of suyas) {
      const { fichero, fuente } = fuentes.get(ruta);
      if (fallo) hallazgos.push(hallazgo("R3", fichero ?? ficheroInforme, clave, `«${titulos.at(-1)}»: ${fallo}`));
      if (tipo === "servidor" && SE_ESPERA_FALLO.test(fuente)) {
        hallazgos.push(hallazgo("R3", fichero, clave, "el fichero usa «fails»: el informe no distingue un fallo esperado"));
      }
      if (tipo === "navegador" && INTERCEPTA.test(fuente)) hallazgos.push(simulada(fichero, clave));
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

function leerEvento(entorno) {
  const esPr = (entorno.GITHUB_EVENT_NAME ?? "").startsWith("pull_request");
  if (!esPr && entorno.GITHUB_EVENT_NAME !== "push") return { esPr, evento: null };
  let evento;
  try {
    evento = JSON.parse(readFileSync(entorno.GITHUB_EVENT_PATH, "utf8"));
  } catch {
    throw new Error("no se puede leer el evento de GitHub (GITHUB_EVENT_PATH)");
  }
  const { title: titulo, body: cuerpo } = evento?.pull_request ?? {};
  if (esPr && (typeof titulo !== "string" || (cuerpo !== null && typeof cuerpo !== "string"))) {
    throw new Error("el evento de GitHub no trae el título y el cuerpo de la PR");
  }
  return { esPr, evento };
}

/**
 * Referencia de la base y punto de partida de la PR; en un push, el commit anterior. Sin ellos no se puede comparar: es
 * un error. También si la historia está recortada, porque los commits que faltan no se verían.
 */
function commitBase(raiz, entorno, { evento }) {
  const rama = entorno.GITHUB_BASE_REF;
  const anterior = entorno.GITHUB_EVENT_NAME === "push" ? evento.before : undefined;
  const ref = rama ? `origin/${rama}` : anterior;
  if (git(raiz, "rev-parse", "--is-shallow-repository").trim() !== "false") {
    throw new Error("la historia de Git está recortada: hace falta completa (fetch-depth: 0) para tener el commit base");
  }
  try {
    if (!ref) throw new Error("falta GITHUB_BASE_REF");
    return { ref, commit: git(raiz, "merge-base", "--end-of-options", ref, "HEAD").trim() };
  } catch {
    const pista = "En local: GITHUB_BASE_REF=<rama base>, con esa rama y su historia traídas de origin.";
    throw new Error(`Git no puede dar el commit base (${ref || "sin referencia"}). ${pista}`);
  }
}

/**
 * R6: `Map` de issue a dónde la cierra la PR: título, cuerpo o un commit. Los commits son los que alcanza HEAD y no la
 * base: así entran todos los de la PR aunque HEAD sea la fusión que crea GitHub Actions, y no los traídos de la base.
 */
function cierresDeLaPr(raiz, ref, { title, body }, repositorio) {
  const commits = lista(git(raiz, "log", "-z", "--format=%H%n%B", `${ref}..HEAD`, "--"));
  const textos = [
    ["el título", title],
    ["el cuerpo", body ?? ""],
    ...commits.map((commit) => [`el commit ${commit.slice(0, 7)}`, commit.slice(commit.indexOf("\n"))]),
  ];
  const cierres = new Map();
  for (const [origen, texto] of textos) {
    for (const numero of issuesQueCierra(texto, repositorio)) {
      if (!cierres.has(numero)) cierres.set(numero, origen);
    }
  }
  return cierres;
}

function leerFichero(raiz, ruta) {
  try {
    return readFileSync(join(raiz, ruta), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** Reglas que solo dependen del árbol actual: R1, R2, R4, R7 y la mitad estática de R3. */
function comprobarArbol(raiz, app) {
  const fichero = `apps/${app}/paridad.json`;
  const texto = leerFichero(raiz, fichero);
  if (texto === null) return { datos: { comportamientos: new Map() }, hallazgos: [], lineas: [] };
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

function comprobarApp(raiz, app, base, cierra) {
  const fichero = `apps/${app}/paridad.json`;
  const ficheroCambios = `apps/${app}/paridad-cambios.json`;
  const avisos = [];
  const { datos, hallazgos, lineas } = comprobarArbol(raiz, app);
  if (!datos) return { hallazgos, avisos, lineas };

  // R5. Que no exista en la base es una primera adopción; que no se pueda leer lo que existe es un fallo.
  const enBase = (ruta) => (base.ficheros.has(ruta) ? git(raiz, "show", `${base.commit}:${ruta}`) : null);
  const textoBase = enBase(fichero);
  const antes = textoBase === null ? null : validarParidad(textoBase, fichero).datos;
  if (textoBase !== null && !antes) {
    hallazgos.push(hallazgo("R5", fichero, "", "el fichero de la base no es válido y no se puede comparar"));
  } else {
    const cambios = antes ? cambiosDeDesglose(antes.comportamientos, datos.comportamientos) : new Map();
    const leidas = [leerFichero(raiz, ficheroCambios), enBase(ficheroCambios)].map((contenido, i) => {
      try {
        return contenido === null ? [] : leerDeclaraciones(contenido);
      } catch (error) {
        hallazgos.push(hallazgo("R5", ficheroCambios, "", `${i === 1 ? "en la base: " : ""}${error.message}`));
        return [];
      }
    });
    const cruce = cruzarDeclaraciones(cambios, ...leidas, { fichero, ficheroCambios });
    hallazgos.push(...cruce.hallazgos);
    avisos.push(...cruce.avisos);
  }

  for (const [clave, { pendiente }] of datos.comportamientos) {
    if (!cierra.has(pendiente)) continue;
    const mensaje = `sigue pendiente en la issue #${pendiente}, que esta PR cierra en ${cierra.get(pendiente)}`;
    hallazgos.push(hallazgo("R6", fichero, clave, mensaje));
  }
  return { hallazgos, avisos, lineas };
}

/** Comprobación estática de todas las aplicaciones que tienen, o tenían en la base, paridad.json. */
export function comprobarEstatico(raiz, entorno) {
  const contexto = leerEvento(entorno);
  const { ref, commit } = commitBase(raiz, entorno, contexto);
  const ficheros = new Set(lista(git(raiz, "ls-tree", "-r", "-z", "--name-only", commit, "--", "apps")));
  const apps = new Set([...ficheros].map((ruta) => /^apps\/([^/]+)\/paridad\.json$/.exec(ruta)?.[1]).filter(Boolean));
  for (const entrada of readdirSync(join(raiz, "apps"), { withFileTypes: true })) {
    if (entrada.isDirectory() && existsSync(join(raiz, "apps", entrada.name, "paridad.json"))) apps.add(entrada.name);
  }
  const cierra = contexto.esPr
    ? cierresDeLaPr(raiz, ref, contexto.evento.pull_request, entorno.GITHUB_REPOSITORY)
    : new Map();
  const total = { hallazgos: [], avisos: [], lineas: [] };
  if (!contexto.esPr) total.lineas.push("R6 no se comprueba: la ejecución no es de una PR.");
  if (apps.size === 0) total.lineas.push("Ninguna aplicación tiene paridad.json.");
  for (const app of [...apps].sort()) {
    const parcial = comprobarApp(raiz, app, { commit, ficheros }, cierra);
    for (const campo of Object.keys(total)) total[campo].push(...parcial[campo]);
  }
  return total;
}

/** Comprobación de lo ejecutado, con el informe de una aplicación y un tipo de prueba. */
export function comprobarEvidencia(raiz, { app, tipo, informe }) {
  if (!app || !tipo || !informe) throw new Error("--app, --tipo y --informe van siempre juntos");
  if (!TIPOS.includes(tipo)) throw new Error(`--tipo debe ser: ${TIPOS.join(", ")}`);
  const fichero = `apps/${app}/paridad.json`;
  const texto = /^[\w-]+$/.test(app) ? leerFichero(raiz, fichero) : null;
  if (texto === null) throw new Error(`no existe ${fichero}`);
  const { datos, hallazgos } = validarParidad(texto, fichero);
  const lineas = [`${app}: evidencia de ${tipo}`];
  if (!datos) return { hallazgos, avisos: [], lineas };

  const absoluta = resolve(raiz, informe);
  const ficheroInforme = conBarras(relative(raiz, absoluta));
  const enRepositorio = !isAbsolute(ficheroInforme) && !ficheroInforme.startsWith("../");
  if (enRepositorio && git(raiz, "ls-files", "--", `:(literal)${ficheroInforme}`) !== "") {
    hallazgos.push(hallazgo("R3", ficheroInforme, "", "el informe está versionado: debe generarse en esta ejecución"));
  }
  hallazgos.push(
    ...evaluarEvidencia({
      app,
      tipo,
      texto: leerFichero("", absoluta) ?? "",
      comportamientos: datos.comportamientos,
      ficheroInforme,
      leerFuente: (ruta) => leerFichero(raiz, ruta),
    }),
  );
  return { hallazgos, avisos: [], lineas };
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

function main(exigente) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const texto = { type: "string" };
  const { values } = parseArgs({ options: { app: texto, tipo: texto, informe: texto } });
  const conInforme = Object.keys(values).length > 0;
  const { hallazgos, avisos, lineas } = conInforme ? comprobarEvidencia(raiz, values) : comprobarEstatico(raiz, process.env);
  const errores = anotaciones(exigente ? "error" : "warning", hallazgos);
  for (const linea of [...lineas, ...anotaciones("warning", avisos), ...errores]) console.log(linea);
  console.log(`Paridad con el legacy (modo ${exigente ? "exigente" : "aviso"}): ${errores.length} hallazgo(s).`);
  if (exigente && errores.length > 0) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Hasta saber el modo se trata como exigente: un modo mal escrito no puede pasar por aviso.
  let exigente = true;
  try {
    exigente = esExigente(process.env);
    main(exigente);
  } catch (error) {
    const nivel = exigente ? "error" : "warning";
    console.log(`::${nivel}::Paridad con el legacy: no se ha podido comprobar. ${escapar(String(error?.message ?? error))}`);
    if (exigente) process.exitCode = 2;
  }
}
