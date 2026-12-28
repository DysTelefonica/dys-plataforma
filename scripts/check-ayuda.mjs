// Compuerta determinista de la ayuda integrada en aplicaciones web (issue #187).
// Comprueba cobertura de aplicaciones, rutas, archivos .tsx, huellas SHA-256 por fichero,
// coherencia de permisos por perfil, capturas UAT y ausencia de menciones a Access.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Aplicaciones web aún pendientes de incorporar catálogo de ayuda (lista solo decreciente). */
export const PENDIENTES = ["expedientes", "lanzadera", "servicios-comunes"];

/** Aplicaciones con catálogo cuya generación automática de capturas UAT está pendiente (lista solo decreciente). */
export const CAPTURAS_PENDIENTES = ["no-conformidades"];

const IGNORADAS = new Set(["node_modules", "dist", ".git", "coverage"]);
const TEST_TSX = /\.(?:test|spec)\.tsx$/i;
const MENCION_ACCESS = /\baccess\b/i;

/** Devuelve la huella SHA-256 (12 caracteres hex) de un archivo normalizando CRLF a LF. */
export function huellaArchivo(rutaAbsoluta) {
  const contenido = readFileSync(rutaAbsoluta, "utf8").replace(/\r\n/g, "\n");
  return createHash("sha256").update(contenido, "utf8").digest("hex").slice(0, 12);
}

