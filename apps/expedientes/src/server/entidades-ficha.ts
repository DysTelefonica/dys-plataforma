import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type AltaAnualidad,
  type AltaResponsable,
  ANIO_MAX,
  ANIO_MIN,
  altaAnualidadSchema,
  altaComercialSchema,
  altaCpvSchema,
  altaLugarSchema,
  altaPecalSchema,
  altaRacSchema,
  altaResponsableSchema,
  anioNumerico,
  anioParametroSchema,
  type EditarResponsable,
  editarResponsableSchema,
  MENSAJES_ENTIDADES_FICHA,
  type OpcionesEntidadesFicha,
} from "../shared/entidades-ficha.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./expedientes.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Edición de los siete bloques de la pestaña Entidades de un expediente guardado
 * (Form_FormExpedienteEntidades y Form_FormExpedientesResponsables):
 * Comerciales, CPV, Lugares de ejecución, PECAL, RAC, Responsables y Anualidades.
 *
 * Convivencia y contrato SANEAMIENTO (decisión 2026-12-16, opción B):
 *  - No escribe ni depende de `expedientes_legacy.tbexpedientesconentidades`.
 *  - PECAL sigue sincronizando `tbexpedientes.cadenapecal` y `tbexpedientes.pecal`.
 *  - Todas las operaciones (altas, ediciones y bajas) registran `TbUltimoCambio` tras confirmar
 *    (defecto del legacy corregido en `docs/defectos-legacy.md`).
 *  - Todas salvo CPV avisan a E2E tras confirmar (no fatal).
 */

class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Trx = Transaction<Database>;

const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

const paramsExpSchema = z.object({ id: idExpedienteSchema });
const paramsRelSchema = z.object({ id: idExpedienteSchema, idRel: idExpedienteSchema });
const paramsAnioSchema = z.object({ id: idExpedienteSchema, anio: anioParametroSchema });

const siNo = (valor: boolean): "Sí" | "No" => (valor ? "Sí" : "No");

