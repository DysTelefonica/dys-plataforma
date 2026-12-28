import { ahoraEnMadrid } from "@dys/correos";
import { sql, type Transaction } from "kysely";
import type { Database } from "./db.js";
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

/** Los de una NC de auditoría (NCAuditoria.cls:1093-1119). */
const CAMPOS_AUDITORIA = {
  ID: "valor",
  IDAuditoria: "valor",
  FechaApertura: "fecha",
  Numero: "valor",
  DESCRIPCION: "valor",
  CAUSARAIZ: "valor",
  ACCIONCORRECTIVA: "valor",
  CORRECCION: "valor",
  FECHACIERRE: "fecha",
  FPREVCIERRE: "fecha",
  RESPONSABLEIMPLANTACION: "valor",
  RequiereControlEficacia: "valor",
  ControlEficacia: "valor",
  FechaControlEficacia: "fecha",
  FechaPrevistaControlEficacia: "fecha",
  ResultadoControlEficacia: "valor",
  ConformeControlEficacia: "valor",
  RequiereAccionCorrectiva: "valor",
  MotivoNoAccionCorrectiva: "valor",
  Tipo: "valor",
  PuntoNorma: "valor",
  ESTADO: "valor",
  Borrado: "siNo",
  MotivoBorrado: "valor",
  Notas: "valor",
  Cerrada: "valor",
  MotivoNoRequiereControlEficacia: "valor",
} as const;

/** Los de una acción correctiva (ACProyecto.cls:698-720) y los de una tarea (ARProyecto.cls:307-329). */
const CAMPOS_ACCION = {
  IDAccionCorrectiva: "valor",
  IDNoConformidad: "valor",
  NAccion: "valor",
  AccionCorrectiva: "valor",
  FechaAccionCorrectiva: "fecha",
  ESTADO: "valor",
  FechaInicialMinima: "fecha",
  FechaFinalUltima: "fecha",
  FechaFinPrevistaUltima: "fecha",
  Notas: "valor",
  Responsable: "valor",
} as const;
const CAMPOS_TAREA = {
  IDAccionRealizada: "valor",
  IDAccionCorrectiva: "valor",
  NAccion: "valor",
  AccionRealizada: "valor",
  FechaAccionRealizada: "fecha",
  FechaInicio: "fecha",
  FechaFinPrevista: "fecha",
  FechaFinReal: "fecha",
  Estado: "valor",
  Notas: "valor",
  Responsable: "valor",
} as const;
/** Los de una acción (ACAuditoria.cls:667-677) y una tarea (ARAuditoria.cls:322-332) de auditoría. */
const CAMPOS_ACCION_AUDITORIA = {
  IDAccionCorrectiva: "valor",
  ID: "valor",
  NAccion: "valor",
  AccionCorrectiva: "valor",
  FechaAccionCorrectiva: "fecha",
  ESTADO: "valor",
  FechaInicialMinima: "fecha",
  FechaFinalUltima: "fecha",
  Notas: "valor",
  Responsable: "valor",
  FechaFinPrevistaUltima: "fecha",
} as const;
const CAMPOS_TAREA_AUDITORIA = {
  IDAccionRealizada: "valor",
  IDAccionCorrectiva: "valor",
  NAccion: "valor",
  AccionRealizada: "valor",
  FechaAccionRealizada: "fecha",
  FechaInicio: "fecha",
  FechaFinPrevista: "fecha",
  FechaFinReal: "fecha",
  ESTADO: "valor",
  Notas: "valor",
  Responsable: "valor",
} as const;
/** Lo que se cuenta de una replanificación, con los nombres de ReplanificacionesProyecto.cls:122-128. */
const CAMPOS_REPLANIFICACION = {
  FechaPrevistaAlInicio: "fecha",
  FechaPrevistaReplanificada: "fecha",
  Observaciones: "valor",
} as const;

/** Una NC como la necesita su histórico; las fechas, AAAA-MM-DD. */
export type FilaNc = Record<Lowercase<keyof typeof CAMPOS>, string | number | null>;
export type FilaNcAuditoria = Record<
  Lowercase<keyof typeof CAMPOS_AUDITORIA>,
  string | number | null
