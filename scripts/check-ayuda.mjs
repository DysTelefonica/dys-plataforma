// Compuerta determinista de la ayuda integrada en aplicaciones web (issue #187).
// Comprueba cobertura de aplicaciones, rutas, archivos .tsx, huellas SHA-256 por fichero,
// coherencia de permisos por perfil, capturas UAT y ausencia de menciones a Access.
// En rutas React Router solo se admiten componentes JSX autocerrados `<Comp ... />` sin hijos
// o condicionales `alias ? SIN_PERMISO : <Comp ... />` / `me.rol === "<rol>" ? SIN_PERMISO : <Comp ... />`
// con `SIN_PERMISO` declarado en `FUENTE_RUTAS.sinPermiso`.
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

/** Elimina paréntesis exteriores balanceados de una expresión. */
function quitarParentesisExteriores(expr) {
  let actual = expr.trim();
  while (actual.startsWith("(") && actual.endsWith(")")) {
    let prof = 0;
    let cubreTodo = true;
    for (let i = 0; i < actual.length; i += 1) {
      const ch = actual[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const fin = ch;
        i += 1;
        while (i < actual.length) {
          if (actual[i] === "\\") {
            i += 2;
            continue;
          }
          if (actual[i] === fin) break;
          i += 1;
        }
        continue;
      }
      if (ch === "(") prof += 1;
      else if (ch === ")") {
        prof -= 1;
        if (prof === 0 && i < actual.length - 1) {
          cubreTodo = false;
          break;
        }
      }
    }
    if (!cubreTodo || prof !== 0) break;
    actual = actual.slice(1, -1).trim();
  }
  return actual;
}

/** Detecta operadores condicionales o lógicos (`?`, `&&`, `||`) en el nivel superior de una expresión. */
function detectarOperadorCondicionalSuperior(expr) {
  let profLlaves = 0;
  let profParen = 0;
  let profCorch = 0;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    const sig = expr[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      i += 1;
      while (i < expr.length) {
        if (expr[i] === "\\") {
          i += 2;
          continue;
        }
        if (expr[i] === fin) break;
        i += 1;
      }
      continue;
    }
    if (ch === "{") profLlaves += 1;
    else if (ch === "}") profLlaves = Math.max(0, profLlaves - 1);
    else if (ch === "(") profParen += 1;
    else if (ch === ")") profParen = Math.max(0, profParen - 1);
    else if (ch === "[") profCorch += 1;
    else if (ch === "]") profCorch = Math.max(0, profCorch - 1);
    else if (profLlaves === 0 && profParen === 0 && profCorch === 0) {
      if (ch === "?" && sig !== ".") return sig === "?" ? "??" : "?";
      if (ch === "&" && sig === "&") return "&&";
      if (ch === "|" && sig === "|") return "||";
    }
  }
  return null;
}

/** Detecta si un tag `<Route ...>` contiene un atributo spread `{...expr}` en su nivel superior. */
function tieneSpreadEnTagRoute(bloque) {
  let prof = 0;
  for (let i = 6; i < bloque.length; i += 1) {
    const ch = bloque[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      i += 1;
      while (i < bloque.length) {
        if (bloque[i] === "\\") {
          i += 2;
          continue;
        }
        if (bloque[i] === fin) break;
        i += 1;
      }
      continue;
    }
    if (ch === "{") {
      if (prof === 0 && bloque.slice(i + 1).trimStart().startsWith("...")) return true;
      prof += 1;
    } else if (ch === "}") {
      prof = Math.max(0, prof - 1);
    }
  }
  return false;
}

/** Comprueba si una expresión JSX es exactamente un componente autocerrado `<Comp ... />` sin hijos. */
function esComponenteJsxAutocerrado(expr) {
  const s = quitarParentesisExteriores(expr);
  const mInicio = /^<[A-Z][\w$.]*(?=[\s/>])/.exec(s);
  if (!mInicio) return false;
  let i = mInicio[0].length;
  let prof = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      i += 1;
      while (i < s.length) {
        if (s[i] === "\\") {
          i += 2;
          continue;
        }
        if (s[i] === fin) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === "{") prof += 1;
    else if (ch === "}") {
      prof -= 1;
      if (prof < 0) return false;
    } else if (prof === 0 && ch === "/" && s[i + 1] === ">") {
      return s.slice(i + 2).trim().length === 0;
    } else if (prof === 0 && ch === ">") {
      return false;
    }
    i += 1;
  }
  return false;
}

