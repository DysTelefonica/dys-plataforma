import type { Dato, Limites, Orden } from "../../shared/ordenes.js";
import { parecidos } from "../texto.js";
import { OPCIONES_DE_DYS, type ValorOpcion } from "./argumentos.js";
import { unir, type Valor, valor } from "./comando.js";
import { ErrorDys } from "./errores.js";
import { externo, linea } from "./salida.js";

/*
 * Lo que `dys` hace con una orden que una aplicación declara: decidir si se puede fiar de ella, comprobar los datos
 * que escribe la persona con lo que la orden dice admitir, y construir la dirección. La dirección sale de la fija
 * de la Lanzadera, la base de la aplicación y la ruta declarada, y se comprueba al final: una declaración hostil no
 * puede llevar el token a otra parte.
 */

/** Un camino que empieza y acaba en `/`, sin tramos vacíos ni punto, sin `..`, sin `\\` ni dirección completa. */
export const BASE = /^\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/)*$/;
const NOMBRE_DATO = /^[A-Za-z][A-Za-z0-9_-]*$/;
const TRAMO_LITERAL = /^[A-Za-z0-9._~-]+$/;
const TRAMO_PARAMETRO = /^:([A-Za-z][A-Za-z0-9_]*)$/;
const RESERVADOS: readonly string[] = OPCIONES_DE_DYS;
const JSON_TIPO = /^application\/(?:[\w.+-]*\+)?json$/;

/** Los nombres de los `:parametros` de una ruta, o `undefined` si algún tramo no es un nombre o un parámetro. */
function parametrosDe(ruta: string): string[] | undefined {
  if (!ruta.startsWith("/api/")) return undefined;
  const nombres: string[] = [];
  for (const tramo of ruta.slice(1).split("/")) {
    const p = TRAMO_PARAMETRO.exec(tramo);
    if (p) nombres.push(p[1] as string);
    else if (!TRAMO_LITERAL.test(tramo) || tramo === "." || tramo === "..") return undefined;
  }
  return nombres;
}

/** Una orden de la que se puede fiar: su ruta no se sale de `/api/` y sus datos se pueden escribir. */
export function ordenUsable(o: Orden): boolean {
  const parametros = parametrosDe(o.ruta);
  if (!parametros) return false;
  const nombres = o.datos.map((d) => d.nombre);
  if (new Set(nombres).size !== nombres.length) return false;
  if (nombres.some((n) => !NOMBRE_DATO.test(n) || RESERVADOS.includes(n))) return false;
  const enRuta = o.datos.filter((d) => d.donde === "ruta").map((d) => d.nombre);
  return (
    parametros.every((p) => enRuta.includes(p)) &&
    enRuta.every((n) => parametros.includes(n)) &&
    new Set(parametros).size === parametros.length
  );
}

/**
 * Lo que `dys` sabe ejecutar hoy:
 * - lectura (`leer`): un `GET` con datos en la ruta o en la consulta (sin objetos ni archivos);
 * - escritura (`cambiar`): `POST`, `PATCH`, `PUT` o `DELETE` con datos en la ruta, la consulta o el cuerpo JSON
 *   (todavía no sube ficheros).
 */
export const ejecutable = (o: Orden): boolean => {
  if (o.datos.some((d) => d.donde === "archivo" || d.tipo === "archivo")) return false;
  if (o.nivel === "leer") {
    return (
      o.metodo === "GET" &&
      o.datos.every((d) => (d.donde === "ruta" || d.donde === "consulta") && d.tipo !== "objeto")
    );
  }
  return o.metodo !== "GET" && o.datos.every((d) => d.donde === "cuerpo" || d.tipo !== "objeto");
};

/** Si la orden devuelve JSON; si no, hay que guardarla en un fichero. */
export const devuelveJson = (o: Orden): boolean =>
  o.devuelve.some((t) => JSON_TIPO.test(t.split(";")[0]?.trim().toLowerCase() ?? ""));

const EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/csv": "csv",
  "text/plain": "txt",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
export const nombreDeFichero = (o: Orden): string =>
  `${o.nombre}.${EXTENSION[o.devuelve[0]?.split(";")[0]?.trim().toLowerCase() ?? ""] ?? "bin"}`;

/* ---- la dirección ---- */