>;
/**
 * Una acción o una tarea como las da `to_jsonb`: la fecha, AAAA-MM-DD, puede llevar detrás la hora. `idnoconformidad` es el
 * de su NC, también si es de auditoría.
 */
export type FilaAccion = Record<Lowercase<keyof typeof CAMPOS_ACCION>, string | number | null>;
export type FilaTarea = Record<Lowercase<keyof typeof CAMPOS_TAREA>, string | number | null>;
export type FilaReplanificacion = Record<
  Lowercase<keyof typeof CAMPOS_REPLANIFICACION>,
  string | null
>;

async function leerBloqueada<F>(
  trx: Transaction<Database>,
  tabla: string,
  clave: string,
  campos: Record<string, Tipo>,
  id: number,
): Promise<F | undefined> {
  const columnas = Object.entries(campos).map(([campo, tipo]) => {
    const columna = campo.toLowerCase();
    const guardada = sql.ref(`n.${columna}`);
    // La columna existe, pero el Access no la escribe: el código sale de la NC a la que está vinculada.
    const valor =
      campo === "CodigoNoConformidadAsociada"
        ? sql`(SELECT o.codigonoconformidad FROM noconformidades_legacy.tbnoconformidades o
            WHERE o.idnoconformidad = n.idncasociada)`
        : tipo === "fecha"
          ? dia(guardada)
          : guardada;
    return sql`${valor} AS ${sql.ref(columna)}`;
  });
  const { rows } = await sql<F>`
    SELECT ${sql.join(columnas)} FROM ${sql.table(`noconformidades_legacy.${tabla}`)} n
    WHERE ${sql.ref(`n.${clave}`)} = ${id} FOR UPDATE OF n`.execute(trx);
  return rows[0];
}

/**
 * La NC, bloqueada hasta que acabe la transacción; `undefined` si no existe. Se lee antes de cambiarla y, para el
 * histórico, otra vez después.
 */
export const leerNcBloqueada = (trx: Transaction<Database>, id: number) =>
  leerBloqueada<FilaNc>(trx, "tbnoconformidades", "idnoconformidad", CAMPOS, id);
/** Lo mismo, de una NC de auditoría. */
export const leerNcAuditoriaBloqueada = (trx: Transaction<Database>, id: number) =>
  leerBloqueada<FilaNcAuditoria>(trx, "tbnoconformidadesauditoria", "id", CAMPOS_AUDITORIA, id);

type Tipo = "valor" | "siNo" | "fecha";
type Fila = Record<string, string | number | null>;

function valorDe(fila: Fila, campo: string, tipo: Tipo): string {
  const valor = fila[campo.toLowerCase()] ?? "";
  if (valor === "") return "NULL";
  if (tipo === "siNo") return valor === 0 ? "Falso" : "Verdadero";
  if (tipo === "fecha") {
    // Como `CStr` con la configuración de España: sin la hora si es medianoche y sin el cero de delante.
    const [fecha = "", hora = "00:00:00"] = String(valor).split(/[T ]/);
    const diaMesAno = fecha.split("-").reverse().join("/");
    return hora === "00:00:00" ? diaMesAno : `${diaMesAno} ${hora.replace(/^0/, "")}`;
  }
  return String(valor);
}

/**
 * El texto que el Access guarda en el histórico (FuncionesGenerales.bas:895-1000): todos los campos en un alta (`antes`
 * nulo); si no, los que cambian. El Access no anota lo que borra: aquí es como un alta, con `verbo`.
 */
function textoHistorial(
  campos: Record<string, Tipo>,
  que: string,
  antes: Fila | null,
  despues: Fila,
  verbo = antes ? "Edición" : "Alta",
): string {
  const lineas = Object.entries(campos).flatMap(([campo, tipo]) => {
    const nuevo = valorDe(despues, campo, tipo);
    if (!antes) return [`${campo}:${nuevo}`];
    const viejo = valorDe(antes, campo, tipo);
    return viejo === nuevo ? [] : [`${campo}_Inicial:${viejo}|${campo}_Final:${nuevo}`];
  });
  return ["", `${verbo} de ${que}`, ...lineas].join("\r\n");
}

