import type { FastifyInstance } from "fastify";
import {
  consultaInformeSchema,
  DIAS_PERIODO_MAXIMO,
  DIAS_PERIODO_POR_DEFECTO,
  type Informe,
} from "../shared/informe.js";
import { diaMadrid } from "./fechas.js";
import { construirInforme, diasEntre, leerTareasInforme, sumarDias } from "./informe.js";
import {
  ABIERTA_A_MAQUINAS,
  actorDe,
  exigirGlobal,
  parsear,
  Rechazo,
  type Tablero,
} from "./tablero.js";

const NO_APLICACION = "La aplicación no existe.";

/**
 * `GET /api/informe`: lo hecho, lo que se está haciendo y lo que falta, con las cifras ya calculadas. Lo ve quien
 * puede ver las tareas de las aplicaciones que pide; el resto, como en el tablero. Solo lee.
 */
export function registrarInforme(t: Tablero, sub: FastifyInstance): void {
  // Declarado aquí, sin depender de lo que el tablero ponga por defecto: admite máquinas, y solo con `leer`.
  sub.get("/api/informe", ABIERTA_A_MAQUINAS, async (request): Promise<Informe> => {
    if (request.maquina && !request.maquina.alcances.includes("leer")) {
      throw new Rechazo(403, "No tienes permiso para hacer esto.");
    }
    const actor = actorDe(request);
    exigirGlobal(actor, "ver");
    const consulta = parsear(consultaInformeSchema, request.query);

    const instante = t.ahora();
    const hoy = diaMadrid(instante);
    const hasta = consulta.hasta ?? hoy;
    const desde = consulta.desde ?? sumarDias(hasta, 1 - DIAS_PERIODO_POR_DEFECTO);
    if (desde > hasta) throw new Rechazo(400, "Petición no válida: desde, hasta.");
    if (diasEntre(desde, hasta) >= DIAS_PERIODO_MAXIMO) {
      throw new Rechazo(400, `Petición no válida: desde (como mucho ${DIAS_PERIODO_MAXIMO} días).`);
    }

    // Las aplicaciones pedidas, o todas las visibles; una que no se ve es como si no existiera.
    const pedidas = consulta.aplicacion ? [...new Set(consulta.aplicacion)] : undefined;
    if (pedidas?.some((clave) => !actor.puede("ver", clave))) {
      throw new Rechazo(404, NO_APLICACION);
    }
    const configuradas = t.aplicaciones
      .filter((a) => (pedidas ? pedidas.includes(a.clave) : actor.puede("ver", a.clave)))
      .map(({ clave, nombre }) => ({ clave, nombre }));
    // Una aplicación retirada de la configuración conserva sus tareas; solo las ve quien puede verlas.
    const retiradas = (pedidas ?? [])
      .filter((clave) => !configuradas.some((a) => a.clave === clave))
      .map((clave) => ({ clave, nombre: clave }));
    const todas = [...configuradas, ...retiradas];
    const tareas = await leerTareasInforme(
      t.db,
      pedidas ?? [...todas.map((a) => a.clave), ...(await clavesRetiradas(t, actor))],
      consulta.trazabilidad === "true",
    );
    const visibles = tareas.filter((x) => actor.puede("ver", x.aplicacion));
    const sinListar = [...new Set(visibles.map((x) => x.aplicacion))]
      .filter((clave) => !todas.some((a) => a.clave === clave))
      .sort()
      .map((clave) => ({ clave, nombre: clave }));

    return construirInforme({
      tareas: visibles,
      aplicaciones: [...todas, ...sinListar],
      desde,
      hasta,
      hoy,
      generadoEn: instante.toISOString(),
      nombres: consulta.nombres === "true",
      trazabilidad: consulta.trazabilidad === "true",
    });
  });
}

/** Las claves de aplicaciones que ya no están en la configuración pero conservan tareas, si el actor las ve. */
async function clavesRetiradas(t: Tablero, actor: ReturnType<typeof actorDe>): Promise<string[]> {
  const filas = await t.db
    .selectFrom("desarrollo.tareas")
    .select("aplicacion")
    .distinct()
    .where(
      "aplicacion",
      "not in",
      t.aplicaciones.map((a) => a.clave),
    )
    .execute();
  return filas.map((f) => f.aplicacion).filter((clave) => actor.puede("ver", clave));
}
