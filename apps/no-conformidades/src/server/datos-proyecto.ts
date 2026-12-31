import { type Kysely, sql } from "kysely";
import {
  altaProyectoSchema,
  type CampoAlta,
  type ExpedienteElegible,
  MENSAJES_ALTA,
  type OpcionesAlta,
  type PersonaElegible,
  type RechazoAlta,
} from "../shared/alta-proyecto.js";
import type { Database } from "./db.js";
import { JEFE_DE_PROYECTO, leerExpediente, PERSONA_DE_CALIDAD } from "./expedientes.js";
import { CORREOS_CALIDAD } from "./nc-proyecto.js";

/*
 * Los datos generales de una no conformidad de proyecto: lo que comparten su alta y su edición. Las citas
 * `fichero:línea` son del código del Access.
 */

export const TABLA = "noconformidades_legacy.tbnoconformidades";
export type ColumnasNc = Record<string, string | number | null>;

export const DATOS_NO_VALIDOS = "Faltan datos o hay alguno que no es válido.";
const SIN_CODIGO = "Este expediente no tiene código. Elija otro";

/** constructor.bas:399-403. */
export const leerDeCalidad = (db: Kysely<Database>) =>
  sql<PersonaElegible>`SELECT ${PERSONA_DE_CALIDAD}
    FROM lanzadera_legacy.tbusuariosaplicaciones u
    WHERE u.nombre <> '' AND u.correousuario IN (${CORREOS_CALIDAD})
    ORDER BY u.nombre, u.id`.execute(db);

/** Las listas del formulario (Form_FormNCProyectoGeneral.cls:468-477). */
export async function leerOpciones(db: Kysely<Database>): Promise<OpcionesAlta> {
  const [tipos, calidad, jefes] = await Promise.all([
    // constructor.bas:1439-1441.
    sql<OpcionesAlta["tipos"][number]>`SELECT idtipo AS id, coalesce(tipologia, '') AS nombre
      FROM noconformidades_legacy.tbtiposncproyectos ORDER BY nombre, id`.execute(db),
    leerDeCalidad(db),
    // Los responsables de expedientes, los que ya lo son en alguna NC (constructor.bas:5015-5052) y los de Calidad
    // (Entorno.cls:1501-1512).
    sql<PersonaElegible>`SELECT ${JEFE_DE_PROYECTO}
      FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE u.nombre <> '' AND u.usuariored <> '' AND (
        u.id IN (SELECT r.idusuario FROM expedientes_legacy.tbexpedientesresponsables r)
        OR lower(u.usuariored) IN (SELECT lower(n.responsabletelefonica)
          FROM noconformidades_legacy.tbnoconformidades n)
        OR u.correousuario IN (${CORREOS_CALIDAD}))
      ORDER BY u.nombre, u.id`.execute(db),
  ]);
  return { tipos: tipos.rows, calidad: calidad.rows, jefes: jefes.rows };
}

type Peticion = Record<string, unknown>;

/** Lo que ha llegado en un campo, leído como en el alta; `undefined` si no vale. */
export const elegido = (peticion: Peticion, campo: CampoAlta) =>
  altaProyectoSchema.shape[campo].safeParse(peticion[campo]).data;

export const leerExpedienteElegido = (db: Kysely<Database>, peticion: Peticion) =>
  leerExpediente(db, Number(elegido(peticion, "idExpediente") ?? 0));

/** Todo lo que falta o no vale, y las personas elegidas que se ofrecen. */
export function comprobar(
  peticion: Peticion,
  opciones: OpcionesAlta,
  expediente: ExpedienteElegible | undefined,
) {
  const campos: RechazoAlta["campos"] = {};
  const rechazar = (campo: CampoAlta, mensaje = MENSAJES_ALTA[campo]) => {
    campos[campo] = mensaje;
  };
  const { error } = altaProyectoSchema.safeParse(peticion);
  for (const { path } of error?.issues ?? []) rechazar(path[0] as CampoAlta);

  // Lo que se elige de una lista se comprueba aunque falle otro campo.
  const persona = (personas: PersonaElegible[], campo: CampoAlta) =>
    personas.find(({ valor }) => valor.trim() === elegido(peticion, campo));
  const calidad = persona(opciones.calidad, "responsableCalidad");
  const jefe = persona(opciones.jefes, "jefeProyecto");
  if (!expediente) rechazar("idExpediente");
  // El Access no escribe el código que falta y la base rechaza la fila (NCProyectoOperaciones.cls:369-374): la columna
  // es obligatoria.
  else if (!expediente.codexp) rechazar("idExpediente", SIN_CODIGO);
  if (!opciones.tipos.some(({ id }) => id === elegido(peticion, "idTipo"))) rechazar("idTipo");
  if (!calidad) rechazar("responsableCalidad");
  if (elegido(peticion, "jefeProyecto") && !jefe) rechazar("jefeProyecto");
  return { campos, calidad, jefe };
}

