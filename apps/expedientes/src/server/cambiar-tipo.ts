import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import {
  CAMBIOS_POR_ORIGEN,
  cambiarTipoSchema,
  consultaPadresSchema,
  MENSAJES,
  type PadreCandidato,
  type Padres,
  type ResultadoCambioTipo,
  TIPOS_CAMBIO,
  type TipoCambio,
  type TipoOrigen,
} from "../shared/cambiar-tipo.js";
import { tipoInformeCalculado } from "../shared/expediente-dominio.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import { contiene } from "./busqueda.js";
import type { Database } from "./db.js";
import { dia, errorDeConsulta } from "./expedientes.js";
import { avisarPorFamilia, type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { CODIGO } from "./tareas.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Cambiar Tipo: convierte un expediente en otro tipo cambiando solo lo que cambia el Access.
 *  - Form_FormExpedientesGestion.cls:2584-2686 (CambiarTipo): bloquea el AM o el Lote con derivados;
 *    el permiso (EsAdministrador y modo edición, :1993-2007) es esTramitador aquí.
 *  - Form_FormExpedienteCambioTipo.cls:84-155 (ComandoRegistrar_Click): las banderas y el padre de
 *    cada conversión, con sus mensajes; :222-251 (EstablecerDatos): las conversiones de cada tipo.
 *  - ExpedienteOperaciones.cls:1994-2083 (RegistrarCambioTipo): UPDATE de IDExpedientePadre, EsAM,
 *    EsLote, EsBasado, EsExpediente y TIpo (= TipoCalculadoTexto, FUNCIONES UTILES.bas:4836 y
 *    Entorno.cls:367-377) y RegistrarUltimoCambio, que corre tras confirmar. Ordinal, Nemotécnico
 *    y Título no se tocan. El legacy tampoco actualiza TipoInforme, que queda con el del tipo anterior hasta
 *    que se registra la ficha: defecto; aquí se escribe el que corresponde.
 *
 * Tras confirmar avisa a E2E como el legacy (ExpedienteOperaciones.cls:2065-2074): NotificarCambioE2EPorFamilia
 * con el expediente (su familia nueva) y su padre anterior si cambió (la familia que deja), una vez por
 * familia (`avisarPorFamilia`). El aviso no es fatal.
 */

const SOLO_PERFIL = "Solo las personas tramitadoras pueden cambiar el tipo de un expediente.";
const ID_NO_VALIDO = "El identificador del expediente no es válido.";

/** Una conversión rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Trx = Transaction<Database>;
type Fila = {
  id: number;
  padre: number | null;
  esam: string | null;
  eslote: string | null;
  esbasado: string | null;
  esexpediente: string | null;
};

/** Access compara sin distinguir mayúsculas. */
const si = (valor: string | null | undefined) => valor?.toLowerCase() === "sí";

/** `TipoCalculado` (FUNCIONES UTILES.bas:4836-4864): el orden de las banderas es el del legacy. */
function origenDe(f: Fila, padre: Fila | undefined): TipoOrigen | null {
  if (si(f.esam)) return "AM";
  if (si(f.eslote)) return "Lote";
  if (si(f.esexpediente)) return "Individual";
  if (si(f.esbasado)) {
    if (padre && si(padre.esam)) return "BasadoDeAM";
    // También si su padre no es un AM ni un Lote (el Access deja que sea él mismo): si no, no se podría corregir.
    return "BasadoDeLote";
  }
  return null;
}

type Resultado = {
  banderas: { esam: string; eslote: string; esbasado: string; esexpediente: string };
  tipo: string;
  nodo: ResultadoCambioTipo["tipo"];
  idpadre: number | null;
};
const SI = "Sí";
const NO = "No";
const textoAM = "Acuerdo Marco";

/**
 * Las banderas, el padre y el texto de TIpo de cada conversión, con las validaciones y mensajes de
 * `ComandoRegistrar_Click` en su orden. `padre` es la fila del IDExpedientePadre indicado, si existe.
 */
function convertir(
  id: number,
  tipo: TipoCambio,
  idpadre: number | null,
  padre: Fila | undefined,
): Resultado {
  const exigirPadre = (): Fila => {
    if (!padre) throw new Rechazo(404, MENSAJES.padreNoRegistrado);
    if (padre.id === id) throw new Rechazo(409, MENSAJES.propioPadre);
    return padre;
  };
  const sinPadre = (nombre: string) => {
    throw new Rechazo(400, nombre);
  };
  switch (tipo) {
    case "acuerdo-marco":
      // El campo «ID padre» está bloqueado en el legacy: lo que traiga se ignora.
      return {
        banderas: { esam: SI, eslote: NO, esbasado: NO, esexpediente: NO },
        tipo: textoAM,
        nodo: "AM",
        idpadre: null,
      };
    case "lote":
    case "lote-de-acuerdo-marco": {
      if (idpadre === null) {
        // «Lote de AM» lo pide el legacy (:145-148). «Lote» sin padre no cambia nada en el legacy
        // (:93-111): defecto; por decisión del responsable de producto (como el Alta, que crea
        // lotes sin padre) se convierte en un lote sin padre.
        if (tipo === "lote-de-acuerdo-marco") return sinPadre(MENSAJES.loteDeAMSinPadre);
        return {
          banderas: { esam: NO, eslote: SI, esbasado: NO, esexpediente: NO },
          tipo: "Lote",
          nodo: "L",
          idpadre: null,
        };
      }
      const p = exigirPadre();
      if (!si(p.esam)) throw new Rechazo(409, MENSAJES.loteSoloDeAM);
      return {
        banderas: { esam: NO, eslote: SI, esbasado: NO, esexpediente: NO },
        tipo: "Lote",
        nodo: "L",
        idpadre: p.id,
      };
    }
    case "basado": {
      if (idpadre === null) return sinPadre(MENSAJES.basadoSinPadre);
      const p = exigirPadre();
      if (!si(p.esam) && !si(p.eslote)) throw new Rechazo(409, MENSAJES.basadoSinPadre);
      return {
        banderas: { esam: NO, eslote: NO, esbasado: SI, esexpediente: NO },
        // El legacy escribe el texto con el padre anterior si ya lo había cargado: defecto.
        tipo: si(p.esam) ? "Contrato Basado de AM" : "Contrato Basado de Lote",
        nodo: "B",
        idpadre: p.id,
      };
    }
    case "independiente":
      if (idpadre !== null) return sinPadre(MENSAJES.independienteConPadre);
      return {
        banderas: { esam: NO, eslote: NO, esbasado: NO, esexpediente: SI },
        tipo: "Expediente individual",
        nodo: "C",
        idpadre: null,
      };
  }
}

const identidadDe = (request: FastifyRequest) => {
  const identidad = request.identidad;
  if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return identidad;
};

/** Con una suplantación `identidad` es el sujeto: manda su perfil. `false` ya ha respondido 403. */
function exigirTramitacion(request: FastifyRequest, reply: FastifyReply): boolean {
  if (esTramitador(identidadDe(request).perfil)) return true;
  reply.code(403).send({ error: SOLO_PERFIL });
  return false;
}

export function registrarCambiarTipo(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date = () => new Date(),
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  /** Todo en una transacción que bloquea el expediente y el padre indicado (siempre por id: sin interbloqueos). */
  async function aplicar(
    trx: Trx,
    id: number,
    tipoElegido: string | undefined,
    idpadre: number | null,
  ): Promise<{ resultado: ResultadoCambioTipo; padreAnterior: number | null }> {
    const ids = idpadre === null || idpadre === id ? [id] : [id, idpadre];
    const { rows } = await sql<Fila>`
      SELECT idexpediente AS id, idexpedientepadre AS padre, esam, eslote, esbasado, esexpediente
      FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${ids}::int[])
      ORDER BY idexpediente FOR UPDATE`.execute(trx);
    const actual = rows.find((f) => f.id === id);
    if (!actual) throw new Rechazo(404, MENSAJES.seleccion);

    const padreActual =
      actual.padre === null
        ? undefined
        : (
            await sql<Fila>`SELECT idexpediente AS id, idexpedientepadre AS padre, esam, eslote,
              esbasado, esexpediente FROM expedientes_legacy.tbexpedientes
              WHERE idexpediente = ${actual.padre}`.execute(trx)
          ).rows[0];
    const origen = origenDe(actual, padreActual);
    if (origen === null) throw new Rechazo(409, MENSAJES.sinTipoActual);

    // CambiarTipo (:2623-2635): la lista de AM e individuales y la de Lotes miran los derivados; la de Basados, no.
    // La web también los mira en un basado sin padre, o cuyo padre no es un AM ni un Lote, para no dejarlos colgando.
    // Uno que es su propio padre no deriva de sí mismo: si contara, no se podría corregir.
    const esBasado = origen === "BasadoDeAM" || origen === "BasadoDeLote";
    if (!esBasado || !(si(padreActual?.esam) || si(padreActual?.eslote))) {
      const derivados = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
        WHERE idexpedientepadre = ${id} AND idexpediente <> ${id} LIMIT 1`.execute(trx);
      if (derivados.rows.length) {
        if (esBasado) throw new Rechazo(409, MENSAJES.derivadosBasado);
        throw new Rechazo(409, origen === "Lote" ? MENSAJES.derivadosLote : MENSAJES.derivadosAM);
      }
    }

    if (!tipoElegido) throw new Rechazo(400, MENSAJES.sinTipo);
    const tipo = TIPOS_CAMBIO.find((t) => t === tipoElegido);
    if (!tipo) throw new Rechazo(400, "Parámetros no válidos: tipo.");
    if (!CAMBIOS_POR_ORIGEN[origen].includes(tipo)) {
      throw new Rechazo(409, MENSAJES.noDisponible);
    }

    const nuevo = convertir(
      id,
      tipo,
      idpadre,
      rows.find((f) => f.id === idpadre),
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET idexpedientepadre = ${nuevo.idpadre}, esam = ${nuevo.banderas.esam},
          eslote = ${nuevo.banderas.eslote}, esbasado = ${nuevo.banderas.esbasado},
          esexpediente = ${nuevo.banderas.esexpediente}, tipo = ${nuevo.tipo},
          tipoinforme = ${tipoInformeCalculado(nuevo.banderas)}
      WHERE idexpediente = ${id}`.execute(trx);
    return {
      resultado: { id, tipo: nuevo.nodo, idpadre: nuevo.idpadre },
      padreAnterior: actual.padre,
    };
  }

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/cambiar-tipo",
    async (request, reply) => {
      if (!exigirTramitacion(request, reply)) return reply;
      const idParam = idExpedienteSchema.safeParse(request.params.id);
      if (!idParam.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      const cuerpo = cambiarTipoSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const id = idParam.data;
      try {
        const { resultado, padreAnterior } = await db
          .transaction()
          .execute((trx) => aplicar(trx, id, cuerpo.data.tipo, cuerpo.data.idpadre ?? null));
        // Como el legacy, tras confirmar: un fallo aquí se registra y no deshace el cambio.
        try {
          await registrarUltimoCambio(db, id, identidadDe(request), ahora(), request.log);
        } catch (error) {
          request.log.error(
            { err: error, expediente: id },
            "No se pudo registrar el último cambio",
          );
        }
        // El expediente (familia nueva) y, si cambió, su padre anterior (familia que deja).
        const expedientes = [id];
        if (padreAnterior !== null && padreAnterior !== resultado.idpadre) {
          expedientes.push(padreAnterior);
        }
        await avisarPorFamilia(db, avisoE2E, {
          expedientes,
          usuario: usuarioDeAviso(identidadDe(request)),
          log: request.log,
        });
        return reply.send(resultado);
      } catch (error) {
        if (error instanceof Rechazo)
          return reply.code(error.estado).send({ error: error.message });
        throw error;
      }
    },
  );

  // El selector de padre (FormExpedientesParaCambioTipo.Filtrar y getColBusquedaParaCambio,
  // FUNCIONES UTILES.bas:1103-1157): todos los expedientes cuyo Nº Exp., título o nemotécnico
  // contienen la palabra clave, sin tope y con sus fechas (:64-65); el legacy solo deja elegir un AM o un
  // Lote (:177-180).
  app.get("/api/cambiar-tipo/padres", async (request, reply): Promise<Padres | undefined> => {
    if (!exigirTramitacion(request, reply)) return;
    const consulta = consultaPadresSchema.safeParse(request.query);
    if (!consulta.success) return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    const { q } = consulta.data;
    const { rows } = await sql<PadreCandidato>`
      SELECT e.idexpediente AS id,
             CASE WHEN lower(e.esam) = 'sí' THEN 'AM' WHEN lower(e.eslote) = 'sí' THEN 'L'
                  WHEN lower(e.esbasado) = 'sí' THEN 'B' ELSE 'C' END AS tipo,
             ${CODIGO} AS codigo, coalesce(e.codexp, '') AS codexp, coalesce(e.titulo, '') AS titulo,
             e.nemotecnico, ${dia(sql`e.fechainiciocontrato`)} AS inicio,
             ${dia(sql`e.fechafincontrato`)} AS fin, ${dia(sql`e.fechafingarantia`)} AS "finGarantia"
      FROM expedientes_legacy.tbexpedientes e
      WHERE ${contiene(sql`e.codexp`, q)} OR ${contiene(CODIGO, q)}
         OR ${contiene(sql`e.titulo`, q)} OR ${contiene(sql`e.nemotecnico`, q)}
      ORDER BY ${CODIGO}, e.idexpediente`.execute(db);
    return { padres: rows };
  });
}