/** Divide la parte posterior a `?` de un ternario en `{ ramaSi, ramaNo }` respetando anidación. */
function dividirTernario(resto) {
  let profLlaves = 0;
  let profParen = 0;
  let profCorch = 0;
  let profTernario = 0;
  for (let i = 0; i < resto.length; i += 1) {
    const ch = resto[i];
    const sig = resto[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      const fin = ch;
      i += 1;
      while (i < resto.length) {
        if (resto[i] === "\\") {
          i += 2;
          continue;
        }
        if (resto[i] === fin) break;
        i += 1;
      }
      continue;
    }
    if (ch === "{") profLlaves += 1;
    else if (ch === "}") profLlaves = Math.max(0, profLlaves - 1);
    else if (ch === "(") profParen += 1;
    else if (ch === ")") profParen = Math.max(0, profParen - 1);
    else if (ch === "[") profCorch += 1;
    else if (ch === "]") profCorch = Math.max(0, profCorch - 1);
    else if (profLlaves === 0 && profParen === 0 && profCorch === 0) {
      if (ch === "?" && sig !== "." && sig !== "?") {
        profTernario += 1;
      } else if (ch === ":") {
        if (profTernario === 0) {
          return {
            ramaSi: quitarParentesisExteriores(resto.slice(0, i)),
            ramaNo: quitarParentesisExteriores(resto.slice(i + 1)),
          };
        }
        profTernario -= 1;
      }
    }
  }
  return null;
}

/**
 * Analiza `<Route ...>` en un archivo React Router y devuelve `{ rutas, errores }`.
 * Falla en voz alta ante `<Route>` sin `path` literal, sin `element`, con spread `{...}`,
 * con JSX con hijos `<Wrapper>...</Wrapper>`, con condicionales fuera de `sinPermiso`,
 * elementos desconocidos en `path="*"` o cero rutas encontradas.
 */