async function bloquear(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

/**
 * Las personas que se pueden elegir como responsables: las de `getUsuariosTecnicos` (`constructor.bas:278-318`; combo
 * en `Form_FormExpedienteEntidades.cls:1901-1913`), todas las de `TbUsuariosAplicaciones` con `FechaBaja Is Null`, con su
 * `Nombre` y sin mirar sus permisos. Mientras el acceso sea el provisional, las personas con cuenta web que la Lanzadera
 * no tiene (su `id_lanzadera` es sintético) se ofrecen igual; si la Lanzadera las tiene, manda ella: de baja no se ofrecen.
 */
export const USUARIOS_ELEGIBLES = sql`(
  SELECT l.id, coalesce(l.nombre, '') AS nombre FROM lanzadera_legacy.tbusuariosaplicaciones l
  WHERE l.fechabaja IS NULL
  UNION ALL
  SELECT w.id_lanzadera AS id, w.nombre FROM expedientes.usuarios w
  WHERE w.id_lanzadera IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones l WHERE l.id = w.id_lanzadera)
)`;

export async function sincronizarCabeceraPecal(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql<{ pecal: string }>`
    SELECT DISTINCT p.pecal
    FROM expedientes_legacy.tbexpedientespecal x
    JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal
    WHERE x.idexpediente = ${id}
    ORDER BY p.pecal`.execute(trx);
  const cadena = rows
    .map((r) => r.pecal)
    .filter((v) => v !== "")
    .join("|");
  const sinPecal = cadena === "" || cadena.toLowerCase() === "n/a";
  await sql`UPDATE expedientes_legacy.tbexpedientes
    SET cadenapecal = ${sinPecal ? null : cadena},
        pecal = ${sinPecal ? "No" : "Sí"}
    WHERE idexpediente = ${id}`.execute(trx);
}

export function registrarEntidadesFicha(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  const soloTramitadores = (request: FastifyRequest, reply: FastifyReply) => {
    if (esTramitador(identidadDe(request).perfil)) return false;
    void reply.code(403).send({ error: MENSAJES_ENTIDADES_FICHA.soloPerfil });
    return true;
  };

  async function trasConfirmar(
    request: FastifyRequest,
    id: number,
    notificarE2E: boolean,
  ): Promise<void> {
    try {
      await registrarUltimoCambio(db, id, identidadDe(request), ahora(), request.log);
    } catch (error) {
      request.log.error({ err: error, expediente: id }, "No se pudo registrar el último cambio");
    }
    if (!notificarE2E) return;
    try {
      await avisoE2E.avisar({
        expediente: id,
        usuario: usuarioDeAviso(identidadDe(request)),
        log: request.log,
      });
    } catch (error) {
      request.log.error({ err: error, expediente: id }, "No se pudo avisar del cambio a E2E");
    }
  }

  /**
   * Ejecuta la mutación en una transacción. Si `operacion` devuelve `false` (duplicado idempotente),
   * responde 204 sin registrar último cambio ni avisar a E2E.
   */
  async function escribir(
    request: FastifyRequest,
    reply: FastifyReply,
    id: number,
    notificarE2E: boolean,
    operacion: (trx: Trx) => Promise<boolean>,
  ) {
    let cambiado: boolean;
    try {
      cambiado = await db.transaction().execute(operacion);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
    if (cambiado) await trasConfirmar(request, id, notificarE2E);
    return reply.code(204).send();
  }

  // Opciones de catálogo para los selectores de la pestaña Entidades.
  app.get<{ Params: { id: string } }>(
    "/api/expedientes/:id/entidades/opciones",
    async (request, reply): Promise<OpcionesEntidadesFicha | undefined> => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsExpSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id } = params.data;
      const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ${id}`.execute(db);
      if (existe.rows.length === 0) {
        return reply.code(404).send({ error: "Expediente no encontrado." });
      }
      const [comerciales, cpvs, lugares, pecal, racs, usuarios] = await Promise.all([
        sql<{ id: number; nombre: string }>`
          SELECT idcomercial AS id, comercial AS nombre
          FROM expedientes_legacy.tbcomerciales
          ORDER BY lower(comercial), idcomercial`.execute(db),
        sql<{ id: number; nombre: string }>`
          SELECT idcpv AS id, cpv AS nombre
          FROM expedientes_legacy.tbcpv
          ORDER BY lower(cpv), idcpv`.execute(db),
        sql<{ id: number; nombre: string }>`
          SELECT idlugarejecucion AS id, coalesce(lugarejecucion, '') AS nombre
          FROM expedientes_legacy.tblugaresejecucion
          ORDER BY lower(coalesce(lugarejecucion, '')), idlugarejecucion`.execute(db),
        sql<{ id: number; nombre: string }>`
          SELECT idpecal AS id, pecal AS nombre
          FROM expedientes_legacy.tbpecal
          ORDER BY lower(pecal), idpecal`.execute(db),
        sql<{ id: number; nombre: string; correo: string | null }>`
          SELECT idrac AS id, rac AS nombre, correo
          FROM expedientes_legacy.tbracs
          ORDER BY lower(rac), idrac`.execute(db),
        sql<{ id: number; nombre: string }>`
          SELECT id, nombre FROM ${USUARIOS_ELEGIBLES} u ORDER BY lower(nombre), id`.execute(db),
      ]);
      return {
        comerciales: comerciales.rows,
        cpvs: cpvs.rows,
        lugares: lugares.rows,
        pecal: pecal.rows,
        racs: racs.rows,
        usuarios: usuarios.rows,
      };
    },
  );

  // 1. Comerciales
  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/comerciales",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsExpSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = altaComercialSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { id } = params.data;
      const { idComercial } = cuerpo.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        const cat = await sql`SELECT 1 FROM expedientes_legacy.tbcomerciales
          WHERE idcomercial = ${idComercial}`.execute(trx);
        if (cat.rows.length === 0) {
          throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.comercialNoEncontrado);
        }
        const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales
          WHERE idexpediente = ${id} AND idcomercial = ${idComercial} LIMIT 1`.execute(trx);
        if (dup.rows.length > 0) return false;
        await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
          VALUES (${id}, ${idComercial})`.execute(trx);
        return true;
      });
    },
  );

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/comerciales/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientescomerciales
          WHERE idcomercialexpediente = ${idRel} AND idexpediente = ${id}`.execute(trx);
        return true;
      });
    },
  );

  // 2. CPV (sin aviso a E2E)
  app.post<{ Params: { id: string } }>("/api/expedientes/:id/cpvs", async (request, reply) => {
    if (soloTramitadores(request, reply)) return reply;
    const params = paramsExpSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const cuerpo = altaCpvSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const { id } = params.data;
    const { idCpv } = cuerpo.data;
    return escribir(request, reply, id, false, async (trx) => {
      await bloquear(trx, id);
      const cat = await sql`SELECT 1 FROM expedientes_legacy.tbcpv
        WHERE idcpv = ${idCpv}`.execute(trx);
      if (cat.rows.length === 0) {
        throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.cpvNoEncontrado);
      }
      const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientescpvs
        WHERE idexpediente = ${id} AND idcpv = ${idCpv} LIMIT 1`.execute(trx);
      if (dup.rows.length > 0) return false;
      await sql`INSERT INTO expedientes_legacy.tbexpedientescpvs (idexpediente, idcpv)
        VALUES (${id}, ${idCpv})`.execute(trx);
      return true;
    });
  });

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/cpvs/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, false, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientescpvs
          WHERE idcpvexpediente = ${idRel} AND idexpediente = ${id}`.execute(trx);
        return true;
      });
    },
  );

  // 3. Lugares de ejecución
  app.post<{ Params: { id: string } }>("/api/expedientes/:id/lugares", async (request, reply) => {
    if (soloTramitadores(request, reply)) return reply;
    const params = paramsExpSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const cuerpo = altaLugarSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const { id } = params.data;
    const { idLugar } = cuerpo.data;
    return escribir(request, reply, id, true, async (trx) => {
      await bloquear(trx, id);
      const cat = await sql`SELECT 1 FROM expedientes_legacy.tblugaresejecucion
        WHERE idlugarejecucion = ${idLugar}`.execute(trx);
      if (cat.rows.length === 0) {
        throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.lugarNoEncontrado);
      }
      const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedienteslugaresejecucion
        WHERE idexpediente = ${id} AND idlugarejecucion = ${idLugar} LIMIT 1`.execute(trx);
      if (dup.rows.length > 0) return false;
      await sql`INSERT INTO expedientes_legacy.tbexpedienteslugaresejecucion
        (idexpediente, idlugarejecucion) VALUES (${id}, ${idLugar})`.execute(trx);
      return true;
    });
  });

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/lugares/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedienteslugaresejecucion
          WHERE idexpedientelugarejecucion = ${idRel} AND idexpediente = ${id}`.execute(trx);
        return true;
      });
    },
  );

  // 4. PECAL (sincroniza `tbexpedientes.cadenapecal` y `tbexpedientes.pecal`)
  app.post<{ Params: { id: string } }>("/api/expedientes/:id/pecal", async (request, reply) => {
    if (soloTramitadores(request, reply)) return reply;
    const params = paramsExpSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const cuerpo = altaPecalSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const { id } = params.data;
    const { idPecal } = cuerpo.data;
    return escribir(request, reply, id, true, async (trx) => {
      await bloquear(trx, id);
      const cat = await sql`SELECT 1 FROM expedientes_legacy.tbpecal
        WHERE idpecal = ${idPecal}`.execute(trx);
      if (cat.rows.length === 0) {
        throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.pecalNoEncontrado);
      }
      const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientespecal
        WHERE idexpediente = ${id} AND idpecal = ${idPecal} LIMIT 1`.execute(trx);
      if (dup.rows.length > 0) return false;
      await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
        VALUES (${id}, ${idPecal})`.execute(trx);
      await sincronizarCabeceraPecal(trx, id);
      return true;
    });
  });

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/pecal/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientespecal
          WHERE idpecalexpediente = ${idRel} AND idexpediente = ${id}`.execute(trx);
        await sincronizarCabeceraPecal(trx, id);
        return true;
      });
    },
  );

  // 5. RACs
  app.post<{ Params: { id: string } }>("/api/expedientes/:id/racs", async (request, reply) => {
    if (soloTramitadores(request, reply)) return reply;
    const params = paramsExpSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const cuerpo = altaRacSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const { id } = params.data;
    const { idRac } = cuerpo.data;
    return escribir(request, reply, id, true, async (trx) => {
      await bloquear(trx, id);
      const cat = await sql`SELECT 1 FROM expedientes_legacy.tbracs
        WHERE idrac = ${idRac}`.execute(trx);
      if (cat.rows.length === 0) {
        throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.racNoEncontrado);
      }
      const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientesracs
        WHERE idexpediente = ${id} AND idrac = ${idRac} LIMIT 1`.execute(trx);
      if (dup.rows.length > 0) return false;
      await sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
        VALUES (${id}, ${idRac})`.execute(trx);
      return true;
    });
  });

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/racs/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientesracs
          WHERE idracexpediente = ${idRel} AND idexpediente = ${id}`.execute(trx);
        return true;
      });
    },
  );

  // 6. Responsables
  async function altaResponsable(trx: Trx, id: number, datos: AltaResponsable): Promise<boolean> {
    await bloquear(trx, id);
    if (datos.idUsuario == null) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.usuarioNoIndicado);
    }
    // `idUsuario` es el id de la Lanzadera, el que el legacy guarda en `IDUsuario`; sin él no se asigna.
    // Solo a quien ofrece el combo (`USUARIOS_ELEGIBLES`).
    const usuario =
      await sql`SELECT 1 FROM ${USUARIOS_ELEGIBLES} u WHERE u.id = ${datos.idUsuario}`.execute(trx);
    if (usuario.rows.length === 0) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.usuarioNoEncontrado);
    }
    const dup = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpediente = ${id} AND idusuario = ${datos.idUsuario} LIMIT 1`.execute(trx);
    if (dup.rows.length > 0) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.responsableDuplicado);
    }
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, espreventa, esjefeproyecto, correosiempre)
      VALUES (${id}, ${datos.idUsuario}, ${siNo(datos.esPreventa)},
        ${siNo(datos.esJefeProyecto)}, ${siNo(datos.correoSiempre)})`.execute(trx);
    return true;
  }

  async function editarResponsable(
    trx: Trx,
    id: number,
    idRel: number,
    datos: EditarResponsable,
  ): Promise<boolean> {
    await bloquear(trx, id);
    const actual = await sql<{
      espreventa: string | null;
      esjefeproyecto: string | null;
      correosiempre: string | null;
    }>`SELECT espreventa, esjefeproyecto, correosiempre
      FROM expedientes_legacy.tbexpedientesresponsables
      WHERE idexpedienteresponsable = ${idRel} AND idexpediente = ${id}`.execute(trx);
    const fila = actual.rows[0];
    if (!fila) throw new Rechazo(404, MENSAJES_ENTIDADES_FICHA.responsableNoEncontrado);
    // El legacy guarda las tres casillas y un valor vacío o nulo pasa a «No» (`NormalizarBlancoANo`,
    // modResponsablesEdit.bas:173-190): lo que no se edita se conserva, salvo lo vacío.
    const preventa =
      datos.esPreventa !== undefined ? siNo(datos.esPreventa) : fila.espreventa || "No";
    const jp =
      datos.esJefeProyecto !== undefined ? siNo(datos.esJefeProyecto) : fila.esjefeproyecto || "No";
    const avisos =
      datos.correoSiempre !== undefined ? siNo(datos.correoSiempre) : fila.correosiempre || "No";
    await sql`UPDATE expedientes_legacy.tbexpedientesresponsables
      SET espreventa = ${preventa}, esjefeproyecto = ${jp}, correosiempre = ${avisos}
      WHERE idexpedienteresponsable = ${idRel} AND idexpediente = ${id}`.execute(trx);
    return true;
  }

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/responsables",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsExpSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = altaResponsableSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { id } = params.data;
      return escribir(request, reply, id, true, (trx) => altaResponsable(trx, id, cuerpo.data));
    },
  );

  app.patch<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/responsables/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = editarResponsableSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, (trx) =>
        editarResponsable(trx, id, idRel, cuerpo.data),
      );
    },
  );

  app.delete<{ Params: { id: string; idRel: string } }>(
    "/api/expedientes/:id/responsables/:idRel",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsRelSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idRel } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables
          WHERE idexpedienteresponsable = ${idRel} AND idexpediente = ${id}`.execute(trx);
        return true;
      });
    },
  );

  // 7. Anualidades
  async function guardarAnualidad(trx: Trx, id: number, datos: AltaAnualidad): Promise<boolean> {
    // `IsNumeric(m_Año)`: sin año numérico, el mensaje del Access; antes que los importes, como allí.
    const anio = anioNumerico(datos.anio);
    if (anio === null) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.anioObligatorio);
    }
    if (anio < ANIO_MIN || anio > ANIO_MAX) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.anioNoValido);
    }
    const biiva = datos.biiva ?? null;
    const biipsi = datos.biipsi ?? null;
    const biigic = datos.biigic ?? null;
    const biexenta = datos.biexenta ?? null;
    if (biiva === null && biipsi === null && biigic === null && biexenta === null) {
      throw new Rechazo(409, MENSAJES_ENTIDADES_FICHA.importeObligatorio);
    }
    await bloquear(trx, id);
    const existente = await sql<{ id: number }>`
      SELECT idanualidad AS id FROM expedientes_legacy.tbexpedientesanualidades
      WHERE idexpediente = ${id} AND "año" = ${anio}
      ORDER BY idanualidad LIMIT 1`.execute(trx);
    const fila = existente.rows[0];
    if (fila) {
      await sql`UPDATE expedientes_legacy.tbexpedientesanualidades
        SET biiva = ${biiva}, biipsi = ${biipsi}, biigic = ${biigic}, biexenta = ${biexenta},
            iva = 21, ipsi = 8, igic = 7
        WHERE idanualidad = ${fila.id}`.execute(trx);
    } else {
      await sql`INSERT INTO expedientes_legacy.tbexpedientesanualidades
        (idexpediente, "año", biiva, biipsi, biigic, biexenta, iva, ipsi, igic)
        VALUES (${id}, ${anio}, ${biiva}, ${biipsi}, ${biigic}, ${biexenta}, 21, 8, 7)`.execute(
        trx,
      );
    }
    return true;
  }

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/anualidades",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsExpSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = altaAnualidadSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const { id } = params.data;
      return escribir(request, reply, id, true, (trx) => guardarAnualidad(trx, id, cuerpo.data));
    },
  );

  app.delete<{ Params: { id: string; anio: string } }>(
    "/api/expedientes/:id/anualidades/:anio",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = paramsAnioSchema.safeParse(request.params);
      if (!params.success) {
        const idMalo = !idExpedienteSchema.safeParse(request.params.id).success;
        return reply.code(400).send({
          error: idMalo ? errorDeConsulta(params.error) : MENSAJES_ENTIDADES_FICHA.anioNoValido,
        });
      }
      const { id, anio } = params.data;
      return escribir(request, reply, id, true, async (trx) => {
        await bloquear(trx, id);
        await sql`DELETE FROM expedientes_legacy.tbexpedientesanualidades
          WHERE idexpediente = ${id} AND "año" = ${anio}`.execute(trx);
        return true;
      });
    },
  );
}
