import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, type SqlBool, sql, type Transaction } from "kysely";
import type { ActualizarInforme } from "../shared/actualizar-informe.js";
import type { RespuestaEmpresa } from "../shared/entidades.js";
import { idExpedienteSchema, type Suministradores } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import {
  type CatalogoEmpresas,
  colocarEmpresaSchema,
  consultaEmpresasSchema,
  MAX_EMPRESAS_CATALOGO,
  moverEmpresaSchema,
} from "../shared/suministradores.js";
import { contiene } from "./busqueda.js";
import type { Database } from "./db.js";
import {
  ID_NO_VALIDO as ID_EMPRESA_NO_VALIDO,
  idSchema,
  NO_ENCONTRADO,
} from "./entidades-escritura.js";
import { errorDeConsulta, plegar } from "./expedientes.js";
import { arbol, filasSuministradores } from "./ficha.js";
import { actualizarJuridicaExp } from "./juridica-nc.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Escritura de las empresas de un expediente (pestaña Suministradores). Escribe en tablas legacy
 * EXACTAMENTE lo que escribe el Access, para que los datos sigan siendo válidos para él:
 *  - ExpedienteSuministradorServicio.cls: AgregarSuministrador (:18-85), MoverRelacion (:87-150),
 *    EliminarRelacion (:239-281), AsignarRolPorTipo (:421-429) y RecalcularFlagContratistaPrincipal
 *    (:284-311); ExpedienteSuministradorRepositorio.bas: InsertarRelacion (:37-83),
 *    ActualizarPadreRelacion (:222-254), ExisteSuministradorBajoPadre (:361-408).
 *  - La web no mantiene la caché desnormalizada `tbexpedientesconentidades` (Opción B, SANEAMIENTO).
 *
 * NC-1 (juridica-nc.ts): en la misma transacción se recalcula CadenaContratistas y se reescribe
 * TbNoConformidades.JuridicaExp del expediente (ActualizarNCsContratistas, que el legacy ejecuta en
 * ExpedienteEntidadOperaciones.Registrar cuando cambia la cadena, ExpedienteSuministradorServicio.cls:70, :130, :213 y :265).
 * «Actualizar para informe» (EXP-074, Form_FormExpediente.cls:10-31) lo hace a demanda. Tras confirmar cada
 * escritura se registra el último cambio
 * (RegistrarUltimoCambio, ultimo-cambio.ts) y se avisa a E2E con el expediente
 * (modNotifyChangeE2E.NotificarCambioE2E, ExpedienteSuministradorServicio.cls:77, :136 y :270): el aviso
 * no es fatal.
 */

const SOLO_PERFIL = "Solo las personas tramitadoras pueden modificar las empresas del expediente.";
const DUPLICADA = "La empresa ya está vinculada directamente a este nivel.";
const CICLO = "No se puede mover una empresa dentro de sí misma ni de sus dependientes.";
const DEPENDENCIAS = "Tiene dependencias.";

/** Una escritura rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Relacion = { id: number; idsuministrador: number; idpadre: number | null };
type Trx = Transaction<Database>;

/** Sin distinguir mayúsculas, como Jet; lo que se escribe es siempre 'Sí' / 'No'. */
const SI = sql`'sí'`;

/** AsignarRolPorTipo: raíz = contratista principal («Adjudicatario»); bajo un nodo = subcontratista. */
const rolDe = (idpadre: number | null) =>
  idpadre === null
    ? { contratistaprincipal: "Sí", subcontratista: "No", descripcon: "Adjudicatario" }
    : { contratistaprincipal: "No", subcontratista: "Sí", descripcon: "Subcontratista" };

/** El eslabón `rel` está en el camino de `desde` hacia la raíz (o es él): mover bajo `desde` haría un ciclo. */
function cuelgaDe(relaciones: Relacion[], desde: number, rel: number): boolean {
  const padres = new Map(relaciones.map((r) => [r.id, r.idpadre]));
  const vistos = new Set<number>();
  for (let n: number | null | undefined = desde; n != null && !vistos.has(n); n = padres.get(n)) {
    if (n === rel) return true;
    vistos.add(n);
  }
  return false;
}

/**
 * Lo que el legacy hace tras cada alta, movimiento o borrado, en la misma transacción:
 * recalcular `TbExpedientes.ContratistaPrincipal` (`RecalcularFlagContratistaPrincipal`).
 */