function analizarRutasReactRouter(
  codigoAppTsx,
  { archivo = "App.tsx", sinPermiso = [] } = {},
) {
  const limpio = quitarComentarios(codigoAppTsx);
  const setSinPermiso = new Set(
    Array.isArray(sinPermiso)
      ? sinPermiso.filter((s) => typeof s === "string" && s.trim().length > 0)
      : [],
  );
  const aliasRol = new Map();
  for (const m of limpio.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*me\.rol\s*===\s*["']([^"']+)["']/g)) {
    aliasRol.set(m[1], m[2]);
  }

  const rutas = [];
  const errores = [];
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

    if (tieneSpreadEnTagRoute(bloque)) {
      errores.push(`atributo spread {...} no admitido en <Route> de ${archivo}: ${bloque}`);
      continue;
    }

    const mPathAttr = /\bpath\s*=\s*/.exec(bloque);
    if (!mPathAttr) {
      errores.push(`<Route> sin atributo path literal en ${archivo}: ${bloque}`);
      continue;
    }
    const inicioValorPath = mPathAttr.index + mPathAttr[0].length;
    const delimitadorPath = bloque[inicioValorPath];
    let path = null;
    if (delimitadorPath === '"' || delimitadorPath === "'") {
      const finCadena = bloque.indexOf(delimitadorPath, inicioValorPath + 1);
      if (finCadena !== -1) path = bloque.slice(inicioValorPath + 1, finCadena);
    } else if (delimitadorPath === "{") {
      const finLlave = encontrarCierreLlave(bloque, inicioValorPath);
      const exprPath = finLlave !== -1 ? bloque.slice(inicioValorPath + 1, finLlave).trim() : "";
      const mLiteral = /^["']([^"']+)["']$/.exec(exprPath);
      if (mLiteral) {
        path = mLiteral[1];
      } else {
        errores.push(
          `path no literal en <Route path={${exprPath}}> (${archivo}): declare una cadena literal en path`,
        );
        continue;
      }
    }
    if (path === null) {
      errores.push(`path inválido o no literal en <Route> de ${archivo}: ${bloque}`);
      continue;
    }

    // Extraer el contenido de `element={...}`.
    const mElem = /\belement\s*=\s*\{/.exec(bloque);
    if (!mElem) {
      errores.push(`<Route path="${path}"> sin atributo element={...} en ${archivo}`);
      continue;
    }
    const inicioLlave = mElem.index + mElem[0].length - 1;
    const finLlave = encontrarCierreLlave(bloque, inicioLlave);
    const exprElemento =
      finLlave !== -1 ? quitarParentesisExteriores(bloque.slice(inicioLlave + 1, finLlave)) : "";
    if (!exprElemento) {
      errores.push(`<Route path="${path}"> con atributo element vacío o inválido en ${archivo}`);
      continue;
    }

    if (path === "/ayuda") continue;

    if (path === "*") {
      if (/<(?:Inicio|Home)\b/.test(exprElemento)) {
        anadir("/", []);
      } else {
        errores.push(
          `elemento no reconocido en <Route path="*" element={${exprElemento}}> (${archivo}): se esperaba <Inicio /> o <Home />`,
        );
      }
      continue;
    }

    const excluidos = [];
    const mDirecto = /^me\.rol\s*===\s*["']([^"']+)["']\s*\?/.exec(exprElemento);
    const mTernario = !mDirecto ? /^([A-Za-z_$][\w$]*)\s*\?/.exec(exprElemento) : null;
    const matchCondicional = mDirecto ?? (mTernario && aliasRol.has(mTernario[1]) ? mTernario : null);

    if (matchCondicional) {
      const rolExcluido = mDirecto ? mDirecto[1] : aliasRol.get(mTernario[1]);
      const ramas = dividirTernario(exprElemento.slice(matchCondicional[0].length));
      if (!ramas) {
        errores.push(
          `ternario incompleto en ruta '${path}' (${archivo}): ${exprElemento}`,
        );
        continue;
      }
      if (!/^[A-Za-z_$][\w$]*$/.test(ramas.ramaSi) || !setSinPermiso.has(ramas.ramaSi)) {
        errores.push(
          `rama de restricción no reconocida '${ramas.ramaSi}' en ruta '${path}' (${archivo}): declare el identificador en FUENTE_RUTAS.sinPermiso`,
        );
        continue;
      }
      if (!esComponenteJsxAutocerrado(ramas.ramaNo)) {
        errores.push(
          `rama permitida no reconocida en ruta '${path}' (${archivo}): '${ramas.ramaNo}' debe ser un componente JSX autocerrado <Comp ... /> sin hijos`,
        );
        continue;
      }
      excluidos.push(rolExcluido);
    } else {
      const operador = detectarOperadorCondicionalSuperior(exprElemento);
      if (operador !== null) {
        errores.push(
          `expresión condicional/lógica no reconocida (${operador}) en ruta '${path}' (${archivo}): ${exprElemento}. Use 'alias ? SIN_PERMISO : <Pantalla />' o 'me.rol === "<rol>" ? SIN_PERMISO : <Pantalla />'`,
        );
        continue;
      }
      if (!esComponenteJsxAutocerrado(exprElemento)) {
        errores.push(
          `element no reconocido en ruta '${path}' (${archivo}): '${exprElemento}' debe ser un componente JSX autocerrado <Comp ... /> sin hijos`,
        );
        continue;
      }
    }

    anadir(path, excluidos);
  }

  if (rutas.length === 0 && errores.length === 0) {
    errores.push(`Cero rutas encontradas en ${archivo}: no se halló ningún <Route> válido`);
  }

  return { rutas, errores };
}

/**
 * Extrae rutas y perfiles excluidos desde el código de `App.tsx`.
 * Excluye `*` y `/ayuda`; incluye `/` si existe ruta raíz explícita o `<Inicio`/`<Home` en `*`.
 */
