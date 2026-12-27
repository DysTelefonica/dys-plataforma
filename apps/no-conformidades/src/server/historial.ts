import { sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
import { ahoraEnMadrid } from "./fechas.js";
import { dia } from "./nc-proyecto.js";

const SIN_USUARIO_DE_RED =
  "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.";

/** Los campos del histórico de una NC, con el nombre y el orden del Access. La columna es el nombre en minúsculas. */
const CAMPOS = {
  IDNoConformidad: "valor",
  Juridica: "valor",
  CodigoNoConformidad: "valor",
  EsNoConformidad: "siNo",
  EXPEDIENTE: "valor",
  PROYECTO: "valor",
  VEHICULO: "valor",
  DESCRIPCION: "valor",
  CAUSA: "valor",
  CausaYAnalisRaiz: "valor",
  ENTIDADRESPONSABLE: "valor",
  RESPONSABLETELEFONICA: "valor",
  FECHAAPERTURA: "fecha",
  FECHACIERRE: "fecha",
  FPREVCIERRE: "fecha",
  NOTAS: "valor",
  Borrado: "siNo",
  RequiereACR: "siNo",
  ACR: "valor",
  MotivoBorrado: "valor",
  RequiereControlEficacia: "valor",
  ControlEficacia: "valor",
  FechaControlEficacia: "fecha",
  FechaPrevistaControlEficacia: "fecha",
  ResultadoControlEficacia: "valor",
  ConformeControlEficacia: "valor",
  RESPONSABLECALIDAD: "valor",
  IDExpediente: "valor",
  CodExp: "valor",
  Nemotecnico: "valor",
  JuridicaExp: "valor",
  IDTipo: "valor",
  DetectadoPor: "valor",
  ESTADO: "valor",
  Cerrada: "valor",
  IDNCAsociada: "valor",
  CodigoNoConformidadAsociada: "valor",
  CodConcesionAsociada: "valor",
} as const;

type Campo = keyof typeof CAMPOS;
type Columna = Lowercase<Campo>;
const NOMBRES = Object.keys(CAMPOS) as Campo[];
const columnaDe = (campo: Campo) => campo.toLowerCase() as Columna;

/** Una NC de proyecto como la necesita su histórico; las fechas, AAAA-MM-DD. */
export type FilaNc = Record<Columna, string | number | null>;

/**
 * La NC, bloqueada hasta que acabe la transacción; `undefined` si no existe. Se lee antes de cambiarla y, para el
 * histórico, otra vez después.
 */
export async function leerNcBloqueada(
  trx: Transaction<Database>,
  idnoconformidad: number,
): Promise<FilaNc | undefined> {
  const columnas = NOMBRES.map((campo) => {
    const columna = columnaDe(campo);
    const guardada = sql.ref(`n.${columna}`);
    // La columna existe, pero el Access no la escribe: el código sale de la NC a la que está vinculada.
    const valor =
      campo === "CodigoNoConformidadAsociada"
        ? sql`(SELECT o.codigonoconformidad FROM noconformidades_legacy.tbnoconformidades o
            WHERE o.idnoconformidad = n.idncasociada)`
        : CAMPOS[campo] === "fecha"
          ? dia(guardada)
          : guardada;
    return sql`${valor} AS ${sql.ref(columna)}`;
  });
  const { rows } = await sql<FilaNc>`
    SELECT ${sql.join(columnas)} FROM noconformidades_legacy.tbnoconformidades n
    WHERE n.idnoconformidad = ${idnoconformidad} FOR UPDATE OF n`.execute(trx);
  return rows[0];
}

function valorDe(fila: FilaNc, campo: Campo): string {
  const valor = fila[columnaDe(campo)];
  if (valor === null || valor === "") return "NULL";
  if (CAMPOS[campo] === "siNo") return valor === 0 ? "Falso" : "Verdadero";
  if (CAMPOS[campo] === "fecha") return String(valor).split("-").reverse().join("/");
  return String(valor);
}

/** El texto que el Access guarda en el histórico: todos los campos en un alta (`antes` nulo); si no, los que cambian. */
export function textoHistorialNc(antes: FilaNc | null, despues: FilaNc): string {
  const que = despues.esnoconformidad === 0 ? "Observación" : "No Conformidad";
  const lineas = NOMBRES.flatMap((campo) => {
    const nuevo = valorDe(despues, campo);
    if (!antes) return [`${campo}:${nuevo}`];
    const viejo = valorDe(antes, campo);
    return viejo === nuevo ? [] : [`${campo}_Inicial:${viejo}|${campo}_Final:${nuevo}`];
  });
  return ["", `${antes ? "Edición" : "Alta"} de ${que}`, ...lineas].join("\r\n");
}

export type EntradaHistorial = {
  /** El identificador, en la Lanzadera, de quien hace el cambio. */
  persona: number;
  /** De qué es: una NC, una acción correctiva o una tarea. */
  de: "idnc" | "idac" | "idar";
  id: number;
  titulo: string;
  linea: string | null;
};

/** Añade una fila al histórico de proyecto. Quien no tiene usuario de red no puede firmarla: 409. */
export async function anotarHistorial(
  trx: Transaction<Database>,
  { persona, de, id, titulo, linea }: EntradaHistorial,
): Promise<void> {
  const { rows } = await sql<{ usuariored: string | null }>`
    SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${persona}`.execute(
    trx,
  );
  const usuario = rows[0]?.usuariored;
  if (!usuario) throw Object.assign(new Error(SIN_USUARIO_DE_RED), { statusCode: 409 });
  await sql`INSERT INTO noconformidades_legacy.tblog (${sql.ref(de)}, usuario, fecha, titulo, linea)
    VALUES (${id}, ${usuario}, ${ahoraEnMadrid()}, ${titulo}, ${linea || null})`.execute(trx);
}
