import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { type CorreoLanzadera, enMadrid } from "./aviso-bloqueo.js";
import { codigoPostgres, soloElCodigo } from "./codigo-postgres.js";
import { encolarCorreo } from "./correos.js";
import type { Database } from "./db.js";
import { acotarEsperaDeBloqueos } from "./enlace-correo.js";
import { fichaLegacyDe } from "./permisos-legacy.js";

/*
 * El aviso a quien administra de que la Lanzadera ha respondido con un error inesperado. Un correo por la cola común, como
 * mucho uno por hora en todo el proceso. El mensaje no lleva el error ni nada de lo que la petición trajo: solo qué ruta
 * fue, cuándo y con qué identificador buscarla en el registro.
 */

export const ASUNTO_ERROR = "Error inesperado en la Lanzadera";
const HORA_MS = 60 * 60 * 1000;

/** Lo único que se sabe del error al avisar: nunca su mensaje, su traza, la dirección recibida ni el cuerpo. */
export type ErrorInesperado = {
  momento: Date;
  metodo: string;
  /** La plantilla de la ruta (`/api/personas/:id`), no la dirección real. */
  ruta: string;
  correlacion: string;
  /** Solo si el error es de la base de datos. */
  codigoBd: string | undefined;
};

function cuerpoDelAviso(suceso: ErrorInesperado, silenciados: number): string {
  return [
    "Estimado equipo de administración:",
    "",
    "La Lanzadera ha respondido con un error inesperado.",
    "",
    `Ocurrió el ${enMadrid(suceso.momento)}.`,
    `Petición: ${suceso.metodo} ${suceso.ruta}`,
    `Identificador de correlación: ${suceso.correlacion}`,
    ...(suceso.codigoBd ? [`Código de error de PostgreSQL: ${suceso.codigoBd}`] : []),
    "",
    ...(silenciados === 1
      ? [
          "Desde el aviso anterior se ha producido 1 error inesperado más, del que no se ha avisado.",
          "",
        ]
      : silenciados > 1
        ? [
            `Desde el aviso anterior se han producido ${silenciados} errores inesperados más, de los que no se ha avisado.`,
            "",
          ]
        : []),
    "Con el identificador de correlación puede localizarse el error en el registro de la aplicación.",
    "",
    "Un cordial saludo.",
  ].join("\r\n");
}

/**
 * Registra el aviso en la aplicación: un solo hook para todas las rutas. Avisa de lo que acaba en un 500 por el
 * manejador general de errores (no de un 4xx ni de una respuesta que una ruta da por sí misma, como el 503 de una
 * espera de bloqueo agotada). La respuesta no espera: el trabajo va en `trabajos`, que el cierre de la aplicación espera,
 * y fuera de cualquier transacción de la petición. El límite es de uno por hora y va en memoria: un reinicio lo borra.
 */
export function registrarAvisoDeErrores(
  app: FastifyInstance,
  {
    db,
    ahora,
    correo: { ajustes, log },
  }: { db: Kysely<Database>; ahora: () => Date; correo: CorreoLanzadera },
  destino: string,
  trabajos: Set<Promise<void>>,
): void {
  const errores = new WeakMap<object, unknown>();
  // Cuándo se abrió la hora: solo un correo puesto (o, en pruebas, dicho en el registro) la abre.
  let abiertaEn: number | undefined;
  let silenciados = 0;
  let enCurso = false;

  /** El usuario de red de quien tenía la sesión. En su propia transacción: si no se puede saber, el aviso sale sin él. */
  async function originadorDe(correoSesion: string | undefined): Promise<string | null> {
    if (correoSesion === undefined) return null;
    try {
      return await db.transaction().execute(async (trx) => {
        await acotarEsperaDeBloqueos(trx);
        return (await fichaLegacyDe(trx, correoSesion))?.usuarioRed ?? null;
      });
    } catch {
      return null;
    }
  }

  async function avisar(
    suceso: ErrorInesperado,
    avisados: number,
    correoSesion: string | undefined,
  ): Promise<boolean> {
    try {
      const originador = await originadorDe(correoSesion);
      const resultado = await db.transaction().execute(async (trx) => {
        await acotarEsperaDeBloqueos(trx);
        return encolarCorreo(trx, ajustes, log, {
          para: destino,
          originador,
          asunto: ASUNTO_ERROR,
          cuerpo: cuerpoDelAviso(suceso, avisados),
        });
      });
      return resultado === "encolado" || resultado === "pruebas";
    } catch (error) {
      // Sin reintento y sin datos: la base caída puede ser la causa del propio error.
      log.error(
        "correo.error_no_encolado",
        "Unexpected error notice could not be queued",
        undefined,
        soloElCodigo(error),
      );
      return false;
    }
  }

  function notificar(suceso: ErrorInesperado, correoSesion: string | undefined): void {
    const ahoraMs = ahora().getTime();
    if (enCurso || (abiertaEn !== undefined && ahoraMs - abiertaEn < HORA_MS)) {
      silenciados++;
      return;
    }
    enCurso = true;
    const avisados = silenciados;
    const trabajo = avisar(suceso, avisados, correoSesion)
      .then((hecho) => {
        if (!hecho) return;
        abiertaEn = ahoraMs;
        // Los que llegaron mientras se encolaba cuentan para el aviso siguiente.
        silenciados -= avisados;
      })
      .finally(() => {
        enCurso = false;
        trabajos.delete(trabajo);
      });
    trabajos.add(trabajo);
  }

  // El mismo criterio que el registro del error («Unhandled error»): lo que Fastify contesta con un 5xx tras lanzar la ruta.
  app.addHook("onError", async (request, _reply, error) => {
    errores.set(request, error);
  });
  app.addHook("onSend", async (request, reply) => {
    const error = errores.get(request);
    if (error === undefined || reply.statusCode < 500) return;
    if (error === request.responseStreamError) return;
    notificar(
      {
        momento: ahora(),
        metodo: request.method,
        ruta: request.routeOptions.url ?? "(sin ruta)",
        correlacion: request.traceContext.correlation_id,
        codigoBd: codigoPostgres(error),
      },
      // Como el resto de lo que se guarda: al actuar por otra persona, consta ella; la auditoría guarda a las dos.
      request.identidad?.suplantacion?.modo === "actuar"
        ? request.identidad.efectivoCorreo
        : request.identidad?.actorCorreo,
    );
  });
}
