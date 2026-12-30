import {
  AMBITOS,
  type AplicacionAmbito,
  ambitoDe,
  type ParteAmbito,
  parteDisponible,
} from "../shared/ambitos";

/** Lo que se elige en cada parte: 0 sin acceso, 1 leer, 2 leer y cambiar (en una parte que solo cambia, cambiar). */
export type Valor = 0 | 1 | 2;
/** Aplicación → parte → valor. */
export type Seleccion = Record<string, Record<string, Valor>>;

export const NIVELES_DE_APLICACION: readonly { valor: Valor; etiqueta: string }[] = [
  { valor: 0, etiqueta: "Sin acceso" },
  { valor: 1, etiqueta: "Leer" },
  { valor: 2, etiqueta: "Leer y cambiar" },
];

/** Los niveles que ofrece una aplicación entera: solo los que admite al menos una de sus partes. */
export function nivelesDeAplicacion(
  aplicacion: AplicacionAmbito,
): { valor: Valor; etiqueta: string }[] {
  return NIVELES_DE_APLICACION.filter(({ valor }) => {
    if (valor === 0) return true;
    if (valor === 1) return aplicacion.partes.some((p) => p.niveles.includes("leer"));
    return aplicacion.partes.some((p) => p.niveles.includes("cambiar"));
  });
}

const TEXTO: Record<Valor, string> = { 0: "sin acceso", 1: "leer", 2: "leer y cambiar" };

/** Los valores que ofrece una parte: solo los niveles que tiene. */
export function valoresDe(parte: ParteAmbito): Valor[] {
  return [
    0,
    ...(parte.niveles.includes("leer") ? ([1] as const) : []),
    ...(parte.niveles.includes("cambiar") ? ([2] as const) : []),
  ];
}

/** El valor más alto de la parte que no pasa de `tope`; una parte que no se puede elegir se queda sin acceso. */
const hasta = (aplicacion: AplicacionAmbito, parte: ParteAmbito, tope: Valor): Valor =>
  parteDisponible(aplicacion, parte)
    ? ([...valoresDe(parte)].reverse().find((v) => v <= tope) ?? 0)
    : 0;

export const seleccionVacia = (aplicaciones: readonly AplicacionAmbito[]): Seleccion =>
  Object.fromEntries(
    aplicaciones.map((a) => [
      a.clave,
      Object.fromEntries(a.partes.map((p) => [p.clave, 0 as Valor])),
    ]),
  );

/** El nivel de toda la aplicación: cada parte queda en su valor más alto que no pase del elegido. */
export function ponerAplicacion(
  aplicacion: AplicacionAmbito,
  seleccion: Seleccion,
  valor: Valor,
): Seleccion {
  return {
    ...seleccion,
    [aplicacion.clave]: Object.fromEntries(
      aplicacion.partes.map((p) => [p.clave, hasta(aplicacion, p, valor)]),
    ),
  };
}

export function ponerParte(
  aplicacion: AplicacionAmbito,
  seleccion: Seleccion,
  parte: ParteAmbito,
  valor: Valor,
): Seleccion {
  return {
    ...seleccion,
    [aplicacion.clave]: {
      ...seleccion[aplicacion.clave],
      [parte.clave]: hasta(aplicacion, parte, valor) === valor ? valor : 0,
    },
  };
}

/** El nivel de toda la aplicación si las partes son las que da ese nivel; si no, `null` («Personalizado»). */
export function valorDeAplicacion(
  aplicacion: AplicacionAmbito,
  seleccion: Seleccion,
): Valor | null {
  const actual = seleccion[aplicacion.clave] ?? {};
  for (const { valor } of nivelesDeAplicacion(aplicacion)) {
    const esperado = ponerAplicacion(aplicacion, {}, valor)[aplicacion.clave] ?? {};
    if (aplicacion.partes.every((p) => (actual[p.clave] ?? 0) === esperado[p.clave])) return valor;
  }
  return null;
}

/** «Leer todo»: leer en todo lo que está disponible. */
export const leerTodo = (aplicaciones: readonly AplicacionAmbito[]): Seleccion =>
  aplicaciones.reduce(
    (s, a) => (a.disponible ? ponerAplicacion(a, s, 1) : s),
    seleccionVacia(aplicaciones),
  );