export function extraerRutasYPermisos(codigoAppTsx, opciones) {
  return analizarRutasReactRouter(codigoAppTsx, opciones).rutas;
}

/** Extrae y valida una lista estática de literales de cadena (`FUENTE_RUTAS` tipo `"lista"`). */
function extraerListaRutas(codigo, nombre, archivo) {
  const tokens = tokenizar(codigo);
  let pos = 0;
  const actual = () => tokens[pos];

  while (pos < tokens.length) {
    if (actual()?.tipo === "ident" && actual().valor === "export") pos += 1;
    if (actual()?.tipo === "ident" && actual().valor === "const") {
      pos += 1;
      const nombreTok = actual();
      if (!nombreTok || nombreTok.tipo !== "ident") continue;
      pos += 1;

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

      if (actual()?.valor === "=" && nombreTok.valor === nombre) {
        pos += 1;
        if (actual()?.valor !== "[") {
          return {
            rutas: [],
            errores: [`'${nombre}' en ${archivo} debe ser un array literal de cadenas`],
          };
        }
        pos += 1;
        const rutas = [];
        const vistas = new Set();
        const errores = [];
        let elementos = 0;
        while (actual() && actual().valor !== "]") {
          elementos += 1;
          const elemTok = actual();
          const sigTok = tokens[pos + 1];
          const esLiteralSimple =
            elemTok.tipo === "string" && (!sigTok || sigTok.valor === "," || sigTok.valor === "]");
          if (!esLiteralSimple) {
            errores.push(
              `elemento no literal en '${nombre}' de ${archivo} (cerca de '${elemTok.valor}'): todas las rutas deben ser literales de cadena`,
            );
            let prof = 0;
            while (actual()) {
              const v = actual().valor;
              if (v === "[" || v === "{" || v === "(") prof += 1;
              else if (v === "]" || v === "}" || v === ")") {
                if (prof === 0) break;
                prof -= 1;
              } else if (v === "," && prof === 0) {
                break;
              }
              pos += 1;
            }
          } else {
            const valor = elemTok.valor;
            if (valor !== "/ayuda" && !vistas.has(valor)) {
              vistas.add(valor);
              rutas.push({ ruta: valor, excluidos: [] });
            }
            pos += 1;
          }
          if (actual()?.valor === ",") pos += 1;
        }
        if (elementos === 0) {
          errores.push(`la lista '${nombre}' en ${archivo} está vacía`);
        }
        return { rutas, errores };
      }
      continue;
    }
    pos += 1;
  }

  return {
    rutas: [],
    errores: [`no se encontró la constante '${nombre}' en ${archivo}`],
  };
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
  const fuenteRutas = exportados.get("FUENTE_RUTAS");
  const excepcionPerfiles = exportados.get("EXCEPCION_PERFILES");

  return {
    articulos,
    novedades,
    excepcionesRutas,
    excepcionesArchivos,
    fuenteRutas,
    excepcionPerfiles,
  };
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
        const { fuenteRutas } = parsearCatalogo(readFileSync(rutaCatalogo, "utf8"));
        if (fuenteRutas !== undefined) {
          infracciones.push({
            app,
            regla: 1,
            motivo: `apps/${app} ya declara FUENTE_RUTAS en src/web/ayuda/catalogo.ts; retírela de PENDIENTES en scripts/check-ayuda.mjs`,
          });
        }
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
    const {
      articulos,
      novedades,
      excepcionesRutas,
      excepcionesArchivos,
      fuenteRutas,
      excepcionPerfiles,
    } = parsearCatalogo(codigoCatalogo);

    // Regla 2 y 3: fuente explícita de rutas (`FUENTE_RUTAS`) vs catálogo.
    let rutasExtraidas = [];
    let tipoFuenteValido = null;
    const esReactRouter =
      fuenteRutas &&
      typeof fuenteRutas === "object" &&
      fuenteRutas.tipo === "react-router" &&
      typeof fuenteRutas.archivo === "string" &&
      fuenteRutas.archivo.trim().length > 0;
    const esLista =
      fuenteRutas &&
      typeof fuenteRutas === "object" &&
      fuenteRutas.tipo === "lista" &&
      typeof fuenteRutas.archivo === "string" &&
      fuenteRutas.archivo.trim().length > 0 &&
      typeof fuenteRutas.nombre === "string" &&
      fuenteRutas.nombre.trim().length > 0;

    if (!esReactRouter && !esLista) {
      infracciones.push({
        app,
        regla: 2,
        motivo: `falta o no se reconoce FUENTE_RUTAS en apps/${app}/src/web/ayuda/catalogo.ts (declare { tipo: "react-router", archivo } o { tipo: "lista", archivo, nombre })`,
      });
    } else {
      tipoFuenteValido = fuenteRutas.tipo;
      const archivoFuente = fuenteRutas.archivo.split("\\").join("/");
      const rutaFuenteAbs = resolve(dirApp, archivoFuente);
      if (!rutaFuenteAbs.startsWith(dirApp + sep) || !existsSync(rutaFuenteAbs)) {
        infracciones.push({
          app,
          regla: 2,
          motivo: `FUENTE_RUTAS referencia un archivo inexistente: '${archivoFuente}'`,
        });
      } else {
        const codigoFuente = readFileSync(rutaFuenteAbs, "utf8");
        const analisis = esReactRouter
          ? analizarRutasReactRouter(codigoFuente, {
              archivo: archivoFuente,
              sinPermiso: fuenteRutas.sinPermiso,
            })
          : extraerListaRutas(codigoFuente, fuenteRutas.nombre, archivoFuente);
        rutasExtraidas = analisis.rutas;
        for (const err of analisis.errores) {
          infracciones.push({ app, regla: 2, motivo: err });
        }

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
              motivo: `la ruta '${ruta}' de ${archivoFuente} no tiene ningún artículo en catalogo.ts ni entrada en EXCEPCIONES_RUTAS`,
            });
          }
        }

        // Regla 3: sin rutas huérfanas en catalogo.ts ni en EXCEPCIONES_RUTAS.
        if (analisis.errores.length === 0) {
          for (const articulo of articulos) {
            for (const ruta of articulo.rutas ?? []) {
              if (ruta === "/" || ruta === "/ayuda") continue;
              if (!rutasCodigo.has(ruta)) {
                infracciones.push({
                  app,
                  regla: 3,
                  motivo: `ruta huérfana '${ruta}' en el artículo '${articulo.id}': no existe en ${archivoFuente}`,
                });
              }
            }
          }
          for (const ruta of Object.keys(excepcionesRutas)) {
            if (!rutasCodigo.has(ruta)) {
              infracciones.push({
                app,
                regla: 3,
                motivo: `ruta huérfana '${ruta}' en EXCEPCIONES_RUTAS: no existe en ${archivoFuente}`,
              });
            }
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

    // Regla 6: coherencia bidireccional de perfiles y permisos (fail-loud sin EXCEPCION_PERFILES).
    const tieneExcepcionPerfiles = Boolean(
      excepcionPerfiles &&
        typeof excepcionPerfiles === "object" &&
        motivoDe(excepcionPerfiles),
    );
    if (tipoFuenteValido === "lista") {
      if (!tieneExcepcionPerfiles) {
        infracciones.push({
          app,
          regla: 6,
          motivo: `FUENTE_RUTAS de tipo 'lista' no permite verificar permisos por perfil; declare EXCEPCION_PERFILES = { motivo: "..." } en catalogo.ts`,
        });
      }
    } else if (tipoFuenteValido === "react-router") {
      const rutaMeTs = join(dirApp, "src", "shared", "me.ts");
      const roles = existsSync(rutaMeTs) ? extraerRolesMe(readFileSync(rutaMeTs, "utf8")) : [];
      if (roles.length === 0) {
        if (!tieneExcepcionPerfiles) {
          infracciones.push({
            app,
            regla: 6,
            motivo: `no se pudieron extraer roles desde src/shared/me.ts; defina la unión de roles o declare EXCEPCION_PERFILES = { motivo: "..." } en catalogo.ts`,
          });
        }
      } else if (rutasExtraidas.length > 0) {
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
