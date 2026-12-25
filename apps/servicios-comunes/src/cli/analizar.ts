import { COLUMNAS, ETIQUETA_COLUMNA } from "../shared/tablero.js";
import {
  NO_EXISTE,
  OPCION_SIMULAR,
  OPCIONES_GLOBALES,
  ORDEN_POR_NOMBRE,
  ORDENES,
} from "./ordenes.js";
import { leerColumna, leerFecha, leerTarea, normalizar, parecidos } from "./texto.js";
import type { Arg, Orden } from "./tipos.js";

/* Análisis de argumentos derivado de los datos de `ordenes.ts`: no hay otra lista de opciones. */

export type Valor = string | number | boolean | string[] | number[];

export type Valores = {
  /** Por nombre: la tarea ya es su número, la columna su clave y la fecha `AAAA-MM-DD`. */
  posicionales: Record<string, string | number | undefined>;
  opciones: Record<string, Valor | undefined>;
  json: boolean;
  simular: boolean;
  ayuda: boolean;
};

export type ErrorUso = { mensaje: string; sugerencias: string[] };

const nombreOpcion = (texto: string) => normalizar(texto).replace(/_/g, "-");

/** Las opciones que admite una orden: las suyas, las globales y `--simular` si escribe. */
export function opcionesDe(orden: Orden): Arg[] {
  return [...orden.opciones, ...OPCIONES_GLOBALES, ...(orden.escribe ? [OPCION_SIMULAR] : [])];
}

function convertir(arg: Arg, texto: string): { valor?: string | number; error?: string } {
  const crudo = texto.trim();
  switch (arg.tipo) {
    case "entero": {
      if (!/^\d{1,9}$/.test(crudo) || Number(crudo) < 1) {
        return { error: `«${texto}» no es un número entero positivo.` };
      }
      return { valor: Number(crudo) };
    }
    case "tarea": {
      const n = leerTarea(crudo);
      return n === undefined
        ? { error: `«${texto}» no es una tarea. Escríbela como DES-0012, des-12 o 12.` }
        : { valor: n };
    }
    case "fecha": {
      const f = leerFecha(crudo);
      return f === undefined
        ? { error: `«${texto}» no es una fecha. Escríbela como 2027-01-15 o 15/01/2027.` }
        : { valor: f };
    }
    case "columna": {
      const c = leerColumna(crudo);
      return c === undefined
        ? { error: `«${texto}» no es una columna.`, valor: undefined }
        : { valor: c };
    }
    default: {
      if (crudo === "" && arg.tipo !== "ruta") return { error: "está vacío." };
      if (arg.formato && !arg.formato.patron.test(crudo)) {
        const minuscula = crudo.toLowerCase();
        return {
          error: `«${texto}» ${arg.formato.mensaje}${
            minuscula !== crudo && arg.formato.patron.test(minuscula)
              ? ` ¿Querías decir «${minuscula}»?`
              : ""
          }`,
        };
      }
      return { valor: arg.tipo === "ruta" ? texto : crudo };
    }
  }
}

/** Los valores admitidos de una columna que no existe: las más parecidas y la lista. */
function sugerirColumna(texto: string): string[] {
  const candidatos = COLUMNAS.flatMap((c) => [c, ETIQUETA_COLUMNA[c]]);
  const parecida = parecidos(texto, candidatos)[0];
  const clave = parecida ? leerColumna(parecida) : undefined;
  return [
    ...(clave ? [`¿Querías decir «${clave}»?`] : []),
    `Las columnas son: ${COLUMNAS.map((c) => `${c} (${ETIQUETA_COLUMNA[c]})`).join(", ")}.`,
  ];
}