/** Elimina comentarios JS/TS preservando cadenas y plantillas. */
function quitarComentarios(codigo) {
  let salida = "";
  let i = 0;
  while (i < codigo.length) {
    const ch = codigo[i];
    const sig = codigo[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      salida += ch;
      i += 1;
      while (i < codigo.length) {
        const c = codigo[i];
        salida += c;
        i += 1;
        if (c === "\\" && i < codigo.length) {
          salida += codigo[i];
          i += 1;
        } else if (c === fin) {
          break;
        }
      }
      continue;
    }
    if (ch === "/" && sig === "/") {
      i += 2;
      while (i < codigo.length && codigo[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && sig === "*") {
      i += 2;
      while (i < codigo.length && !(codigo[i] === "*" && codigo[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    salida += ch;
    i += 1;
  }
  return salida;
}

/** Avanza desde una llave `{` hasta su llave de cierre `}` correspondiente. */
function encontrarCierreLlave(texto, inicio) {
  let profundidad = 0;
  let i = inicio;
  while (i < texto.length) {
    const ch = texto[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      i += 1;
      while (i < texto.length) {
        if (texto[i] === "\\") {
          i += 2;
          continue;
        }
        if (texto[i] === fin) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "{") profundidad += 1;
    else if (ch === "}") {
      profundidad -= 1;
      if (profundidad === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Extrae rutas y perfiles excluidos desde el código de `App.tsx`.
 * Excluye `*` y `/ayuda`; incluye `/` si existe ruta raíz explícita o `<Inicio` en `*`.
 */
export function extraerRutasYPermisos(codigoAppTsx) {
  const limpio = quitarComentarios(codigoAppTsx);
  const aliasRol = new Map();
  for (const m of limpio.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*me\.rol\s*===\s*["']([^"']+)["']/g)) {
    aliasRol.set(m[1], m[2]);
  }

  const rutas = [];
  const vistas = new Set();
  const anadir = (ruta, excluidos) => {
    if (vistas.has(ruta)) return;
    vistas.add(ruta);
    rutas.push({ ruta, excluidos });
  };

  let idx = 0;
  while (idx < limpio.length) {
    const pos = limpio.indexOf("<Route", idx);
    if (pos === -1) break;
    const despues = limpio[pos + 6];
    if (despues && !/[\s/>]/.test(despues)) {
      idx = pos + 6;
      continue;
    }

    // Buscar el cierre del elemento <Route ... /> respetando expresiones `{...}`.
    let i = pos + 6;
    let profundidad = 0;
    let finTag = -1;
    while (i < limpio.length) {
      const ch = limpio[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const fin = ch;
        i += 1;
        while (i < limpio.length) {
          if (limpio[i] === "\\") {
            i += 2;
            continue;
          }
          if (limpio[i] === fin) {
            i += 1;
            break;
          }
          i += 1;
        }
        continue;
      }
      if (ch === "{") profundidad += 1;
      else if (ch === "}") profundidad -= 1;
      else if (profundidad === 0 && ch === "/" && limpio[i + 1] === ">") {
        finTag = i + 2;
        break;
      } else if (profundidad === 0 && ch === ">") {
        finTag = i + 1;
        break;
      }
      i += 1;
    }
    if (finTag === -1) break;

    const bloque = limpio.slice(pos, finTag);
    idx = finTag;

    const mPath = /\bpath\s*=\s*["']([^"']+)["']/.exec(bloque);
    if (!mPath) continue;
    const path = mPath[1];

    // Extraer el contenido de `element={...}`.
    let exprElemento = "";
    const mElem = /\belement\s*=\s*\{/.exec(bloque);
    if (mElem) {
      const inicioLlave = mElem.index + mElem[0].length - 1;
      const finLlave = encontrarCierreLlave(bloque, inicioLlave);
      if (finLlave !== -1) exprElemento = bloque.slice(inicioLlave + 1, finLlave).trim();
    }

    const excluidos = [];
    const mDirecto = /^me\.rol\s*===\s*["']([^"']+)["']\s*\?/.exec(exprElemento);
    if (mDirecto) {
      excluidos.push(mDirecto[1]);
    } else {
      const mTernario = /^([A-Za-z_$][\w$]*)\s*\?/.exec(exprElemento);
      if (mTernario) {
        const nombre = mTernario[1];
        if (aliasRol.has(nombre)) excluidos.push(aliasRol.get(nombre));
        else if (nombre === "tecnico") excluidos.push("tecnico");
      }
    }

    if (path === "*") {
      if (/<Inicio\b/.test(exprElemento)) anadir("/", excluidos);
      continue;
    }
    if (path === "/ayuda") continue;
    anadir(path, excluidos);
  }

  return rutas;
}

/** Extrae la unión de roles desde `src/shared/me.ts`. */
function extraerRolesMe(codigoMeTs) {
  const limpio = quitarComentarios(codigoMeTs);
  const mEnum = /\brol\s*:\s*z\.enum\(\s*\[([^\]]+)\]\s*\)/.exec(limpio);
  if (mEnum) {
    return [...mEnum[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
  }
  const mTipo = /\btype\s+Rol\w*\s*=\s*([^;]+)/.exec(limpio);
  if (mTipo) {
    return [...mTipo[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
  }
  return [];
}

/** Tokenizador ligero de TypeScript para literales de catálogo (`catalogo.ts`). */
function tokenizar(codigo) {
  const tokens = [];
  let i = 0;
  while (i < codigo.length) {
    const ch = codigo[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "/" && codigo[i + 1] === "/") {
      i += 2;
      while (i < codigo.length && codigo[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && codigo[i + 1] === "*") {
      i += 2;
      while (i < codigo.length && !(codigo[i] === "*" && codigo[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const inicio = i;
      const fin = ch;
      i += 1;
      let valor = "";
      while (i < codigo.length && codigo[i] !== fin) {
        if (codigo[i] === "\\") {
          const esc = codigo[i + 1];
          if (esc === "n") valor += "\n";
          else if (esc === "r") valor += "\r";
          else if (esc === "t") valor += "\t";
          else valor += esc ?? "";
          i += 2;
        } else {
          valor += codigo[i];
          i += 1;
        }
      }
      i += 1;
      tokens.push({ tipo: "string", valor, start: inicio, end: i });
      continue;
    }
    if (ch === "`") {
      const inicio = i;
      i += 1;
      let valor = "";
      while (i < codigo.length && codigo[i] !== "`") {
        if (codigo[i] === "\\") {
          valor += codigo[i + 1] ?? "";
          i += 2;
        } else if (codigo[i] === "$" && codigo[i + 1] === "{") {
          const finLlave = encontrarCierreLlave(codigo, i + 1);
          if (finLlave === -1) break;
          i = finLlave + 1;
        } else {
          valor += codigo[i];
          i += 1;
        }
      }
      i += 1;
      tokens.push({ tipo: "string", valor, start: inicio, end: i });
      continue;
    }
    if (ch === "." && codigo[i + 1] === "." && codigo[i + 2] === ".") {
      tokens.push({ tipo: "punc", valor: "...", start: i, end: i + 3 });
      i += 3;
      continue;
    }
    if ("{}[]():,=;<>".includes(ch)) {
      tokens.push({ tipo: "punc", valor: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const inicio = i;
      i += 1;
      while (i < codigo.length && /[\w$]/.test(codigo[i])) i += 1;
      tokens.push({ tipo: "ident", valor: codigo.slice(inicio, i), start: inicio, end: i });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const inicio = i;
      i += 1;
      while (i < codigo.length && /[0-9._]/.test(codigo[i])) i += 1;
      tokens.push({ tipo: "number", valor: Number(codigo.slice(inicio, i)), start: inicio, end: i });
      continue;
    }
    tokens.push({ tipo: "other", valor: ch, start: i, end: i + 1 });
    i += 1;
  }
  return tokens;
}

/** Analiza las constantes exportadas y locales relevantes de `catalogo.ts`. */
function parsearCatalogo(codigo) {
  const tokens = tokenizar(codigo);
  const env = new Map();
  const exportados = new Map();
  let pos = 0;

  const actual = () => tokens[pos];
  const consumir = (valor) => {
    if (valor !== undefined && actual()?.valor !== valor) return null;
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  function parsearValor() {
    const t = actual();
    if (!t) return undefined;
    if (t.tipo === "string") {
      pos += 1;
      return t.valor;
    }
    if (t.tipo === "number") {
      pos += 1;
      return t.valor;
    }
    if (t.tipo === "ident") {
      if (t.valor === "true") {
        pos += 1;
        return true;
      }
      if (t.valor === "false") {
        pos += 1;
        return false;
      }
      if (t.valor === "null") {
        pos += 1;
        return null;
      }
      pos += 1;
      // Llamada a función, p. ej. `captura("inicio.webp", alt, pie)`
      if (actual()?.valor === "(") {
        pos += 1;
        const args = [];
        while (actual() && actual().valor !== ")") {
          args.push(parsearValor());
          if (actual()?.valor === ",") pos += 1;
        }
        consumir(")");
        if (t.valor === "captura" && typeof args[0] === "string") {
          return { src: `ayuda-capturas/${args[0]}`, alt: args[1] ?? "", pie: args[2] ?? "" };
        }
        return args[0];
      }
      if (env.has(t.valor)) return env.get(t.valor);
      return undefined;
    }
    if (t.valor === "[") {
      pos += 1;
      const arr = [];
      while (actual() && actual().valor !== "]") {
        if (actual().valor === "...") {
          pos += 1;
          const v = parsearValor();
          if (Array.isArray(v)) arr.push(...v);
        } else {
          arr.push(parsearValor());
        }
        if (actual()?.valor === ",") pos += 1;
      }
      consumir("]");
      if (actual()?.tipo === "ident" && actual().valor === "as") {
        pos += 1;
        if (actual()) pos += 1;
      }
      return arr;
    }
    if (t.valor === "{") {
      const start = t.start;
      pos += 1;
      const obj = {};
      while (actual() && actual().valor !== "}") {
        if (actual().valor === "...") {
          pos += 1;
          const v = parsearValor();
          if (v && typeof v === "object") Object.assign(obj, v);
          if (actual()?.valor === ",") pos += 1;
          continue;
        }
        const claveTok = actual();
        if (!claveTok || (claveTok.tipo !== "string" && claveTok.tipo !== "ident")) break;
        pos += 1;
        if (actual()?.valor === ":") {
          pos += 1;
          const valStart = actual()?.start;
          const val = parsearValor();
          const valEnd = tokens[pos - 1]?.end;
          obj[claveTok.valor] = val;
          if (claveTok.valor === "revisado" && val && typeof val === "object") {
            Object.defineProperty(obj, "__revisadoSpan", {
              value: { start: valStart, end: valEnd },
              enumerable: false,
            });
          }
        } else {
          obj[claveTok.valor] = env.get(claveTok.valor);
        }
        if (actual()?.valor === ",") pos += 1;
      }
      const finTok = consumir("}");
      Object.defineProperty(obj, "__span", {
        value: { start, end: finTok?.end ?? start },
        enumerable: false,
      });
      if (actual()?.tipo === "ident" && actual().valor === "as") {
        pos += 1;
        if (actual()) pos += 1;
      }
      return obj;
    }
    pos += 1;
    return undefined;
  }

  while (pos < tokens.length) {
    let esExport = false;
    if (actual()?.tipo === "ident" && actual().valor === "export") {
      esExport = true;
      pos += 1;
    }
    if (actual()?.tipo === "ident" && actual().valor === "const") {
      pos += 1;
      const nombreTok = actual();
      if (!nombreTok || nombreTok.tipo !== "ident") continue;
      pos += 1;

      // Saltar anotación de tipo hasta `=` a profundidad 0.
      if (actual()?.valor === ":") {
        pos += 1;
        let prof = 0;
        while (pos < tokens.length) {
          const v = actual().valor;
          if (v === "<" || v === "(" || v === "[" || v === "{") prof += 1;
          else if (v === ">" || v === ")" || v === "]" || v === "}") prof -= 1;
          else if (v === "=" && prof === 0) break;
          pos += 1;
        }
      }

      if (actual()?.valor === "=") {
        pos += 1;
        const inicioVal = actual();
        // Solo evaluamos literales de array/objeto/cadena/identificador; saltamos funciones flecha.
        if (
          inicioVal &&
          (inicioVal.valor === "[" ||
            inicioVal.valor === "{" ||
            inicioVal.tipo === "string" ||
            inicioVal.tipo === "number")
        ) {
          const valor = parsearValor();
          env.set(nombreTok.valor, valor);
          if (esExport) exportados.set(nombreTok.valor, valor);
        }
      }
      continue;
    }
    pos += 1;
  }

  let articulos = [];
  let novedades = [];
  for (const [nombre, valor] of exportados.entries()) {
    if (nombre.startsWith("ARTICULOS") && Array.isArray(valor)) articulos = valor;
    if (nombre.startsWith("NOVEDADES") && Array.isArray(valor)) novedades = valor;
  }

  const excepcionesRutas = exportados.get("EXCEPCIONES_RUTAS") ?? {};
  const excepcionesArchivos = exportados.get("EXCEPCIONES_ARCHIVOS") ?? {};

  return { articulos, novedades, excepcionesRutas, excepcionesArchivos };
}

function motivoDe(valor) {
  if (typeof valor === "string") return valor.trim();
  if (valor && typeof valor === "object" && typeof valor.motivo === "string") return valor.motivo.trim();
  return "";
}

function listarTsx(dir) {
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    if (IGNORADAS.has(nombre)) continue;
    const ruta = join(dir, nombre);
    const st = statSync(ruta);
    if (st.isDirectory()) salida.push(...listarTsx(ruta));
    else if (nombre.endsWith(".tsx") && !TEST_TSX.test(nombre)) salida.push(ruta);
  }
  return salida;
}

/** Comprueba las 8 reglas de ayuda integrada sobre el repositorio `raiz`. */
export function comprobarAyuda(
  raiz,
  { pendientes = PENDIENTES, capturasPendientes = CAPTURAS_PENDIENTES } = {},
) {
  const infracciones = [];
  const appsDir = join(raiz, "apps");
  if (!existsSync(appsDir)) return infracciones;

  const setPendientes = new Set(pendientes);
  const setCapturasPendientes = new Set(capturasPendientes);

  const apps = readdirSync(appsDir)
    .filter((n) => statSync(join(appsDir, n)).isDirectory())
    .sort();

  for (const app of apps) {
    const dirApp = join(appsDir, app);
    const dirWeb = join(dirApp, "src", "web");
    if (!existsSync(dirWeb) || !statSync(dirWeb).isDirectory()) continue;

    const rutaCatalogo = join(dirWeb, "ayuda", "catalogo.ts");
    const tieneCatalogo = existsSync(rutaCatalogo);

    // Regla 1: aplicaciones web pendientes (lista solo decreciente).
    if (setPendientes.has(app)) {
      if (tieneCatalogo) {
        infracciones.push({
          app,
          regla: 1,
          motivo: `apps/${app} ya tiene src/web/ayuda/catalogo.ts; retírela de PENDIENTES en scripts/check-ayuda.mjs`,
        });
      }
      continue;
    }

    if (!tieneCatalogo) {
      infracciones.push({
        app,
        regla: 1,
        motivo: `apps/${app} tiene interfaz web (src/web/) pero falta src/web/ayuda/catalogo.ts`,
      });
      continue;
    }

    const codigoCatalogo = readFileSync(rutaCatalogo, "utf8");
    const { articulos, novedades, excepcionesRutas, excepcionesArchivos } =
      parsearCatalogo(codigoCatalogo);

    // Regla 2 y 3: rutas extraídas de App.tsx vs catálogo.
    const rutaAppTsx = join(dirWeb, "App.tsx");
    let rutasExtraidas = [];
    if (!existsSync(rutaAppTsx)) {
      infracciones.push({ app, regla: 2, motivo: `falta apps/${app}/src/web/App.tsx` });
    } else {
      rutasExtraidas = extraerRutasYPermisos(readFileSync(rutaAppTsx, "utf8"));
      const rutasCodigo = new Set(rutasExtraidas.map((r) => r.ruta));

      for (const { ruta } of rutasExtraidas) {
        const cubiertaPorArticulo = articulos.some(
          (a) => Array.isArray(a.rutas) && a.rutas.includes(ruta),
        );
        if (cubiertaPorArticulo) continue;
        if (Object.hasOwn(excepcionesRutas, ruta)) {
          if (!motivoDe(excepcionesRutas[ruta])) {
            infracciones.push({
              app,
              regla: 2,
              motivo: `EXCEPCIONES_RUTAS['${ruta}'] necesita un motivo no vacío`,
            });
          }
        } else {
          infracciones.push({
            app,
            regla: 2,
            motivo: `la ruta '${ruta}' de App.tsx no tiene ningún artículo en catalogo.ts ni entrada en EXCEPCIONES_RUTAS`,
          });
        }
      }

      // Regla 3: sin rutas huérfanas en catalogo.ts.
      for (const articulo of articulos) {
        for (const ruta of articulo.rutas ?? []) {
          if (ruta === "/" || ruta === "/ayuda") continue;
          if (!rutasCodigo.has(ruta)) {
            infracciones.push({
              app,
              regla: 3,
              motivo: `ruta huérfana '${ruta}' en el artículo '${articulo.id}': no existe en App.tsx`,
            });
          }
        }
      }
    }

    // Regla 4: huellas SHA-256 por archivo en `revisado`.
    const archivosCubiertos = new Set();
    for (const articulo of articulos) {
      const revisado = articulo.revisado ?? {};
      for (const [rutaRel, hashEsperado] of Object.entries(revisado)) {
        const norm = rutaRel.split("\\").join("/");
        archivosCubiertos.add(norm);
        const rutaAbs = resolve(dirApp, norm);
        if (!rutaAbs.startsWith(dirApp + sep) || !existsSync(rutaAbs) || !statSync(rutaAbs).isFile()) {
          infracciones.push({
            app,
            regla: 4,
            motivo: `el archivo '${norm}' en revisado de '${articulo.id}' no existe bajo apps/${app}/`,
          });
          continue;
        }
        const hashActual = huellaArchivo(rutaAbs);
        if (hashActual !== hashEsperado) {
          infracciones.push({
            app,
            regla: 4,
            motivo: `huella desactualizada en '${articulo.id}' para '${norm}' (esperada ${hashEsperado}, actual ${hashActual}). Ejecute: pnpm check:ayuda -- --renovar ${app} ${articulo.id}`,
          });
        }
      }
    }

    // Regla 5: todos los .tsx de src/web/ cubiertos en `revisado` o en `EXCEPCIONES_ARCHIVOS`.
    for (const rutaAbs of listarTsx(dirWeb)) {
      const rel = relative(dirApp, rutaAbs).split(sep).join("/");
      if (archivosCubiertos.has(rel)) continue;
      if (Object.hasOwn(excepcionesArchivos, rel)) {
        if (!motivoDe(excepcionesArchivos[rel])) {
          infracciones.push({
            app,
            regla: 5,
            motivo: `EXCEPCIONES_ARCHIVOS['${rel}'] necesita un motivo no vacío`,
          });
        }
      } else {
        infracciones.push({
          app,
          regla: 5,
          motivo: `el archivo '${rel}' no figura en revisado de ningún artículo ni en EXCEPCIONES_ARCHIVOS`,
        });
      }
    }
    for (const [rel, valor] of Object.entries(excepcionesArchivos)) {
      const norm = rel.split("\\").join("/");
      if (!motivoDe(valor)) {
        infracciones.push({
          app,
          regla: 5,
          motivo: `EXCEPCIONES_ARCHIVOS['${norm}'] necesita un motivo no vacío`,
        });
      }
      const rutaAbs = resolve(dirApp, norm);
      if (!rutaAbs.startsWith(dirApp + sep) || !existsSync(rutaAbs)) {
        infracciones.push({
          app,
          regla: 5,
          motivo: `EXCEPCIONES_ARCHIVOS referencia un archivo inexistente: '${norm}'`,
        });
      }
    }

    // Regla 6: coherencia bidireccional de perfiles y permisos (App.tsx + src/shared/me.ts).
    const rutaMeTs = join(dirApp, "src", "shared", "me.ts");
    if (existsSync(rutaMeTs) && rutasExtraidas.length > 0) {
      const roles = extraerRolesMe(readFileSync(rutaMeTs, "utf8"));
      for (const { ruta, excluidos } of rutasExtraidas) {
        const esExcepcionRuta =
          Object.hasOwn(excepcionesRutas, ruta) && Boolean(motivoDe(excepcionesRutas[ruta]));
        for (const rol of roles) {
          const puedeAbrir = !excluidos.includes(rol);
          const visibles = articulos.filter(
            (a) =>
              Array.isArray(a.rutas) &&
              a.rutas.includes(ruta) &&
              (!Array.isArray(a.roles) || a.roles.length === 0 || a.roles.includes(rol)),
          );
          if (puedeAbrir && !esExcepcionRuta && visibles.length === 0) {
            infracciones.push({
              app,
              regla: 6,
              motivo: `el perfil '${rol}' puede abrir '${ruta}' pero no ve ningún artículo de ayuda para esa ruta`,
            });
          }
          if (!puedeAbrir && visibles.length > 0) {
            infracciones.push({
              app,
              regla: 6,
              motivo: `el perfil '${rol}' no puede abrir '${ruta}' pero ve artículo(s): ${visibles.map((a) => a.id).join(", ")}`,
            });
          }
        }
      }
    }

    // Regla 7: capturas declaradas vs generador UAT (`uat/capturas-ayuda.spec.ts`).
    const rutaUatCapturas = join(dirApp, "uat", "capturas-ayuda.spec.ts");
    const tieneUatCapturas = existsSync(rutaUatCapturas);
    if (setCapturasPendientes.has(app)) {
      if (tieneUatCapturas) {
        infracciones.push({
          app,
          regla: 7,
          motivo: `apps/${app} ya tiene uat/capturas-ayuda.spec.ts; retírela de CAPTURAS_PENDIENTES en scripts/check-ayuda.mjs`,
        });
      }
    } else {
      const capturasDeclaradas = [];
      for (const articulo of articulos) {
        for (const cap of articulo.capturas ?? []) {
          if (cap && typeof cap.src === "string" && cap.src.trim()) {
            capturasDeclaradas.push({ articulo: articulo.id, nombre: basename(cap.src) });
          }
        }
      }
      if (capturasDeclaradas.length > 0) {
        if (!tieneUatCapturas) {
          infracciones.push({
            app,
            regla: 7,
            motivo: `falta apps/${app}/uat/capturas-ayuda.spec.ts para las capturas declaradas en catalogo.ts`,
          });
        } else {
          const codigoUat = readFileSync(rutaUatCapturas, "utf8");
          for (const { articulo, nombre } of capturasDeclaradas) {
            if (!codigoUat.includes(nombre)) {
              infracciones.push({
                app,
                regla: 7,
                motivo: `la captura '${nombre}' del artículo '${articulo}' no aparece en uat/capturas-ayuda.spec.ts`,
              });
            }
          }
        }
      }
    }

    // Regla 8: cero menciones a «Access» en los textos del catálogo.
    const comprobarTexto = (texto, ubicacion) => {
      if (typeof texto === "string" && MENCION_ACCESS.test(texto)) {
        infracciones.push({
          app,
          regla: 8,
          motivo: `mención a «Access» en ${ubicacion}`,
        });
      }
    };
    for (const articulo of articulos) {
      comprobarTexto(articulo.id, `artículo '${articulo.id}' (id)`);
      comprobarTexto(articulo.titulo, `artículo '${articulo.id}' (titulo)`);
      comprobarTexto(articulo.resumen, `artículo '${articulo.id}' (resumen)`);
      for (const p of articulo.palabrasClave ?? []) {
        comprobarTexto(p, `artículo '${articulo.id}' (palabrasClave)`);
      }
      for (const p of articulo.pasos ?? []) {
        comprobarTexto(p, `artículo '${articulo.id}' (pasos)`);
      }
      for (const p of articulo.contenido ?? []) {
        comprobarTexto(p, `artículo '${articulo.id}' (contenido)`);
      }
      for (const c of articulo.capturas ?? []) {
        comprobarTexto(c?.src, `artículo '${articulo.id}' (capturas.src)`);
        comprobarTexto(c?.alt, `artículo '${articulo.id}' (capturas.alt)`);
        comprobarTexto(c?.pie, `artículo '${articulo.id}' (capturas.pie)`);
      }
    }
    for (const novedad of novedades) {
      comprobarTexto(novedad?.titulo, "novedades (titulo)");
      comprobarTexto(novedad?.resumen, "novedades (resumen)");
    }
  }

  return infracciones;
}

/**
 * Renueva únicamente las huellas dentro de `revisado` del artículo indicado.
 * Rechaza ejecutarse cuando `process.env.CI` está definido.
 */
export function renovarHuellas(raiz, app, idArticulo) {
  if (process.env.CI) {
    throw new Error("No se permite ejecutar --renovar en CI; renueve las huellas en local tras revisar la guía.");
  }
  const dirApp = join(raiz, "apps", app);
  const rutaCatalogo = join(dirApp, "src", "web", "ayuda", "catalogo.ts");
  if (!existsSync(rutaCatalogo)) {
    throw new Error(`No existe ${rutaCatalogo}`);
  }
  const codigo = readFileSync(rutaCatalogo, "utf8");
  const { articulos } = parsearCatalogo(codigo);
  const articulo = articulos.find((a) => a.id === idArticulo);
  if (!articulo) {
    throw new Error(`No existe el artículo '${idArticulo}' en apps/${app}/src/web/ayuda/catalogo.ts`);
  }
  const span = articulo.__revisadoSpan;
  if (!span || span.start === undefined || span.end === undefined) {
    throw new Error(`El artículo '${idArticulo}' no tiene bloque revisado en apps/${app}/src/web/ayuda/catalogo.ts`);
  }

  const bloqueOriginal = codigo.slice(span.start, span.end);
  const actualizados = [];
  const bloqueNuevo = bloqueOriginal.replace(
    /((["'])([^"']+)\2\s*:\s*)(["'])([0-9a-f]{12})\4/gi,
    (coincidencia, prefijo, _comillaClave, rutaRel, comillaHash, hashAnterior) => {
      const rutaAbs = resolve(dirApp, rutaRel);
      if (!rutaAbs.startsWith(dirApp + sep) || !existsSync(rutaAbs)) {
        throw new Error(`El archivo '${rutaRel}' de '${idArticulo}' no existe bajo apps/${app}/`);
      }
      const hashNuevo = huellaArchivo(rutaAbs);
      if (hashNuevo !== hashAnterior) {
        actualizados.push({ fichero: rutaRel, anterior: hashAnterior, nueva: hashNuevo });
      }
      return `${prefijo}${comillaHash}${hashNuevo}${comillaHash}`;
    },
  );

  const codigoNuevo = codigo.slice(0, span.start) + bloqueNuevo + codigo.slice(span.end);
  writeFileSync(rutaCatalogo, codigoNuevo, "utf8");
  return { app, idArticulo, actualizados };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const idxRenovar = args.indexOf("--renovar");
  if (idxRenovar !== -1) {
    const app = args[idxRenovar + 1];
    const idArticulo = args[idxRenovar + 2];
    if (!app || !idArticulo) {
      console.error("Uso: pnpm check:ayuda -- --renovar <app> <id-articulo>");
      process.exit(1);
    }
    try {
      const res = renovarHuellas(raiz, app, idArticulo);
      console.log(
        `Huellas renovadas para ${res.app}/${res.idArticulo}: ${res.actualizados.length} cambio(s).`,
      );
      process.exit(0);
    } catch (err) {
      console.error(`AYUDA ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
  }

  const raizObjetivo = args[0] ? resolve(args[0]) : raiz;
  const infracciones = comprobarAyuda(raizObjetivo);
  for (const i of infracciones) {
    console.error(`AYUDA [R${i.regla}] ${i.app}: ${i.motivo}`);
  }
  if (infracciones.length) {
    console.error(`${infracciones.length} infracción(es) en la ayuda integrada.`);
    process.exit(1);
  }
  console.log("Ayuda integrada: correcta.");
}