/**
 * `<dirección fija><base><ruta>` con los valores de la ruta codificados. Falla si el resultado no está en la misma
 * dirección, no empieza por la base de la aplicación o no es exactamente lo que se esperaba (un `..` lo cambiaría).
 */
export function construirUrl(
  direccion: string,
  base: string,
  orden: Pick<Orden, "ruta" | "datos">,
  valores: Readonly<Record<string, string>>,
): URL {
  const invalida = () =>
    new ErrorDys(
      "direccion_no_valida",
      "La dirección de la orden no es válida y no se ha llamado a nadie: dys solo pide a la dirección de la Lanzadera, dentro de la aplicación.",
      1,
    );
  if (!BASE.test(base)) throw invalida();
  const origen = new URL(direccion).origin;
  const tramos = orden.ruta
    .slice(1)
    .split("/")
    .map((t) => {
      const p = TRAMO_PARAMETRO.exec(t);
      if (!p) return t;
      const v = valores[p[1] as string];
      if (v === undefined || v === "." || v === "..") throw invalida();
      return encodeURIComponent(v);
    });
  const ruta = `${base}${tramos.join("/")}`;
  const consulta = new URLSearchParams();
  for (const d of orden.datos.filter((x) => x.donde === "consulta")) {
    const v = valores[d.nombre];
    if (v !== undefined) consulta.set(d.nombre, v);
  }
  let url: URL;
  try {
    url = new URL(`${origen}${ruta}${consulta.size > 0 ? `?${consulta}` : ""}`);
  } catch {
    throw invalida();
  }
  if (url.origin !== origen || url.pathname !== ruta || !url.pathname.startsWith(`${base}api/`))
    throw invalida();
  return url;
}

/* ---- los datos que escribe la persona ---- */

export type FalloDeDato = { mensaje: string };
export type Comprobado = {
  /** Los valores buenos en texto (para ruta, consulta y para reconstruir órdenes sugeridas). */
  valores: Record<string, string>;
  /** El cuerpo JSON listo para enviar, o `undefined` si la orden no declara datos de cuerpo. */
  cuerpo: Record<string, unknown> | undefined;
  /** Lo que se propone en su lugar para un valor que casi vale. */
  sugeridos: Record<string, string>;
  fallos: FalloDeDato[];
};

const LISTA_MAX = 8;
/** Los primeros valores que admite un dato. Los escribe la aplicación: salen limpios, como todo lo de fuera. */
const losPrimeros = (valores: readonly string[]): string =>
  valores
    .slice(0, LISTA_MAX)
    .map((v) => linea(v, 40))
    .join(", ");
/** Una ayuda acaba en punto; dentro de una frase, sobra. */
const sinPunto = (texto: string): string => texto.replace(/\.$/, "");

function limitesTexto(valor: string, l: Limites, de: string): string | undefined {
  const largo = [...valor].length;
  if (l.largoMax !== undefined && largo > l.largoMax)
    return `${externo(valor, 40)} tiene más de ${l.largoMax} caracteres.`;
  if (l.largoMin !== undefined && largo < l.largoMin)
    return `${externo(valor, 40)} tiene menos de ${l.largoMin} caracteres.`;
  if (l.patron !== undefined) {
    let cumple = true;
    try {
      cumple = new RegExp(`^(?:${l.patron})$`).test(valor);
    } catch {
      /* un patrón que no se entiende no se aplica: lo decide el servidor */
    }
    if (!cumple) return `${externo(valor, 40)} no tiene la forma que pide ${de}.`;
  }
  return undefined;
}

type Sugerencia = { mensaje: string; sugerido?: string };

/** Un valor suelto frente a lo que admite: devuelve el fallo, y el valor parecido si lo hay. */
function comprobarValor(v: string, l: Limites, de: string): Sugerencia | undefined {
  if (l.valores && !l.valores.includes(v)) {
    const parecido = parecidos(v, l.valores)[0];
    const admitidos = losPrimeros(l.valores);
    return {
      mensaje: `${externo(v, 40)} no es un valor de ${de}.${parecido ? ` ¿Quería decir ${externo(parecido, 40)}?` : ""} Valores admitidos: ${admitidos}${l.valores.length > LISTA_MAX ? ", …" : ""}.`,
      ...(parecido && { sugerido: parecido }),
    };
  }
  const texto = limitesTexto(v, l, de);
  return texto ? { mensaje: texto } : undefined;
}

