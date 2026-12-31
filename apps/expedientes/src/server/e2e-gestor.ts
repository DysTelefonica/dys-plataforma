import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type SqlBool, sql } from "kysely";
import { z } from "zod";
import { MENSAJES_E2E } from "../shared/e2e.js";
import {
  consultaEnlacesSchema,
  ESTADOS_IMPORTACION_TERMINALES,
  type FamiliaE2e,
  FILAS_COLA_AHORA,
  type FilaColaAhora,
  type FilaColaAyer,
  type FilaEnlace,
  type ListaEnlaces,
  MENSAJES_GESTOR_E2E,
  type MiembroFamilia,
  MOTIVO_BAJA_GESTOR,
  mensajeDesvincularGestor,
  type PanelCola,
  type RespuestaDesvincularGestor,
  type RespuestaExportar,
} from "../shared/e2e-gestor.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import { contiene } from "./busqueda.js";
import type { Database } from "./db.js";
import {
  asignarOrdinalesFaltantes,
  bloquearFamilia,
  CLAVE_BLOQUEO_E2E,
  desvincularMiembros,
  esChoqueUnico,
  familiaDe,
  Rechazo,
} from "./e2e.js";
import { insertarFilaColaE2E } from "./e2e-exportacion/exportar.js";
import { generarJsonE2E } from "./e2e-json/index.js";
import { errorDeConsulta } from "./expedientes.js";
import { hoyEnMadrid, sumarDias } from "./fechas.js";
import type { Identidad } from "./identidad/puerto.js";
import { ahoraEnMadrid } from "./ultimo-cambio.js";

/*
 * Gestor E2E (`Form_FormE2EGestionEnlaces`): la API de la pantalla. Calca
 *  - `FormE2EGestionEnlacesLogic.ConstruirSqlFiltrar` (`.bas:442-493`): lista de raíces enlazadas;
 *  - `EncolarExportacionE2E` / `ManualE2EExport.E2EQueue_EnqueueFamilySnapshot` (`.bas:180-210`,
 *    `ManualE2EExport.bas:71-208`): «Exportar a E2E ahora»;
 *  - `GenerarJSONExpediente` (`.bas:372-399`) y `ComandoGenerarJSON_Click` (`.cls:146-189`): «Generar JSON» (escribe los ordinales que faltan);
 *  - `ComandoDesvincular_Click` (`.cls:76-111`) y `EjecutarDesvincular` (`.bas:603-634`): «Desvincular»;
 *  - `E2EColaHtmlSnapshot` (`.bas:217-477`): el panel de cola.
 * Solo para personas tramitadoras: el legacy abre el formulario con `EsAdministrador` (`.cls:203`), el mismo
 * permiso que en la web da `esTramitador` (como Entidades). Las lecturas valen también en «Ver como»; las
 * escrituras las rechaza el hook de suplantación (403 en «Ver como», 428 sin `X-Confirmar-Actuar` actuando).
 */

const TIPO_CON_LOTE = sql`CASE WHEN lower(e.esam) = 'sí' THEN 'acuerdo_marco'
  WHEN lower(e.eslote) = 'sí' THEN 'lote'
  WHEN lower(e.esbasado) = 'sí' THEN 'basado'
  WHEN lower(e.esexpediente) = 'sí' THEN 'expediente' END`;

const FORMATO_FECHA = "YYYY-MM-DD HH24:MI:SS";
const idParamSchema = z.object({ id: idExpedienteSchema });

/** El sujeto de la petición si es tramitador; si no, responde 403 y devuelve `null`. */
function tramitadorDe(request: FastifyRequest, reply: FastifyReply): Identidad | null {
  const identidad = request.identidad;
  if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  if (!esTramitador(identidad.perfil)) {
    void reply.code(403).send({ error: MENSAJES_GESTOR_E2E.soloPerfil });
    return null;
  }
  return identidad;
}

/** `Environ("USERNAME")` del legacy: el usuario de red del sujeto o, si no consta, su nombre en la web. */
const usuarioDe = (identidad: Identidad): string => identidad.usuarioRed ?? identidad.nombre;