type Valores = { [C in CampoAlta]?: string | number | null | undefined };

/** Las columnas que cada NC guarda siempre, también una vinculada. Lo vacío queda sin valor. */
export const columnasPropias = (v: Valores, expediente: ExpedienteElegible): ColumnasNc => ({
  requiereacr: -1,
  idexpediente: expediente.id,
  juridica: expediente.juridicas || null,
  juridicaexp: expediente.juridicas || null,
  codexp: expediente.codexp,
  expediente: expediente.codexp,
  nemotecnico: expediente.nemotecnico || null,
  responsablecalidad: v.responsableCalidad || null,
  responsabletelefonica: v.jefeProyecto || null,
  descripcion: v.descripcion || null,
  codconcesionasociada: v.concesion || null,
  detectadopor: v.detectadoPor || null,
  fechaapertura: v.fechaApertura || null,
});

type CampoPlan = "fechaPrevistaControlEficacia" | "controlEficacia";
type ValoresPlan = Pick<
  Valores,
  CampoPlan | "requiereControlEficacia" | "motivoNoRequiereControlEficacia"
>;

/** El plan del control de eficacia, que se guarda igual en las NC de auditoría. */
export function columnasDelPlan(v: ValoresPlan): ColumnasNc {
  const conControl = v.requiereControlEficacia === "Sí";
  return {
    requierecontroleficacia: v.requiereControlEficacia || null,
    motivonorequierecontroleficacia: (!conControl && v.motivoNoRequiereControlEficacia) || null,
    fechaprevistacontroleficacia: (conControl && v.fechaPrevistaControlEficacia) || null,
    controleficacia: (conControl && v.controlEficacia) || null,
  };
}

/** Lo mismo al editar: con «No» se quita también el resultado, y el motivo solo se vacía al pasar a «Sí». */
export function columnasDelPlanEditado(v: ValoresPlan, cambiaRequiere: boolean): ColumnasNc {
  const { motivonorequierecontroleficacia: motivo = null, ...plan } = columnasDelPlan(v);
  const sinTocarMotivo = v.requiereControlEficacia === "Sí" && !cambiaRequiere;
  return {
    ...plan,
    ...(!sinTocarMotivo && { motivonorequierecontroleficacia: motivo }),
    ...(v.requiereControlEficacia === "No" && {
      fechacontroleficacia: null,
      resultadocontroleficacia: null,
      conformecontroleficacia: null,
    }),
  };
}

/** Lo que se ha vaciado del plan: con resultado, no se puede. */
export function planVaciado(actuales: ValoresPlan, nuevos: ValoresPlan) {
  const campos: Partial<Record<CampoPlan, string>> = {};
  const vaciado = (campo: CampoPlan) => actuales[campo] && !nuevos[campo];
  if (vaciado("fechaPrevistaControlEficacia")) {
    campos.fechaPrevistaControlEficacia = "Ponga la fecha prevista";
  }
  if (vaciado("controlEficacia")) campos.controlEficacia = "Escriba en qué consiste el control";
  return campos;
}

/** Las que en una vinculada son las de su original y, por eso, no se guardan en ella. */
export const columnasDeLaOriginal = (v: Valores, plan = columnasDelPlan(v)): ColumnasNc => ({
  causayanalisraiz: v.causa || null,
  causa: v.causa || null,
  vehiculo: v.vehiculo || null,
  idtipo: v.idTipo || null,
  entidadresponsable: v.entidadResponsable || null,
  ...plan,
});
