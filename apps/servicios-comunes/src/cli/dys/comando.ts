/*
 * Las órdenes que `dys` propone se copian y se pegan en PowerShell, en cmd o en bash: un valor solo se escribe si
 * se puede escribir igual en las tres. Si no, no se propone.
 */

/** Sin comillas: letras, cifras y poco más; nunca al principio un guion, que parecería una opción. */
const SIN_COMILLAS = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;
/** Entre comillas dobles: además letras con tilde, espacios y comas (que en PowerShell separarían argumentos si no van entre comillas). */
const ENTRE_COMILLAS = /^[\p{L}\p{N}][\p{L}\p{N} ._,:/+=-]*$/u;
const OPCION = /^--[A-Za-z][A-Za-z0-9_-]*$/;

/** Una parte de la orden que es un valor de fuera, no una palabra de `dys`. */
export type Valor = { valor: string };
export const valor = (v: string): Valor => ({ valor: v });

/** El valor listo para ponerlo en una orden, o `undefined` si no se puede escribir sin riesgo. */
export function entrecomillar(v: string): string | undefined {
  if (SIN_COMILLAS.test(v)) return v;
  if (ENTRE_COMILLAS.test(v) && !v.endsWith(" ")) return `"${v}"`;
  return undefined;
}

/**
 * `dys` y las partes: las palabras van tal cual (las pone `dys`, ya comprobadas) y los valores, entrecomillados.
 * `undefined` si algún valor no se puede escribir sin riesgo.
 */
export function unir(partes: readonly (string | Valor)[]): string | undefined {
  const escritas = partes.map((p) => (typeof p === "string" ? p : entrecomillar(p.valor)));
  return escritas.every((p) => p !== undefined) ? ["dys", ...escritas].join(" ") : undefined;
}

/** Los argumentos tal como llegaron, escritos otra vez, para repetir una orden. */
export const repetir = (argv: readonly string[]): string | undefined =>
  unir(
    argv.flatMap((a) => {
      const igual = a.indexOf("=");
      // `--dato=valor` se escribe como `--dato valor`, que es lo mismo.
      if (igual > 0 && OPCION.test(a.slice(0, igual)))
        return [a.slice(0, igual), valor(a.slice(igual + 1))];
      return [OPCION.test(a) ? a : valor(a)];
    }),
  );

/** La misma orden pero con `--json`, si quien la escribió lo usó. */
export const conJson = (orden: string, json: boolean): string =>
  json && !/^dys (entrar|salir)\b| --json\b/.test(orden) ? `${orden} --json` : orden;