/** Comprueba lo escrito con lo que la orden declara de cada dato, y nombra lo que falta o sobra. */
export function comprobar(orden: Orden, escritas: ReadonlyMap<string, ValorOpcion[]>): Comprobado {
  const tieneCuerpo = orden.datos.some((d) => d.donde === "cuerpo");
  const r: Comprobado = {
    valores: {},
    cuerpo: tieneCuerpo ? {} : undefined,
    sugeridos: {},
    fallos: [],
  };
  const falla = (mensaje: string): undefined => {
    r.fallos.push({ mensaje });
    return undefined;
  };
  const poner = (d: Dato, texto: string, enCuerpo: unknown) => {
    r.valores[d.nombre] = texto;
    if (d.donde === "cuerpo" && r.cuerpo) r.cuerpo[d.nombre] = enCuerpo;
  };
  const nombres = orden.datos.map((d) => d.nombre);
  for (const k of escritas.keys()) {
    if (nombres.includes(k) || RESERVADOS.includes(k)) continue;
    const p = parecidos(k, nombres)[0];
    falla(`La opción --${linea(k, 40)} no existe.${p ? ` ¿Quería decir --${p}?` : ""}`);
  }
  for (const d of orden.datos) {
    const de = `--${d.nombre}`;
    const crudos = escritas.get(d.nombre) ?? [];
    if (crudos.length === 0) {
      if (d.requerido) falla(`Falta ${de} (${sinPunto(linea(d.ayuda, 100))}).`);
      continue;
    }
    if (crudos.includes(true)) {
      if (d.tipo === "booleano" && crudos.length === 1) poner(d, "true", true);
      else falla(`${de} necesita un valor.`);
      continue;
    }
    const textos = crudos as string[];
    if (d.tipo !== "lista" && textos.length > 1) {
      falla(`${de} solo se puede poner una sola vez.`);
      continue;
    }
    comprobarDato(d, de, textos, r, poner);
  }
  return r;
}

function comprobarDato(
  d: Dato,
  de: string,
  textos: string[],
  r: Comprobado,
  poner: (d: Dato, texto: string, enCuerpo: unknown) => void,
) {
  const falla = (mensaje: string): undefined => {
    r.fallos.push({ mensaje });
    return undefined;
  };
  const l = d.limites;
  if (d.tipo === "lista") {
    if (
      d.donde === "cuerpo" &&
      l.largoMin === undefined &&
      textos.length === 1 &&
      (textos[0] as string).trim() === ""
    ) {
      poner(d, "", []);
      return;
    }
    const items = textos
      .flatMap((t) => t.split(","))
      .map((t) => t.trim())
      .filter((t) => t !== "");
    if (items.length === 0) return falla(`${de} necesita un valor.`);
    if (l.largoMax !== undefined && items.length > l.largoMax)
      return falla(`${de} admite hasta ${l.largoMax} elementos y hay ${items.length}.`);
    if (l.largoMin !== undefined && items.length < l.largoMin)
      return falla(`${de} necesita al menos ${l.largoMin} elementos y hay ${items.length}.`);
    const arreglados: string[] = [];
    let bien = true;
    let arreglable = true;
    for (const item of items) {
      const problema = comprobarValor(item, d.elemento ?? {}, de);
      if (problema) {
        bien = false;
        falla(problema.mensaje);
        if (problema.sugerido === undefined) arreglable = false;
        arreglados.push(problema.sugerido ?? item);
      } else arreglados.push(item);
    }
    if (bien) poner(d, items.join(","), items);
    else if (arreglable) r.sugeridos[d.nombre] = arreglados.join(",");
    return;
  }
  const v = (textos[0] as string).trim();
  if (d.donde === "cuerpo" && /\bnull\b/i.test(d.ayuda) && v.toLowerCase() === "null") {
    poner(d, "null", null);
    return;
  }
  if (v === "") {
    if (
      d.donde === "cuerpo" &&
      d.tipo === "texto" &&
      l.largoMin === undefined &&
      !l.valores &&
      !l.patron
    ) {
      poner(d, "", "");
      return;
    }
    return falla(`${de} necesita un valor.`);
  }
  if (d.tipo === "entero") {
    if (!/^-?\d{1,15}$/.test(v)) return falla(`${externo(v, 40)} no es un número entero.`);
    const n = Number(v);
    if (l.minimo !== undefined && n < l.minimo)
      return falla(`${externo(v, 40)} no vale en ${de}: el mínimo es ${l.minimo}.`);
    if (l.maximo !== undefined && n > l.maximo)
      return falla(`${externo(v, 40)} no vale en ${de}: el máximo es ${l.maximo}.`);
    if (l.valores && !l.valores.includes(v)) {
      const p = comprobarValor(v, l, de);
      if (p?.sugerido) r.sugeridos[d.nombre] = p.sugerido;
      return falla(p?.mensaje ?? `${externo(v, 40)} no vale en ${de}.`);
    }
    poner(d, v, n);
    return;
  }
  if (d.tipo === "booleano") {
    if (!["true", "false"].includes(v.toLowerCase()))
      return falla(`${de} solo admite true o false.`);
    const b = v.toLowerCase() === "true";
    poner(d, String(b), b);
    return;
  }
  if (d.tipo === "objeto") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(v);
    } catch {
      return falla(`${de} debe ser un objeto JSON, por ejemplo {"campo":"valor"}.`);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return falla(`${de} debe ser un objeto JSON, por ejemplo {"campo":"valor"}.`);
    }
    poner(d, v, parsed);
    return;
  }
  if (d.donde === "ruta" && (v === "." || v === ".."))
    return falla(`${externo(v, 40)} no vale en ${de}.`);
  const p = comprobarValor(v, l, de);
  if (p) {
    falla(p.mensaje);
    if (p.sugerido) r.sugeridos[d.nombre] = p.sugerido;
    return;
  }
  poner(d, v, v);
}