export async function sincronizar(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql<{ n: string }>`
    SELECT count(*) AS n
    FROM expedientes_legacy.tbexpedientessuministradores x
    JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
    WHERE x.idexpediente = ${id} AND x.idpadre IS NULL
      AND lower(x.contratistaprincipal) = ${SI} AND lower(s.consorciopropio) = ${SI}`.execute(trx);
  await sql`UPDATE expedientes_legacy.tbexpedientes
    SET contratistaprincipal = ${Number(rows[0]?.n) > 0 ? "Sí" : "No"}
    WHERE idexpediente = ${id}`.execute(trx);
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

export function registrarSuministradores(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date = () => new Date(),
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  app.get("/api/suministradores", async (request, reply): Promise<CatalogoEmpresas | undefined> => {
    const parsed = consultaEmpresasSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { q, propias } = parsed.data;
    const donde: ReturnType<typeof sql<SqlBool>>[] = [];
    if (q) {
      donde.push(sql<SqlBool>`(${contiene(sql`s.nombre`, q)} OR ${contiene(sql`s.cif`, q)}
        OR ${contiene(sql`s.nemotecnico`, q)})`);
    }
    if (propias === "1") donde.push(sql<SqlBool>`lower(s.consorciopropio) = ${SI}`);
    const { rows } = await sql<{
      id: number;
      nombre: string | null;
      nemotecnico: string | null;
      cif: string;
      propia: boolean;
    }>`
      SELECT s.idsuministrador AS id, s.nombre, s.nemotecnico, s.cif,
             coalesce(lower(s.consorciopropio) = ${SI}, false) AS propia
      FROM expedientes_legacy.tbsuministradores s
      ${donde.length ? sql`WHERE ${sql.join(donde, sql` AND `)}` : sql``}
      ORDER BY ${plegar(sql`s.nombre`)} NULLS FIRST, s.idsuministrador
      LIMIT ${MAX_EMPRESAS_CATALOGO + 1}`.execute(db);
    return {
      empresas: rows
        .slice(0, MAX_EMPRESAS_CATALOGO)
        .map((r) => ({ ...r, nombre: r.nombre ?? r.nemotecnico ?? "" })),
      truncada: rows.length > MAX_EMPRESAS_CATALOGO,
    };
  });

  /**
   * Los datos de una empresa para «Ver detalle» de la ficha (`cmdVerDetalle_Click`,
   * Form_FormExpedienteSuministradores.cls:584-594: abre `FormSuministrador` con la empresa de la relación
   * seleccionada). El legacy lo ofrece a cualquiera que vea la ficha (solo «Registrar» exige `EsAdministrador`,
   * Form_FormSuministrador.cls:218), así que lo lee cualquier perfil, a diferencia de `GET /api/entidades/empresas`
   * (Gestor de entidades, solo tramitadores, S5). Solo lectura: guardar es `PUT /api/entidades/empresas/:id`.
   */
  app.get<{ Params: { id: string } }>(
    "/api/suministradores/:id",
    async (request, reply): Promise<RespuestaEmpresa | undefined> => {
      const id = idSchema.safeParse(request.params.id);
      if (!id.success) return reply.code(400).send({ error: ID_EMPRESA_NO_VALIDO });
      const { rows } = await sql<RespuestaEmpresa>`
        SELECT idsuministrador AS id, coalesce(nombre, '') AS nombre, cif, nemotecnico, direccion, cp, ciudad,
               CASE WHEN lower(tramitadorahps) = 'sí' THEN 'Sí' ELSE 'No' END AS "tramitadoraHps", descripcion
        FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${id.data}`.execute(db);
      const empresa = rows[0];
      if (!empresa) return reply.code(404).send({ error: NO_ENCONTRADO });
      return empresa;
    },
  );

  /** Tras confirmar: una línea de auditoría si la escritura cambió alguna No Conformidad (sin la cadena). */
  const auditarJuridicaExp = (id: number, filas: number) => {
    if (filas === 0) return;
    app.observability.audit({
      action: "expediente.juridicaexp.update",
      outcome: "success",
      resource: { type: "expediente", id: String(id) },
      message: "JuridicaExp of the expediente's non-conformities updated",
      details: { filas },
    });
  };

  /** Bloquea la fila del expediente (las escrituras de uno se serializan); 404 si no existe. */
  async function bloquearExpediente(trx: Trx, id: number): Promise<void> {
    const bloqueado = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
    if (!bloqueado.rows.length) throw new Rechazo(404, "Expediente no encontrado.");
  }

  /**
   * Una escritura de un expediente: permiso, ids, y en una transacción que bloquea la fila del
   * expediente (las ediciones de uno se serializan) la acción, la sincronización de cabecera y
   * cadenas, JuridicaExp de sus No Conformidades (NC-1) y el árbol resultante. Un `Rechazo` o
   * cualquier error deshace todo.
   */
  async function escribir(
    request: FastifyRequest<{ Params: { id: string; rel?: string } }>,
    reply: FastifyReply,
    exito: 200 | 201,
    accion: (trx: Trx, relaciones: Relacion[], id: number) => Promise<void>,
    relParam?: number,
  ): Promise<Suministradores | undefined> {
    const id = idExpedienteSchema.parse(request.params.id);
    try {
      const resultado = await db.transaction().execute(async (trx) => {
        await bloquearExpediente(trx, id);
        const { rows } = await sql<Relacion>`
          SELECT idexpedientesuministrador AS id, idsuministrador, idpadre
          FROM expedientes_legacy.tbexpedientessuministradores
          WHERE idexpediente = ${id} ORDER BY idexpedientesuministrador`.execute(trx);
        if (relParam !== undefined && !rows.some((r) => r.id === relParam)) {
          throw new Rechazo(404, "La empresa no está en este expediente.");
        }
        await accion(trx, rows, id);
        await sincronizar(trx, id);
        const filasNc = await actualizarJuridicaExp(trx, id);
        const organo = await sql<{ organo: string | null }>`
          SELECT o.organocontratacion AS organo FROM expedientes_legacy.tbexpedientes e
          LEFT JOIN expedientes_legacy.tborganoscontratacion o
            ON o.idorganocontratacion = e.idorganocontratacion
          WHERE e.idexpediente = ${id}`.execute(trx);
        return {
          filasNc,
          organo: organo.rows[0]?.organo ?? null,
          nodos: arbol(await filasSuministradores(trx, id), (m) =>
            request.log.warn({ expediente: id }, m),
          ),
        };
      });
      const { filasNc, ...respuesta } = resultado;
      auditarJuridicaExp(id, filasNc);
      // Como el legacy, tras confirmar: un fallo aquí se registra y no deshace la escritura.
      try {
        await registrarUltimoCambio(db, id, identidadDe(request), ahora(), request.log);
      } catch (error) {
        request.log.error({ err: error, expediente: id }, "No se pudo registrar el último cambio");
      }
      try {
        await avisoE2E.avisar({
          expediente: id,
          usuario: usuarioDeAviso(identidadDe(request)),
          log: request.log,
        });
      } catch (error) {
        request.log.error({ err: error, expediente: id }, "No se pudo avisar del cambio a E2E");
      }
      return reply.code(exito).send(respuesta);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
  }

  const ID_NO_VALIDO = "El identificador del expediente no es válido.";
  const idRelacion = (valor: string) => idExpedienteSchema.safeParse(valor);

  /** El destino (null = raíz) existe en el expediente. */
  const comprobarPadre = (relaciones: Relacion[], idpadre: number | null) => {
    if (idpadre !== null && !relaciones.some((r) => r.id === idpadre)) {
      throw new Rechazo(404, "La posición de destino no está en este expediente.");
    }
  };
  const yaBajo = (
    relaciones: Relacion[],
    suministrador: number,
    idpadre: number | null,
    salvo?: number,
  ) =>
    relaciones.some(
      (r) => r.id !== salvo && r.idsuministrador === suministrador && r.idpadre === idpadre,
    );

  /**
   * «Actualizar para informe» (EXP-074, `ComandoActualizarCompleto_Click`, Form_FormExpediente.cls:10-31): el legacy vuelve
   * a guardar las cadenas de la caché del expediente, y con ellas JuridicaExp de sus No Conformidades si la
   * CadenaContratistas cambió (ExpedienteEntidadOperaciones.cls:90-96 y :147-150). La web no tiene esa caché (Opción B):
   * lo único que persiste es JuridicaExp, que se recalcula aquí, en una transacción. Como en el legacy no registra el
   * último cambio ni avisa a E2E.
   */
  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/actualizar-informe",
    async (request, reply): Promise<ActualizarInforme | undefined> => {
      if (!exigirTramitacion(request, reply)) return;
      const id = idExpedienteSchema.safeParse(request.params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      try {
        const actualizadas = await db.transaction().execute(async (trx) => {
          await bloquearExpediente(trx, id.data);
          return actualizarJuridicaExp(trx, id.data);
        });
        auditarJuridicaExp(id.data, actualizadas);
        return { actualizadas };
      } catch (error) {
        if (error instanceof Rechazo) {
          return reply.code(error.estado).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/suministradores",
    async (request, reply) => {
      if (!exigirTramitacion(request, reply)) return reply;
      if (!idExpedienteSchema.safeParse(request.params.id).success) {
        return reply.code(400).send({ error: ID_NO_VALIDO });
      }
      const cuerpo = colocarEmpresaSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { idsuministrador, idpadre } = cuerpo.data;
      return escribir(request, reply, 201, async (trx, relaciones, id) => {
        const empresa = await sql`SELECT 1 FROM expedientes_legacy.tbsuministradores
        WHERE idsuministrador = ${idsuministrador}`.execute(trx);
        if (!empresa.rows.length) throw new Rechazo(404, "Empresa no encontrada.");
        comprobarPadre(relaciones, idpadre);
        if (yaBajo(relaciones, idsuministrador, idpadre)) throw new Rechazo(409, DUPLICADA);
        await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
        VALUES (${id}, ${idsuministrador}, ${idpadre},
                ${rolDe(idpadre).contratistaprincipal}, ${rolDe(idpadre).subcontratista},
                ${rolDe(idpadre).descripcon})`.execute(trx);
      });
    },
  );

  app.patch<{ Params: { id: string; rel: string } }>(
    "/api/expedientes/:id/suministradores/:rel",
    async (request, reply) => {
      if (!exigirTramitacion(request, reply)) return reply;
      const rel = idRelacion(request.params.rel);
      if (!idExpedienteSchema.safeParse(request.params.id).success || !rel.success) {
        return reply.code(400).send({ error: ID_NO_VALIDO });
      }
      const cuerpo = moverEmpresaSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { idpadre } = cuerpo.data;
      return escribir(
        request,
        reply,
        200,
        async (trx, relaciones) => {
          comprobarPadre(relaciones, idpadre);
          // El legacy no lo impide (un ciclo deja el subárbol sin raíz): aquí se rechaza.
          if (idpadre !== null && cuelgaDe(relaciones, idpadre, rel.data)) {
            throw new Rechazo(409, CICLO);
          }
          const actual = relaciones.find((r) => r.id === rel.data) as Relacion;
          if (yaBajo(relaciones, actual.idsuministrador, idpadre, rel.data)) {
            throw new Rechazo(409, DUPLICADA);
          }
          // ActualizarPadreRelacion: idpadre y los dos roles; la descripción no se toca.
          const rol = rolDe(idpadre);
          await sql`UPDATE expedientes_legacy.tbexpedientessuministradores
            SET idpadre = ${idpadre}, contratistaprincipal = ${rol.contratistaprincipal},
                subcontratista = ${rol.subcontratista}
            WHERE idexpedientesuministrador = ${rel.data}`.execute(trx);
        },
        rel.data,
      );
    },
  );

  app.delete<{ Params: { id: string; rel: string } }>(
    "/api/expedientes/:id/suministradores/:rel",
    async (request, reply) => {
      if (!exigirTramitacion(request, reply)) return reply;
      const rel = idRelacion(request.params.rel);
      if (!idExpedienteSchema.safeParse(request.params.id).success || !rel.success) {
        return reply.code(400).send({ error: ID_NO_VALIDO });
      }
      return escribir(
        request,
        reply,
        200,
        async (trx, relaciones) => {
          // Como el legacy: «la raíz» que no se borra es el nodo del órgano (FES:572), que no es una fila;
          // una empresa raíz sí se borra si no tiene hijos (SRV:249).
          if (relaciones.some((r) => r.idpadre === rel.data)) {
            throw new Rechazo(409, DEPENDENCIAS);
          }
          await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
            WHERE idexpedientesuministrador = ${rel.data}`.execute(trx);
        },
        rel.data,
      );
    },
  );
}