export function analizar(
  orden: Orden,
  argv: readonly string[],
): { valores?: Valores; errores: ErrorUso[] } {
  const errores: ErrorUso[] = [];
  const admitidas = opcionesDe(orden);
  const porNombre = new Map<string, Arg>();
  for (const a of admitidas) {
    porNombre.set(nombreOpcion(a.nombre), a);
    for (const alias of a.alias ?? []) porNombre.set(nombreOpcion(alias), a);
  }
  // Quien se olvida de que la tarea va sin opción escribe --tarea DES-0012 o --id 12: se entiende igual.
  const comoArgumento = new Map<string, string>();
  for (const a of orden.posicionales) {
    comoArgumento.set(nombreOpcion(a.nombre), a.nombre);
    if (a.tipo === "tarea") for (const otro of ["id", "codigo"]) comoArgumento.set(otro, a.nombre);
  }
  const crudas = new Map<string, string[]>();
  const banderas = new Set<string>();
  const sueltos: string[] = [];
  const suelto: Record<string, string> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    if (token === "--") {
      sueltos.push(...argv.slice(i + 1));
      break;
    }
    const largo = token.startsWith("--");
    if (
      !largo &&
      !(token.startsWith("-") && token.length === 2 && /[a-z]/i.test(token[1] as string))
    ) {
      sueltos.push(token);
      continue;
    }
    const sinGuiones = largo ? token.slice(2) : token.slice(1);
    const igual = sinGuiones.indexOf("=");
    const escrito = igual === -1 ? sinGuiones : sinGuiones.slice(0, igual);
    const conValor = igual === -1 ? undefined : sinGuiones.slice(igual + 1);
    const arg = porNombre.get(nombreOpcion(escrito));
    const alias = comoArgumento.get(nombreOpcion(escrito));
    if (!arg && alias !== undefined && conValor === undefined && argv[i + 1] !== undefined) {
      suelto[alias] = argv[i + 1] as string;
      i++;
      continue;
    }
    if (!arg) {
      const otras = ORDENES.filter(
        (o) =>
          o !== orden &&
          opcionesDe(o).some((a) => nombreOpcion(a.nombre) === nombreOpcion(escrito)),
      ).map((o) => o.nombre);
      const cerca = parecidos(
        escrito,
        admitidas.map((a) => a.nombre),
      );
      errores.push({
        mensaje: `La opción --${escrito} no existe en «${orden.nombre}».`,
        sugerencias: [
          ...(cerca.length > 0
            ? [`¿Querías decir ${cerca.map((c) => `--${c}`).join(" o ")}?`]
            : []),
          ...(otras.length > 0 ? [`Esa opción es de: ${otras.join(", ")}.`] : []),
          `Opciones de «${orden.nombre}»: ${admitidas.map((a) => `--${a.nombre}`).join(" ")}`,
        ],
      });
      // Si la opción mal escrita llevaba valor, no lo tomes por un argumento suelto.
      if (
        conValor === undefined &&
        argv[i + 1] !== undefined &&
        !(argv[i + 1] as string).startsWith("-")
      )
        i++;
      continue;
    }
    if (arg.tipo === "bandera") {
      const v = conValor === undefined ? "true" : normalizar(conValor);
      if (["true", "si", "1", "yes"].includes(v)) banderas.add(arg.nombre);
      else if (["false", "no", "0"].includes(v)) banderas.delete(arg.nombre);
      else errores.push({ mensaje: `--${arg.nombre} no lleva valor.`, sugerencias: [] });
      continue;
    }
    let valor = conValor;
    if (valor === undefined) {
      const siguiente = argv[i + 1];
      if (siguiente === undefined || siguiente.startsWith("--")) {
        errores.push({
          mensaje: `Falta el valor de --${arg.nombre}.`,
          sugerencias: [
            `Ejemplo: --${arg.nombre} ${/\s/.test(arg.ejemplo ?? "") ? `"${arg.ejemplo}"` : (arg.ejemplo ?? "valor")}`,
          ],
        });
        continue;
      }
      valor = siguiente;
      i++;
    }
    const antes = crudas.get(arg.nombre) ?? [];
    if (antes.length > 0 && !arg.repetible) {
      errores.push({ mensaje: `--${arg.nombre} solo se puede poner una vez.`, sugerencias: [] });
      continue;
    }
    antes.push(valor);
    crudas.set(arg.nombre, antes);
  }

  // «ver tarea 7»: sobra la palabra. Se propone la orden bien escrita; no se adivina.
  const primero = orden.posicionales[0];
  const palabra = sueltos[0];
  if (
    primero?.tipo === "tarea" &&
    palabra !== undefined &&
    ["tarea", "tareas", "des", "id", "numero"].includes(normalizar(palabra)) &&
    sueltos[1] !== undefined &&
    leerTarea(sueltos[1]) !== undefined
  ) {
    errores.push({
      mensaje: `Sobra la palabra «${palabra}» delante del número de la tarea.`,
      sugerencias: [`Escribe solo el número: desarrollo ${orden.nombre} ${sueltos[1]}`],
    });
    return { errores };
  }

  const opciones: Record<string, Valor | undefined> = {};
  for (const [nombre, lista] of crudas) {
    const arg = porNombre.get(nombreOpcion(nombre)) as Arg;
    const trozos =
      arg.repetible && arg.tipo !== "ruta" ? lista.flatMap((v) => v.split(",")) : lista;
    const convertidos: (string | number)[] = [];
    for (const t of trozos) {
      if (arg.repetible && t.trim() === "") continue;
      const r = convertir(arg, t);
      if (r.error !== undefined) {
        errores.push({
          mensaje: `--${arg.nombre}: ${r.error}`,
          sugerencias: arg.tipo === "columna" ? sugerirColumna(t) : [],
        });
      } else if (r.valor !== undefined) convertidos.push(r.valor);
    }
    if (convertidos.length > 0) {
      opciones[arg.nombre] = arg.repetible
        ? (convertidos as string[] | number[])
        : (convertidos[0] as string | number);
    }
  }
  for (const b of banderas) opciones[b] = true;

  const posicionales: Valores["posicionales"] = {};
  orden.posicionales.forEach((arg, i) => {
    const t = suelto[arg.nombre] ?? sueltos[i];
    if (t === undefined) return;
    const r = convertir(arg, t);
    if (r.error !== undefined) {
      errores.push({
        mensaje: `${arg.nombre}: ${r.error}`,
        sugerencias: arg.tipo === "columna" ? sugerirColumna(t) : [],
      });
    } else posicionales[arg.nombre] = r.valor;
  });
  for (const sobra of sueltos.slice(orden.posicionales.length)) {
    const parecida = admitidas.find((a) => nombreOpcion(a.nombre) === nombreOpcion(sobra));
    errores.push({
      mensaje: `Sobra el argumento «${sobra}».`,
      sugerencias: parecida
        ? [`Las opciones llevan dos guiones: --${parecida.nombre} <valor>.`]
        : [`Si es un texto con espacios, ponlo entre comillas dobles.`],
    });
  }

  const ayuda = banderas.has("ayuda");
  if (!ayuda) {
    for (const arg of orden.opciones) {
      if (
        arg.obligatorio &&
        opciones[arg.nombre] === undefined &&
        !errores.some((e) => e.mensaje.startsWith(`--${arg.nombre}`))
      ) {
        errores.push({
          mensaje: `Falta --${arg.nombre}.`,
          sugerencias: [
            `${arg.ayuda} Ejemplo: --${arg.nombre} ${/\s/.test(arg.ejemplo ?? "") ? `"${arg.ejemplo}"` : (arg.ejemplo ?? "valor")}`,
          ],
        });
      }
    }
    for (const arg of orden.posicionales) {
      if (
        arg.obligatorio &&
        posicionales[arg.nombre] === undefined &&
        !errores.some((e) => e.mensaje.startsWith(`${arg.nombre}:`))
      ) {
        errores.push({
          mensaje: `Falta ${arg.nombre === "tarea" ? "la tarea" : `«${arg.nombre}»`}.`,
          sugerencias: [`${arg.ayuda} Ejemplo: ${arg.ejemplo ?? ""}`.trim()],
        });
      }
    }
  }

  return {
    errores,
    valores: {
      posicionales,
      opciones,
      json: banderas.has("json"),
      simular: banderas.has("simular"),
      ayuda,
    },
  };
}

/** Busca una orden por su nombre. Una orden que no existe nunca se «adivina»: solo se proponen otras. */
export function buscarOrden(nombre: string): {
  orden?: Orden;
  mensaje?: string;
  sugerencias: string[];
} {
  const n = nombreOpcion(nombre);
  const exacta = ORDEN_POR_NOMBRE.get(n);
  if (exacta) return { orden: exacta, sugerencias: [] };
  const explicacion = NO_EXISTE[n];
  const porSinonimo = ORDENES.filter((o) => o.sinonimos.some((s) => nombreOpcion(s) === n)).map(
    (o) => o.nombre,
  );
  const cerca = parecidos(
    n,
    ORDENES.map((o) => o.nombre),
  );
  const propuestas = [...new Set([...porSinonimo, ...cerca])].slice(0, 3);
  return {
    mensaje: `La orden «${nombre}» no existe.`,
    sugerencias: [
      ...(explicacion ? [explicacion] : []),
      ...(propuestas.length > 0
        ? [
            `¿Querías decir ${propuestas.map((p) => `«${p}»`).join(" o ")}? Prueba: desarrollo ayuda ${propuestas[0]}`,
          ]
        : []),
      "Todas las órdenes: desarrollo ayuda",
    ],
  };
}
