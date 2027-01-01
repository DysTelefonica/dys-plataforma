import { type Kysely, sql } from "kysely";
import {
  CAMPOS_APLICACION,
  type CampoAplicacion,
  type DatosAplicacion,
  mensajeNombreProtegido,
  mensajeNombreReservado,
  nombreProtegido,
  nombreReservado,
  normalizarAplicacion,
  validarAplicacion,
} from "../shared/aplicaciones.js";
import { fichaAplicacion } from "./aplicaciones-admin.js";
import { codigoPostgres } from "./codigo-postgres.js";
import type { Database } from "./db.js";
import { rechazoDeCampos } from "./edicion-personas.js";
import { Rechazo } from "./permisos-personas.js";

const CAMBIADOS =
  "Los datos de esta aplicación han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";
const REPETIDOS = {
  nombre: "Ya hay otra aplicación con ese nombre.",
  nombreCorto: "Ya hay otra aplicación con ese nombre corto.",
} as const;
const REPETIDO_A_LA_VEZ = "Ya hay otra aplicación con ese nombre o ese nombre corto.";

/** Las únicas columnas de `tbaplicaciones` que la web escribe: las mismas de `config/permisos-rol.sql`. */
const COLUMNA: Record<CampoAplicacion, string> = {
  nombre: "nombreaplicacion",
  nombreCorto: "nombrecorto",
  ejecutable: "nombreejecutable",
  archivoDatos: "nombrearchivodatos",
  carpeta: "nombrecarpeta",
  carpetaTemporal: "nombrecarpetatemporal",
  icono: "nombreicono",
  iconoLanzadera: "nombreiconolanzadera",
  iconoArbol: "nombreiconoparaarbol",
  enOficina: "ejecucionenoficina",
  carpetaDocumentacion: "nombrecarpetadocumentacion",
  directorioIconos: "nombredirectorioiconos",
  directorioRecursos: "nombredirectoriorecursos",
  enPruebas: "enpruebas",
  conIconoEnLanzadera: "coniconoenlanzadera",
};

/** Como lo guarda el Access: los indicadores, «Sí» o «No». */
const guardado = (valor: string | boolean | null): string | null =>
  typeof valor === "boolean" ? (valor ? "Sí" : "No") : valor;

/**
 * Guarda la ficha de una aplicación: `nuevo` sustituye a lo guardado siempre que `anterior` (lo que vio quien
 * administra) coincida con ello; si no, lanza un 409 con los datos actuales. Va dentro de la transacción de quien
 * llama, con la fila bloqueada, y anota en ella los valores anteriores y nuevos de lo que cambia.
 */
export async function editarAplicacion(
  trx: Kysely<Database>,
  p: {
    momento: Date;
    actorId: number;
    id: number;
    anterior: DatosAplicacion;
    nuevo: DatosAplicacion;
  },
): Promise<DatosAplicacion> {
  // El Access también escribe esta tabla: si retiene la fila, la ruta contesta 503 en lugar de esperar sin límite.
  await sql`SET LOCAL lock_timeout = '5s'`.execute(trx);
  const ficha = await fichaAplicacion(trx, p.id, true);
  if (!ficha) throw new Rechazo(404, "La aplicación no existe.");
  const antes = normalizarAplicacion(ficha);
  const anterior = normalizarAplicacion(p.anterior);
  if (CAMPOS_APLICACION.some((c) => anterior[c] !== antes[c])) {
    throw new Rechazo(409, CAMBIADOS, { actual: antes });
  }

  const nuevo = normalizarAplicacion(p.nuevo);
  const cambiados = CAMPOS_APLICACION.filter((c) => nuevo[c] !== antes[c]);
  // Guardar lo que ya había no es un cambio: ni se escribe ni se anota.
  if (cambiados.length === 0) return antes;

  const errores = validarAplicacion(nuevo, antes);
  if (Object.keys(errores).length > 0) throw rechazoDeCampos(400, errores);
  if (cambiados.includes("nombre")) {
    const protegido = nombreProtegido(p.id, antes.nombre);
    if (protegido) throw rechazoDeCampos(409, { nombre: mensajeNombreProtegido(protegido) });
    // Aunque falte la fila de esa aplicación, y entonces la unicidad no lo impide.
    const reservado = nombreReservado(nuevo.nombre);
    if (reservado) throw rechazoDeCampos(409, { nombre: mensajeNombreReservado(reservado) });
  }
  const repetidos: Partial<Record<CampoAplicacion, string>> = {};
  for (const campo of ["nombre", "nombreCorto"] as const) {
    if (!cambiados.includes(campo)) continue;
    const { rows } = await sql`SELECT 1 FROM lanzadera_legacy.tbaplicaciones
      WHERE lower(btrim(${sql.ref(COLUMNA[campo])})) = lower(${nuevo[campo]})
        AND idaplicacion <> ${p.id}`.execute(trx);
    if (rows.length > 0) repetidos[campo] = REPETIDOS[campo];
  }
  if (Object.keys(repetidos).length > 0) throw rechazoDeCampos(409, repetidos);

  const cambios = cambiados.map((c) => sql`${sql.ref(COLUMNA[c])} = ${guardado(nuevo[c])}`);
  await sql`UPDATE lanzadera_legacy.tbaplicaciones SET ${sql.join(cambios)}
    WHERE idaplicacion = ${p.id}`
    .execute(trx)
    .catch((error: unknown) => {
      // 23505: otra conexión ha guardado ese nombre después de comprobarlo.
      if (codigoPostgres(error) === "23505") throw new Rechazo(409, REPETIDO_A_LA_VEZ);
      throw error;
    });
  await trx
    .insertInto("auditoria_aplicaciones")
    .values({
      momento: p.momento,
      actor_id: p.actorId,
      accion: "aplicacion_datos_cambiados",
      idaplicacion: p.id,
      detalle: Object.fromEntries(
        cambiados.map((c) => [
          COLUMNA[c],
          { anterior: guardado(antes[c]), nuevo: guardado(nuevo[c]) },
        ]),
      ),
    })
    .execute();
  return nuevo;
}
