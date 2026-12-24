import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * Registro único de las partes certificables de la UAT (`uat/partes.json`; también lo lee
 * `uat/datos/generar.mjs` y `uat/datos/generar-informe.mjs`, que son scripts de Node sin TypeScript).
 * Una parte nueva se da de alta solo ahí. `preparacion.ambito`: `global` la aplica `global-setup.ts`
 * antes de los tests; `suite` la aplican las suites de la parte en su `beforeAll` (`aplicarPreparacion`)
 * porque sus datos cambiarían lo que ven las demás partes.
 */
export type Parte = {
  nombre: string;
  /** Fichero de casos en `uat/datos/`. */
  casos: string;
  /** Expresión regular (como texto) que cumplen los ids de sus casos, p. ej. `^B[UD]\d{2}$`. */
  prefijoId: string;
  funcionalidad: string;
  idFuncionalidad: string;
  enlace: string;
  /** Sufijo de los nombres de fichero de la parte (`""` en la ficha). */
  sufijo: string;
  /** Texto de la primera línea de la evidencia de los casos de desarrollo. */
  registro: string;
  preparacion: { archivo: string; ambito: "global" | "suite" };
};

export const PARTES: Parte[] = JSON.parse(
  readFileSync(join(import.meta.dirname, "partes.json"), "utf8"),
);

/** La parte a la que pertenece el id de un caso (`U05`, `BD02`, `AU01`…), si alguna. */
export const parteDeId = (id: string): Parte | undefined =>
  PARTES.find((p) => new RegExp(p.prefijoId).test(id));