/** El texto de «Palabra de búsqueda» (`ConstruirSqlFiltrar`, `.bas:476-484`). */
function condicionTexto(q: string) {
  const partes = [
    contiene(sql`e.titulo`, q),
    contiene(sql`e.nemotecnico`, q),
    sql<SqlBool>`lower(e.codexp) = lower(${q})`,
  ];
  // `IDExpediente = CLng(Val(texto))`: aquí solo un número entero completo (sin desbordar el integer).
  if (/^\d{1,9}$/.test(q)) partes.push(sql<SqlBool>`e.idexpediente = ${Number(q)}`);
  return sql<SqlBool>`(${sql.join(partes, sql` OR `)})`;
}

export function registrarGestorE2E(app: FastifyInstance, db: Kysely<Database>, ahora: () => Date) {
  app.get("/api/e2e/enlaces", async (request, reply) => {
    if (!tramitadorDe(request, reply)) return reply;
    const parsed = consultaEnlacesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { modo, q } = parsed.data;

    // `FechaBaja IS NOT NULL` / `1=1` / `IS NULL` (`.bas:461-468`) y solo las raíces (`.bas:474`).
    const porModo =
      modo === "historico"
        ? sql<SqlBool>`l.fechabaja IS NOT NULL`
        : modo === "todos"
          ? sql<SqlBool>`true`
          : sql<SqlBool>`l.fechabaja IS NULL`;
    const porTexto = q ? condicionTexto(q) : sql<SqlBool>`true`;

    // `ORDER BY FechaAlta DESC` del legacy (`.bas:487`) sin desempate: la web añade `IDEnlace DESC`
    // para que el orden sea siempre el mismo (defecto anotado).
    const { rows } = await sql<FilaEnlace>`
      SELECT l.idenlace AS "idEnlace", l.idexpediente AS "idExpediente", e.codexp AS "codExp",
             e.nemotecnico, e.titulo, l.ordinale2e AS ordinal,
             to_char(l.fechaalta, ${FORMATO_FECHA}) AS "fechaAlta",
             to_char(l.fechabaja, ${FORMATO_FECHA}) AS "fechaBaja",
             l.motivobaja AS "motivoBaja",
             (SELECT count(*)::int FROM expedientes_legacy.tbexpedientes h
               WHERE h.idexpedientepadre = e.idexpediente) AS hijos
      FROM expedientes_legacy.tbe2eenlaces l
      JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = l.idexpediente
      WHERE ${porModo} AND e.idexpedientepadre IS NULL AND ${porTexto}
      ORDER BY l.fechaalta DESC, l.idenlace DESC`.execute(db);
    return { modo, filas: rows } satisfies ListaEnlaces;
  });

  app.get<{ Params: { id: string } }>("/api/e2e/enlaces/:id/familia", async (request, reply) => {
    if (!tramitadorDe(request, reply)) return reply;
    const parsed = idParamSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
    const id = parsed.data.id;

    const respuesta = await db.transaction().execute(async (trx): Promise<FamiliaE2e | null> => {
      const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ${id}`.execute(trx);
      if (existe.rows.length === 0) return null;
      const familia = await familiaDe(trx, id);
      const { rows } = await sql<Omit<MiembroFamilia, "nivel">>`
        SELECT e.idexpediente AS "idExpediente", e.idexpedientepadre AS "idPadre",
               ${TIPO_CON_LOTE} AS tipo, e.nemotecnico, e.titulo, e.ordinale2e AS ordinal,
               EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
                       WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL) AS enlazado
        FROM expedientes_legacy.tbexpedientes e
        WHERE e.idexpediente = ANY(${familia}::int[])`.execute(trx);
      const porId = new Map(rows.map((r) => [r.idExpediente, r]));
      const niveles = new Map<number, number>();
      const miembros = familia.map((miembro): MiembroFamilia => {
        const fila = porId.get(miembro) as Omit<MiembroFamilia, "nivel">;
        // La familia viene en anchura: el padre ya tiene su nivel (la raíz, 0).
        const nivel = fila.idPadre === null ? 0 : (niveles.get(fila.idPadre) ?? -1) + 1;
        niveles.set(miembro, nivel);
        return { ...fila, nivel };
      });
      return {
        raiz: familia[0] as number,
        miembros,
        enlazados: miembros.filter((m) => m.enlazado).length,
      };
    });
    if (!respuesta) return reply.code(404).send({ error: MENSAJES_E2E.noEncontrado });
    return respuesta;
  });

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/e2e/exportar",
    async (request, reply) => {
      const identidad = tramitadorDe(request, reply);
      if (!identidad) return reply;
      const parsed = idParamSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
      const id = parsed.data.id;
      const usuario = identidad.idLanzadera;
      if (usuario === null) {
        request.log.warn(
          { expediente: id, usuarioId: identidad.usuarioId },
          "Exportar a E2E sin hacer: la persona no tiene idLanzadera",
        );
        return reply.code(409).send({ error: MENSAJES_GESTOR_E2E.sinLanzadera });
      }

      try {
        const respuesta = await db
          .transaction()
          .execute(async (trx): Promise<RespuestaExportar> => {
            const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente = ${id}`.execute(trx);
            if (existe.rows.length === 0) throw new Rechazo(404, MENSAJES_E2E.noEncontrado);

            const familia = await familiaDe(trx, id);
            const vivos = await bloquearFamilia(trx, familia);
            // `EstaVinculado` (`ManualE2EExport.bas:103-106`): solo un expediente con enlace vivo.
            if (!vivos.has(id)) throw new Rechazo(409, MENSAJES_GESTOR_E2E.noVinculado);
            // Como Enlazar y el aviso de cambio: el bloqueo de aviso serializa la asignación de ordinales.
            await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_E2E}))`.execute(trx);
            // El generador del legacy asigna los `OrdinalE2E` que faltan al construir el JSON
            // (`ExpedienteJsonExporter.bas:385`, `E2EFamilyExport_AssignMissingOrdinals`).
            await asignarOrdinalesFaltantes(trx, familia);

            // Un instantánea de la familia entera, asociada a su raíz, sin comparar hashes (`:99-155`): fila
            // «Manual»/«Pendiente» sin tocar los hashes de la raíz.
            const fila = await insertarFilaColaE2E(trx, ahora(), {
              raiz: familia[0] as number,
              ids: familia,
              tipoOrigen: "Manual",
              idUsuario: usuario,
              usuario: usuarioDe(identidad),
              log: request.log,
            });
            return {
              idCola: fila.idCola,
              idExpediente: familia[0] as number,
              ordinal: fila.ordinal,
              miembros: familia.length,
              mensaje: MENSAJES_GESTOR_E2E.exportado,
            };
          });
        app.observability.audit({
          action: "e2e.exportar_ahora",
          outcome: "success",
          resource: { type: "expediente", id: String(id) },
          message: "E2E manual export queued",
          details: {
            id_cola: respuesta.idCola,
            ordinal: respuesta.ordinal,
            members: respuesta.miembros,
          },
        });
        return reply.send(respuesta);
      } catch (error) {
        if (error instanceof Rechazo) {
          app.observability.audit({
            action: "e2e.exportar_ahora",
            outcome: "failure",
            resource: { type: "expediente", id: String(id) },
            message: "E2E manual export rejected",
            details: { status_code: error.estado },
          });
          return reply.code(error.estado).send({ error: error.message });
        }
        if (esChoqueUnico(error))
          return reply.code(409).send({ error: MENSAJES_E2E.choqueOrdinal });
        throw error;
      }
    },
  );

  // «Generar JSON» es una escritura: como el legacy (`ExpedienteJsonExporter.bas:385`,
  // `E2EFamilyExport_AssignMissingOrdinals`), antes de construir el fichero asigna y guarda el
  // `OrdinalE2E` de los miembros que no lo tienen (L8 de `odd/tasks/gestor-e2e.md`). No escribe ningún
  // usuario, así que no exige id de la Lanzadera; tampoco toca `TbUltimoCambio`, la cola ni los hashes.
  app.post<{ Params: { id: string } }>("/api/expedientes/:id/e2e/json", async (request, reply) => {
    const identidad = tramitadorDe(request, reply);
    if (!identidad) return reply;
    const parsed = idParamSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
    const id = parsed.data.id;
    const instante = ahora();

    try {
      // `GenerarJSONExpediente`: ordinal 0 (el «sin batch» del `meta`), desde el expediente elegido y con
      // cualquier estado de enlace.
      const resultado = await db.transaction().execute(async (trx) => {
        const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente = ${id}`.execute(trx);
        if (existe.rows.length === 0) return null;
        const familia = await familiaDe(trx, id);
        // Mismo orden de bloqueos que Enlazar, el aviso y Exportar ahora.
        await bloquearFamilia(trx, familia);
        await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_E2E}))`.execute(trx);
        const asignados = await asignarOrdinalesFaltantes(trx, familia);
        const { json } = await generarJsonE2E(trx, familia, {
          generadoEn: instante,
          usuario: usuarioDe(identidad),
          ordinal: 0,
        });
        return { json, asignados };
      });
      if (resultado === null) return reply.code(404).send({ error: MENSAJES_E2E.noEncontrado });

      app.observability.audit({
        action: "e2e.generar_json",
        outcome: "success",
        resource: { type: "expediente", id: String(id) },
        message: "E2E JSON generated",
        details: { ordinals_assigned: resultado.asignados },
      });
      // `E2E_Expediente_<ID>_<yyyymmddhhnnss>.json` (`.cls:172-173`), en UTF-8 sin BOM.
      const nombre = `E2E_Expediente_${id}_${ahoraEnMadrid(instante).replace(/[- :]/g, "")}.json`;
      return reply
        .header("content-type", "application/json; charset=utf-8")
        .header("content-disposition", `attachment; filename="${nombre}"`)
        .send(Buffer.from(resultado.json, "utf8"));
    } catch (error) {
      if (esChoqueUnico(error)) return reply.code(409).send({ error: MENSAJES_E2E.choqueOrdinal });
      throw error;
    }
  });

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/e2e/desvincular",
    async (request, reply) => {
      const identidad = tramitadorDe(request, reply);
      if (!identidad) return reply;
      const parsed = idParamSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
      const id = parsed.data.id;
      const usuario = identidad.idLanzadera;
      if (usuario === null) {
        request.log.warn(
          { expediente: id, usuarioId: identidad.usuarioId },
          "Desvincular de E2E sin hacer: la persona no tiene idLanzadera",
        );
        return reply.code(409).send({ error: MENSAJES_GESTOR_E2E.sinLanzadera });
      }
      const fecha = ahoraEnMadrid(ahora());

      try {
        const cantidad = await db.transaction().execute(async (trx) => {
          const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
            WHERE idexpediente = ${id}`.execute(trx);
          if (existe.rows.length === 0) throw new Rechazo(404, MENSAJES_E2E.noEncontrado);
          const familia = await familiaDe(trx, id);
          const vivos = await bloquearFamilia(trx, familia);
          // El botón solo se habilita con un enlace vivo (`HabilitarDesvincular`, `.bas:586-591`).
          if (!vivos.has(id)) throw new Rechazo(409, MENSAJES_GESTOR_E2E.noVinculado);
          return desvincularMiembros(trx, familia, vivos, fecha, usuario, MOTIVO_BAJA_GESTOR);
        });
        app.observability.audit({
          action: "e2e.desvincular",
          outcome: "success",
          resource: { type: "expediente", id: String(id) },
          message: "E2E family unlinked from the Gestor",
          details: { unlinked: cantidad },
        });
        return reply.send({
          accion: "desvincular",
          cantidad,
          enlazado: false,
          mensaje: mensajeDesvincularGestor(id),
        } satisfies RespuestaDesvincularGestor);
      } catch (error) {
        if (error instanceof Rechazo) {
          return reply.code(error.estado).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.get("/api/e2e/cola", async (request, reply) => {
    if (!tramitadorDe(request, reply)) return reply;
    const instante = ahora();
    const hoy = hoyEnMadrid(instante);
    const ayer = sumarDias(hoy, -1);
    const desde = `${ayer} 00:00:00`;
    const hasta = `${hoy} 00:00:00`;

    // AYER (`E2EColaHtmlSnapshot_QueryAyer`, `.bas:237-253`): las dos ramas del legacy como un único
    // `OR`, así una fila que cumple ambas sale una vez (el `UNION ALL` del legacy la duplicaba).
    const filasAyer = (
      await sql<FilaColaAyer>`
        SELECT idcola AS "idCola", idexpediente AS "idExpediente", ordinale2e AS ordinal, estado,
               estadoimportacion AS "estadoImportacion",
               to_char(fechaprocesado, ${FORMATO_FECHA}) AS "fechaProcesado",
               to_char(fechaverificacion, ${FORMATO_FECHA}) AS "fechaVerificacion",
               motivofallo AS "motivoFallo"
        FROM expedientes_legacy.tbe2ecola
        WHERE (fechaprocesado >= ${desde}::timestamp AND fechaprocesado < ${hasta}::timestamp)
           OR (estadoimportacion IN (${sql.join(ESTADOS_IMPORTACION_TERMINALES)})
               AND fechaverificacion >= ${desde}::timestamp AND fechaverificacion < ${hasta}::timestamp)
        ORDER BY idcola DESC`.execute(db)
    ).rows;

    // AHORA (`E2EColaHtmlSnapshot_QueryAhora`, `.bas:292-298`): el ordinal es el de la fila de la cola
    // (el legacy mostraba `TbExpedientes.OrdinalE2E`: defecto anotado).
    const filasAhora = (
      await sql<FilaColaAhora>`
        SELECT c.idcola AS "idCola", c.idexpediente AS "idExpediente", c.ordinale2e AS ordinal,
               e.nemotecnico, c.estado, c.tipoorigen AS "tipoOrigen",
               to_char(c.fechadeteccion, ${FORMATO_FECHA}) AS "fechaDeteccion",
               to_char(c.fechaprocesado, ${FORMATO_FECHA}) AS "fechaProcesado"
        FROM expedientes_legacy.tbe2ecola c
        LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = c.idexpediente
        ORDER BY c.fechadeteccion DESC, c.idcola DESC
        LIMIT ${FILAS_COLA_AHORA}`.execute(db)
    ).rows;

    // La más antigua de toda la cola, no solo de las que se listan. `FechaDeteccion` es hora de Madrid sin zona.
    const { minutos } = (
      await sql<{ minutos: number | null }>`
        SELECT floor(extract(epoch FROM
                 ${instante}::timestamptz - (min(fechadeteccion) AT TIME ZONE 'Europe/Madrid')) / 60)::int AS minutos
        FROM expedientes_legacy.tbe2ecola WHERE estado = 'Pendiente'`.execute(db)
    ).rows[0] as { minutos: number | null };

    const cuenta = <T>(filas: T[], vale: (f: T) => boolean) => filas.filter(vale).length;
    return {
      generadoEl: ahoraEnMadrid(instante),
      ayer: {
        dia: ayer,
        totales: {
          total: filasAyer.length,
          pendientes: cuenta(filasAyer, (f) => f.estado === "Pendiente"),
          procesadas: cuenta(filasAyer, (f) => f.estadoImportacion === "Procesado"),
          fallidas: cuenta(filasAyer, (f) => f.estadoImportacion === "Fallido"),
        },
        filas: filasAyer,
      },
      ahora: {
        totales: {
          total: filasAhora.length,
          pendiente: cuenta(filasAhora, (f) => f.estado === "Pendiente"),
          enviado: cuenta(filasAhora, (f) => f.estado === "Enviado"),
          error: cuenta(filasAhora, (f) => f.estado === "Error"),
          auto: cuenta(filasAhora, (f) => f.tipoOrigen === "Auto"),
          manual: cuenta(filasAhora, (f) => f.tipoOrigen === "Manual"),
        },
        esperaMinutos: minutos === null ? null : Math.max(minutos, 0),
        filas: filasAhora,
      },
    } satisfies PanelCola;
  });
}
