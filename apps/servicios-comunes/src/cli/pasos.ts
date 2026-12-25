import { type Columna, ETIQUETA_COLUMNA } from "../shared/tablero.js";

/*
 * Qué se puede hacer con una tarea según su columna, tal como lo ve el CLI. La API es quien decide de verdad
 * (responde 409 a un paso que no toca); esto solo sirve para avisar antes, en `--simular`, y para la guía.
 * Una prueba comprueba que coincide con los pasos del servidor.
 */

export type PasoCli = {
  /** La orden del CLI que lo hace. */
  orden: "planificar" | "descartar" | "vincular" | "mover";
  de: Columna;
  a: Columna;
  /** Lo que hace falta para que salga bien. */
  requisito: string;
};

export const PASOS_CLI: readonly PasoCli[] = [
  { orden: "planificar", de: "backlog", a: "planificada", requisito: "fecha prevista y motivo" },
  { orden: "descartar", de: "backlog", a: "descartada", requisito: "motivo" },
  {
    orden: "vincular",
    de: "planificada",
    a: "desarrollo",
    requisito: "una issue (la primera abre la ronda 1)",
  },
  {
    orden: "vincular",
    de: "rechazada",
    a: "desarrollo",
    requisito: "una issue NUEVA (abre la ronda siguiente)",
  },
  {
    orden: "mover",
    de: "desarrollo",
    a: "prueba",
    requisito: "al menos una PR vinculada y la versión desplegada legible",
  },
];

/** Columnas donde se pueden añadir o quitar issues y PR una vez abierta la ronda. */
export const COLUMNAS_CON_VINCULOS: readonly Columna[] = ["desarrollo", "prueba"];
/** Columnas que ya no admiten pantallazos. */
export const COLUMNAS_SIN_PANTALLAZOS: readonly Columna[] = ["aprobada", "descartada"];

/** Qué hace una persona después, en cada columna (lo que el CLI no hace por ella). */
export const FIN_DE_COLUMNA: Record<Columna, string> = {
  backlog: "Un administrador la planifica o la descarta.",
  planificada: "Al vincular la primera issue pasa a «En desarrollo».",
  desarrollo: "Con una PR vinculada se pasa a «Para prueba».",
  prueba: "Solo una persona la aprueba o la rechaza, enviando la ficha de prueba en la pantalla.",
  rechazada: "Al vincular una issue nueva empieza la ronda siguiente en «En desarrollo».",
  aprobada: "Terminada. No se toca más (solo comentarios).",
  descartada: "Terminada. No se hará.",
};

export const etiqueta = (c: Columna): string => ETIQUETA_COLUMNA[c];

/** El aviso de un paso que no toca, o `undefined` si desde esa columna se puede. */
export function avisoDePaso(orden: PasoCli["orden"], columna: Columna): string | undefined {
  const pasos = PASOS_CLI.filter((p) => p.orden === orden);
  if (orden === "vincular") {
    const abierta = COLUMNAS_CON_VINCULOS.includes(columna);
    if (abierta || pasos.some((p) => p.de === columna)) return undefined;
  } else if (pasos.some((p) => p.de === columna)) return undefined;
  const validas = [
    ...new Set(
      pasos
        .map((p) => etiqueta(p.de))
        .concat(orden === "vincular" ? COLUMNAS_CON_VINCULOS.map(etiqueta) : []),
    ),
  ];
  return `Ahora está en «${etiqueta(columna)}»: «${orden}» solo se puede hacer desde ${validas.map((v) => `«${v}»`).join(", ")}. El servidor lo rechazaría (409).`;
}