/* ---- las órdenes que se proponen ---- */

/** Los valores del ejemplo que la orden declara, solo de los datos que declara. */
export function ejemploDe(o: Orden): Record<string, string> {
  const cuerpo =
    typeof o.ejemplo.cuerpo === "object" &&
    o.ejemplo.cuerpo !== null &&
    !Array.isArray(o.ejemplo.cuerpo)
      ? (o.ejemplo.cuerpo as Record<string, unknown>)
      : undefined;
  const deCuerpo = (nombre: string): string | undefined => {
    if (!cuerpo || !Object.hasOwn(cuerpo, nombre)) return undefined;
    const v = cuerpo[nombre];
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (v === null) return "null";
    if (
      Array.isArray(v) &&
      v.every((x) => typeof x === "string" || typeof x === "number" || typeof x === "boolean")
    )
      return v.map(String).join(",");
    if (typeof v === "object") return JSON.stringify(v);
    return undefined;
  };
  const dados = { ...o.ejemplo.ruta, ...o.ejemplo.consulta };
  return Object.fromEntries(
    o.datos.flatMap((d) => {
      const v =
        d.donde === "cuerpo"
          ? deCuerpo(d.nombre)
          : d.donde === "ruta" || d.donde === "consulta"
            ? dados[d.nombre]
            : undefined;
      return v !== undefined ? [[d.nombre, v]] : [];
    }),
  );
}

/**
 * La orden entera, o `undefined` si no se puede escribir sin riesgo: un dato obligatorio sin valor o con un valor que
 * no se puede escribir en cualquier consola anula la orden; uno opcional se omite.
 */
export function comandoDe(
  clave: string,
  o: Orden,
  valores: Readonly<Record<string, string>>,
  extra: readonly (string | Valor)[] = [],
): string | undefined {
  const partes: (string | Valor)[] = [clave, o.nombre];
  for (const d of o.datos) {
    const v = valores[d.nombre];
    const escrita = v === undefined ? undefined : unir([valor(v)]);
    if (v === undefined || escrita === undefined) {
      if (d.requerido) return undefined;
      continue;
    }
    partes.push(`--${d.nombre}`, valor(v));
  }
  return unir([...partes, ...extra]);
}

const ENTERO = /^\d{1,9}$/;

/**
 * Las órdenes que suelen venir después de `actual`: las que `siguientes` nombra y `dys` sabe hacer, con el ejemplo
 * que declaran, salvo los enteros de la ruta: valen el que la persona escribió con ese nombre o, tras una lista, el
 * de su primer elemento, para que la orden propuesta exista de verdad. Nunca lleva texto de una respuesta.
 */