export const textoHistorialNc = (antes: FilaNc | null, despues: FilaNc): string =>
  textoHistorial(
    CAMPOS,
    despues.esnoconformidad === 0 ? "Observación" : "No Conformidad",
    antes,
    despues,
  );
/** Sea del tipo que sea, el Access la llama «No Conformidad» (FuncionesGenerales.bas:1038-1043). */
export const textoHistorialNcAuditoria = (
  antes: FilaNcAuditoria | null,
  despues: FilaNcAuditoria,
): string => textoHistorial(CAMPOS_AUDITORIA, "No Conformidad", antes, despues);
export const textoHistorialAccion = (
  antes: FilaAccion | null,
  despues: FilaAccion,
  verbo?: "Eliminación",
): string => textoHistorial(CAMPOS_ACCION, "Acción Correctiva", antes, despues, verbo);
export const textoHistorialTarea = (
  antes: FilaTarea | null,
  despues: FilaTarea,
  verbo?: "Eliminación",
): string => textoHistorial(CAMPOS_TAREA, "Acción Realizada", antes, despues, verbo);
export const textoHistorialAccionAuditoria = (
  antes: FilaAccion | null,
  despues: FilaAccion,
  verbo?: "Eliminación",
): string => {
  const conId = (fila: FilaAccion) => ({ ...fila, id: fila.idnoconformidad });
  return textoHistorial(
    CAMPOS_ACCION_AUDITORIA,
    "Acción Correctiva",
    antes && conId(antes),
    conId(despues),
    verbo,
  );
};
export const textoHistorialTareaAuditoria = (
  antes: FilaTarea | null,
  despues: FilaTarea,
  verbo?: "Eliminación",
): string => textoHistorial(CAMPOS_TAREA_AUDITORIA, "Acción Realizada", antes, despues, verbo);
/** El Access la anota sin texto y sin decir de qué tarea es (ReplanificacionesProyectoOperaciones.cls:208). */
export const textoHistorialReplanificacion = (
  fila: FilaReplanificacion,
  verbo?: "Eliminación",
): string => textoHistorial(CAMPOS_REPLANIFICACION, "Replanificación", null, fila, verbo);

/** El cambio de título de un documento, que el Access no anota (D-42). */
export const textoHistorialDocumento = (antes: string, despues: string): string =>
  textoHistorial({ Documento: "valor" }, "Documento", { documento: antes }, { documento: despues });

export type EntradaHistorial = {
  /** El identificador, en la Lanzadera, de quien hace el cambio. */
  persona: number;
  /** De qué es: una NC, una acción correctiva o una tarea. */
  de: "idnc" | "idac" | "idar";
  id: number;
  titulo: string;
  linea: string | null;
  /** La tabla del histórico: de serie, la de proyecto. */
  log?: string;
};

/** La de algo que no es de ninguna NC, como un tipo: el Access deja vacíos los tres identificadores. */
type EntradaSuelta = Omit<EntradaHistorial, "de" | "id"> & { de?: never; id?: never };

/** Añade una fila al histórico. Quien no tiene usuario de red no puede firmarla: 409. */
export async function anotarHistorial(
  trx: Transaction<Database>,
  { persona, de = "idnc", id, titulo, linea, log = "tblog" }: EntradaHistorial | EntradaSuelta,
): Promise<void> {
  const { rows } = await sql<{ usuariored: string | null }>`
    SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${persona}`.execute(
    trx,
  );
  const usuario = rows[0]?.usuariored;
  if (!usuario) throw Object.assign(new Error(SIN_USUARIO_DE_RED), { statusCode: 409 });
  await sql`INSERT INTO ${sql.table(`noconformidades_legacy.${log}`)}
      (${sql.ref(de)}, usuario, fecha, titulo, linea)
    VALUES (${id ?? null}, ${usuario}, ${ahoraEnMadrid()}, ${titulo}, ${linea || null})`.execute(
    trx,
  );
}
