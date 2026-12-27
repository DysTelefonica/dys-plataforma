import { type RawBuilder, sql } from "kysely";
import { type Origen, tabla } from "./ficha-comun.js";

/*
 * La huella de lo que se va a borrar: una acción con sus tareas, o una tarea, con sus documentos y sus replanificaciones.
 * Es `<último idlog>-<SHA-256>`: el resumen dice si algo ha cambiado desde que se leyó, y el número, desde dónde mirar en
 * el histórico quién ha sido. Entran todas las columnas de cada fila menos las que se recalculan solas; en JSON, un nulo no
 * es un texto vacío y las claves van siempre en el mismo orden.
 */

const huella = ({ log }: Origen, contenido: RawBuilder<unknown>) => sql<string>`concat(
  (SELECT coalesce(max(l.idlog), 0) FROM ${tabla(log)} l), '-',
  encode(sha256(convert_to((${contenido})::text, 'UTF8')), 'hex'))`;

/** Lo de la tarea «t». Su estado depende del día. */
const deTarea = ({
  documentos,
  replanificaciones,
}: Origen) => sql`jsonb_build_array(to_jsonb(t) - 'estado'::text,
  (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.iddocumento) FROM ${tabla(documentos)} d
    WHERE d.idaccionrealizada = t.idaccionrealizada),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.idreplanificacion)
    FROM ${tabla(replanificaciones)} r
    WHERE r.idaccionrealizada = t.idaccionrealizada))`;

/** La de la tarea «t». */
export const huellaTarea = (origen: Origen) => huella(origen, deTarea(origen));

/** La de una acción. Su estado y sus tres fechas salen de sus tareas. */
export const huellaAccion = (accion: number, origen: Origen) =>
  huella(
    origen,
    sql`jsonb_build_array(
    (SELECT to_jsonb(a) - ARRAY['estado', 'fechainicialminima', 'fechafinalultima',
        'fechafinprevistaultima']
      FROM ${tabla(origen.acciones)} a WHERE a.idaccioncorrectiva = ${accion}),
    (SELECT jsonb_agg(${deTarea(origen)} ORDER BY t.idaccionrealizada)
      FROM ${tabla(origen.tareas)} t WHERE t.idaccioncorrectiva = ${accion}))`,
  );

/** Las dos son del mismo contenido, aunque entre una y otra se haya anotado algo de otras. */
export const mismaHuella = (una: string, otra: string): boolean =>
  una.split("-")[1] === otra.split("-")[1];

/** Lo que se ha anotado en el histórico «l» después de leerla. */
export const anotadoDespues = (leida: string) => sql`l.idlog > ${leida.split("-")[0]}::bigint`;