export function siguientesDe(
  clave: string,
  actual: Orden,
  ordenes: readonly Orden[],
  escritos: Readonly<Record<string, string>>,
  datos?: unknown,
): string[] {
  const primero: unknown = Array.isArray(datos) ? datos[0] : datos;
  const deLaRespuesta = (n: string): string | undefined => {
    if (typeof primero !== "object" || primero === null || !Object.hasOwn(primero, n)) return;
    const v = (primero as Record<string, unknown>)[n];
    return typeof v === "number" ? String(v) : undefined;
  };
  const propios = new Set(
    actual.datos.filter((d) => d.donde === "ruta" && d.tipo === "entero").map((d) => d.nombre),
  );
  const resultado: string[] = [];
  for (const nombre of actual.siguientes) {
    const o = ordenes.find((x) => x.nombre === nombre);
    if (!o || !ejecutable(o)) continue;
    const valores = ejemploDe(o);
    for (const d of o.datos) {
      if (d.donde !== "ruta" || d.tipo !== "entero") continue;
      const v = propios.has(d.nombre) ? escritos[d.nombre] : deLaRespuesta(d.nombre);
      if (v && ENTERO.test(v)) valores[d.nombre] = v;
    }
    const orden = comandoDe(clave, o, valores);
    if (orden && !resultado.includes(orden)) resultado.push(orden);
  }
  return resultado.slice(0, 3);
}

/* ---- la ayuda de una orden ---- */

function describir(d: Dato): string {
  const l = d.limites;
  const partes: string[] = [];
  if (d.tipo === "lista") {
    if (l.largoMin !== undefined && l.largoMax !== undefined)
      partes.push(`de ${l.largoMin} a ${l.largoMax} elementos`);
    else if (l.largoMax !== undefined) partes.push(`hasta ${l.largoMax} elementos`);
    else if (l.largoMin !== undefined) partes.push(`al menos ${l.largoMin} elementos`);
    const e = d.elemento;
    if (e?.valores) partes.push(`cada uno: ${losPrimeros(e.valores)}`);
    if (e?.largoMax !== undefined) partes.push(`cada uno de hasta ${e.largoMax} caracteres`);
    partes.push("repetible o separado por comas");
  } else {
    if (l.minimo !== undefined && l.maximo !== undefined)
      partes.push(`de ${l.minimo} a ${l.maximo}`);
    else if (l.minimo !== undefined) partes.push(`mínimo ${l.minimo}`);
    else if (l.maximo !== undefined) partes.push(`máximo ${l.maximo}`);
    if (l.largoMax !== undefined) partes.push(`hasta ${l.largoMax} caracteres`);
    if (l.valores) partes.push(`valores: ${losPrimeros(l.valores)}`);
  }
  return partes.length > 0 ? `; ${partes.join("; ")}` : "";
}

const TIPO: Record<Dato["tipo"], string> = {
  texto: "texto",
  entero: "número entero",
  booleano: "true o false",
  lista: "lista",
  objeto: "objeto JSON",
  archivo: "fichero",
};

/** Qué hace la orden, qué datos lleva y cuáles son obligatorios. */
export function ayudaDeOrden(o: Orden): string[] {
  const lineas = [`${o.nombre} — ${linea(o.explicacion, 200)}`, `Cuándo: ${linea(o.cuando, 300)}`];
  if (!ejecutable(o)) {
    const esArchivo = o.datos.some((d) => d.donde === "archivo" || d.tipo === "archivo");
    lineas.push(
      esArchivo
        ? "Todavía no desde dys: esta orden sube un fichero y dys todavía no sube ficheros. Se hace desde la aplicación, en el navegador."
        : "Todavía no desde dys: dys todavía no sabe ejecutar esta orden. Se hace desde la aplicación, en el navegador.",
    );
  } else if (o.confirmacionFuerte) {
    lineas.push(
      "Pide confirmación en la Lanzadera: al ejecutarla quedará pendiente hasta que la persona la confirme o la rechace.",
    );
  }
  if (o.datos.length === 0) lineas.push("No lleva datos.");
  else {
    lineas.push("Datos:");
    for (const d of o.datos)
      lineas.push(
        `  --${d.nombre} (${TIPO[d.tipo]}, ${d.requerido ? "obligatorio" : "opcional"}): ${sinPunto(linea(d.ayuda, 160))}${describir(d)}.`,
      );
  }
  if (!devuelveJson(o))
    lineas.push(
      `Devuelve un fichero (${o.devuelve.map((t) => linea(t, 80)).join(", ")}): hay que usar --guardar <fichero>.`,
    );
  return lineas;
}