/** Los ámbitos que se envían. */
export function ambitosElegidos(
  aplicaciones: readonly AplicacionAmbito[],
  seleccion: Seleccion,
): string[] {
  return aplicaciones.flatMap((a) =>
    a.partes.flatMap((p) => {
      const valor = seleccion[a.clave]?.[p.clave] ?? 0;
      return valor === 0 ? [] : [ambitoDe(a.clave, p.clave, valor === 2 ? "cambiar" : "leer")];
    }),
  );
}

/** Las partes que solo tienen el nivel de cambiar: lo que «Leer y cambiar» incluye y no se ve a primera vista. */
const soloCambian = (a: AplicacionAmbito) =>
  a.partes.filter((p) => p.niveles.length === 1 && p.niveles[0] === "cambiar");

/** El nombre en minúscula inicial, sin tocar siglas ni nombres propios: «Issues y PR de GitHub» pasa a «issues y PR de GitHub». */
const enFrase = (nombre: string) => nombre.charAt(0).toLowerCase() + nombre.slice(1);

/** Una parte con su nivel, salvo la que solo cambia: su nombre ya lo dice. */
const textoDeParte = (p: ParteAmbito, valor: Valor) =>
  p.niveles.length === 1 && p.niveles[0] === "cambiar"
    ? enFrase(p.nombre)
    : `${enFrase(p.nombre)} (${TEXTO[valor]})`;

function textoDeAplicacion(a: AplicacionAmbito, partes: Record<string, Valor>): string | null {
  const dados = a.partes.filter((p) => (partes[p.clave] ?? 0) > 0);
  if (dados.length === 0) return null;
  const nivel = valorDeAplicacion(a, { [a.clave]: partes });
  if (nivel !== null && nivel > 0) {
    const incluidas = nivel === 2 ? soloCambian(a).map((p) => enFrase(p.nombre)) : [];
    return incluidas.length > 0
      ? `${TEXTO[nivel]}, incluido ${incluidas.join(" y ")}`
      : TEXTO[nivel];
  }
  return dados.map((p) => textoDeParte(p, partes[p.clave] ?? 0)).join(", ");
}

/** «Este token podrá»: una línea por aplicación con algo elegido. */
export function resumenDe(
  aplicaciones: readonly AplicacionAmbito[],
  seleccion: Seleccion,
): { clave: string; nombre: string; texto: string }[] {
  return aplicaciones.flatMap((a) => {
    const texto = textoDeAplicacion(a, seleccion[a.clave] ?? {});
    return texto === null ? [] : [{ clave: a.clave, nombre: a.nombre, texto }];
  });
}

/** ¿Incluye cambiar personas o permisos? */
export const avisoRojo = (
  aplicaciones: readonly AplicacionAmbito[],
  seleccion: Seleccion,
): boolean =>
  aplicaciones.some(
    (a) => a.soloAdministracion && Object.values(seleccion[a.clave] ?? {}).some((v) => v === 2),
  );

/** Los ámbitos guardados de un token, para la lista: por aplicación, con el nivel si coincide con uno. */
export function describirAmbitos(ambitos: readonly string[]): string[] {
  const conocidos = new Set<string>();
  const porAplicacion = new Map<string, Record<string, Valor>>();
  for (const a of AMBITOS) {
    for (const p of a.partes) {
      for (const n of p.niveles) {
        const ambito = ambitoDe(a.clave, p.clave, n);
        if (!ambitos.includes(ambito)) continue;
        conocidos.add(ambito);
        const partes = porAplicacion.get(a.clave) ?? {};
        partes[p.clave] = n === "cambiar" ? 2 : (Math.max(partes[p.clave] ?? 0, 1) as Valor);
        porAplicacion.set(a.clave, partes);
      }
    }
  }
  const lineas = AMBITOS.flatMap((a) => {
    const partes = porAplicacion.get(a.clave);
    const texto = partes && textoDeAplicacion(a, partes);
    return texto ? [`${a.nombre}: ${texto}`] : [];
  });
  return [...lineas, ...ambitos.filter((a) => !conocidos.has(a))];
}
