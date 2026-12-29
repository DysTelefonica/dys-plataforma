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
  altaRespCalidadSeguridadSchema,
  altaResponsableSchema,
  anioNumerico,
  anioParametroSchema,
  type EditarResponsable,
  editarResponsableSchema,
  MENSAJES_ENTIDADES_FICHA,
  type OpcionesEntidadesFicha,
  promoverRespPrincipalSchema,
} from "../shared/entidades-ficha.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./expedientes.js";
import { nombreVisible, PERSONAS } from "./nombres-personas.js";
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
    readonly estado: 400 | 404 | 409,
    mensaje: string,
    readonly extra?: Record<string, unknown>,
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
const paramsRegistroSchema = z.object({ id: idExpedienteSchema, registroId: idExpedienteSchema });
const paramsAnioSchema = z.object({ id: idExpedienteSchema, anio: anioParametroSchema });

const siNo = (valor: boolean): "Sí" | "No" => (valor ? "Sí" : "No");

async function bloquear(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

async function bloquearNoKey(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR NO KEY UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

export type TipoRespMulti = "calidad" | "seguridad";

const CONFIG_RESP_MULTI = {
  calidad: {
    tabla: "expedientes_legacy.tbexpedientesrespcalidad",
    pk: "idexpedienterespcalidad",
    colLegacy: "idresponsablecalidad",
    etiqueta: "calidad",
  },
  seguridad: {
    tabla: "expedientes_legacy.tbexpedientesrespseguridad",
    pk: "idexpedienterespseguridad",
    colLegacy: "idresponsableseguridad",
    etiqueta: "seguridad",
  },
} as const;

async function recalcularCabeceraResp(trx: Trx, id: number, tipo: TipoRespMulti): Promise<void> {
  const cfg = CONFIG_RESP_MULTI[tipo];
  const { rows } = await sql<{ idusuario: number }>`
    SELECT idusuario FROM ${sql.table(cfg.tabla)}
    WHERE idexpediente = ${id}
    ORDER BY (esprincipal = -1) DESC, ${sql.id(cfg.pk)} ASC
    LIMIT 1`.execute(trx);
  const idPrincipal = rows[0]?.idusuario ?? null;
  await sql`UPDATE expedientes_legacy.tbexpedientes
    SET ${sql.id(cfg.colLegacy)} = ${idPrincipal}
    WHERE idexpediente = ${id}`.execute(trx);
}

async function nombreDeUsuario(trx: Trx, idUsuario: number): Promise<string> {
  const { rows } = await sql<{ nombre: string | null }>`
    SELECT ${nombreVisible("v.id", "u")} AS nombre
    FROM (SELECT ${idUsuario}::int AS id) v
    LEFT JOIN ${PERSONAS} u ON u.id = v.id`.execute(trx);
  return rows[0]?.nombre ?? `(usuario ${idUsuario} no encontrado)`;
}

/**
 * Mantiene `tbexpedientesrespcalidad` / `tbexpedientesrespseguridad` sincronizada cuando se guarda la
 * cabecera desde `alta.ts` o `registrar.ts`. Solo inserta si el usuario existe en `lanzadera_legacy.tbusuariosaplicaciones`.
 */
export async function sincronizarRespDesdeCabecera(
  trx: Trx,
  idExpediente: number,
  tipo: TipoRespMulti,
  idUsuario: number | null,
): Promise<void> {
  const cfg = CONFIG_RESP_MULTI[tipo];
  if (idUsuario === null || idUsuario <= 0) {
    await sql`DELETE FROM ${sql.table(cfg.tabla)}
      WHERE idexpediente = ${idExpediente}`.execute(trx);
    return;
  }
  const existeUsuario = await sql`SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE id = ${idUsuario}`.execute(trx);
  if (existeUsuario.rows.length === 0) return;

  const existente = await sql<{ id: number }>`
    SELECT ${sql.id(cfg.pk)} AS id FROM ${sql.table(cfg.tabla)}
    WHERE idexpediente = ${idExpediente} AND idusuario = ${idUsuario}`.execute(trx);
  if (existente.rows.length > 0) {
    await sql`UPDATE ${sql.table(cfg.tabla)}
      SET esprincipal = CASE WHEN idusuario = ${idUsuario} THEN -1 ELSE 0 END
      WHERE idexpediente = ${idExpediente}`.execute(trx);
  } else {
    await sql`UPDATE ${sql.table(cfg.tabla)}
      SET esprincipal = 0
      WHERE idexpediente = ${idExpediente} AND esprincipal <> 0`.execute(trx);
    await sql`INSERT INTO ${sql.table(cfg.tabla)} (idexpediente, idusuario, esprincipal)
      VALUES (${idExpediente}, ${idUsuario}, -1)`.execute(trx);
  }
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
      if (error instanceof Rechazo) {
        return reply.code(error.estado).send({ error: error.message, ...error.extra });
      }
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

  // 8. Responsables múltiples de Calidad y Seguridad (paridad con Access 2026-013, reglas S7–S11).
  for (const tipo of ["calidad", "seguridad"] as const) {
    const cfg = CONFIG_RESP_MULTI[tipo];

    app.post<{ Params: { id: string } }>(
      `/api/expedientes/:id/entidades/${tipo}`,
      async (request, reply) => {
        if (soloTramitadores(request, reply)) return reply;
        const params = paramsExpSchema.safeParse(request.params);
        if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
        const cuerpo = altaRespCalidadSeguridadSchema.safeParse(request.body);
        if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
        const { id } = params.data;
        const { idUsuario, esPrincipal, confirmarCambioPrincipal } = cuerpo.data;

        let creado: { id: number; idUsuario: number; esPrincipal: boolean };
        try {
          creado = await db.transaction().execute(async (trx) => {
            await bloquearNoKey(trx, id);
            const existeUsuario = await sql`
              SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones
              WHERE id = ${idUsuario}`.execute(trx);
            if (existeUsuario.rows.length === 0) {
              throw new Rechazo(
                409,
                `El usuario indicado como responsable de ${cfg.etiqueta} no existe en la lista de usuarios.`,
              );
            }

            const { rows: existentes } = await sql<{
              id: number;
              idusuario: number;
              esprincipal: number;
            }>`
              SELECT ${sql.id(cfg.pk)} AS id, idusuario, esprincipal
              FROM ${sql.table(cfg.tabla)}
              WHERE idexpediente = ${id}
              ORDER BY ${sql.id(cfg.pk)} ASC`.execute(trx);

            if (existentes.some((r) => r.idusuario === idUsuario)) {
              throw new Rechazo(
                409,
                `Ese usuario ya es responsable de ${cfg.etiqueta} de este expediente.`,
              );
            }

            let esPrincipalEfectivo: -1 | 0;
            if (existentes.length === 0) {
              // S7: el primero siempre es principal (-1), ignorando `esPrincipal`.
              esPrincipalEfectivo = -1;
            } else {
              // S8: a partir del segundo, `esPrincipal` es obligatorio.
              if (esPrincipal === undefined) {
                throw new Rechazo(
                  400,
                  `Hay que indicar si el nuevo responsable de ${cfg.etiqueta} es principal o no.`,
                );
              }
              if (esPrincipal) {
                const principalActual = existentes.find((r) => r.esprincipal === -1);
                if (principalActual) {
                  // S9: cambiar el principal exige confirmación explícita.
                  if (confirmarCambioPrincipal !== true) {
                    const nombrePrincipalActual = await nombreDeUsuario(
                      trx,
                      principalActual.idusuario,
                    );
                    throw new Rechazo(
                      409,
                      `Ya hay un responsable principal: ${nombrePrincipalActual}. ¿Quieres que este pase a ser el principal?`,
                      { requiereConfirmacion: true, nombrePrincipalActual },
                    );
                  }
                  await sql`UPDATE ${sql.table(cfg.tabla)}
                    SET esprincipal = 0
                    WHERE idexpediente = ${id} AND esprincipal <> 0`.execute(trx);
                }
                esPrincipalEfectivo = -1;
              } else {
                esPrincipalEfectivo = 0;
              }
            }

            const { rows: insertado } = await sql<{ id: number }>`
              INSERT INTO ${sql.table(cfg.tabla)} (idexpediente, idusuario, esprincipal)
              VALUES (${id}, ${idUsuario}, ${esPrincipalEfectivo})
              RETURNING ${sql.id(cfg.pk)} AS id`.execute(trx);
            // S10: recalcular columna legacy en la misma transacción.
            await recalcularCabeceraResp(trx, id, tipo);
            return {
              id: (insertado[0] as { id: number }).id,
              idUsuario,
              esPrincipal: esPrincipalEfectivo === -1,
            };
          });
        } catch (error) {
          if (error instanceof Rechazo) {
            return reply.code(error.estado).send({ error: error.message, ...error.extra });
          }
          throw error;
        }
        await trasConfirmar(request, id, true);
        return reply.code(201).send(creado);
      },
    );

    app.patch<{ Params: { id: string; registroId: string } }>(
      `/api/expedientes/:id/entidades/${tipo}/:registroId/principal`,
      async (request, reply) => {
        if (soloTramitadores(request, reply)) return reply;
        const params = paramsRegistroSchema.safeParse(request.params);
        if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
        const cuerpo = promoverRespPrincipalSchema.safeParse(request.body);
        if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
        const { id, registroId } = params.data;
        const confirmarCambioPrincipal = cuerpo.data?.confirmarCambioPrincipal === true;

        return escribir(request, reply, id, true, async (trx) => {
          await bloquearNoKey(trx, id);
          const { rows: existentes } = await sql<{
            id: number;
            idusuario: number;
            esprincipal: number;
          }>`
            SELECT ${sql.id(cfg.pk)} AS id, idusuario, esprincipal
            FROM ${sql.table(cfg.tabla)}
            WHERE idexpediente = ${id}
            ORDER BY ${sql.id(cfg.pk)} ASC`.execute(trx);

          const objetivo = existentes.find((r) => r.id === registroId);
          if (!objetivo) {
            throw new Rechazo(404, MENSAJES_ENTIDADES_FICHA.responsableNoEncontrado);
          }
          if (objetivo.esprincipal === -1) {
            await recalcularCabeceraResp(trx, id, tipo);
            return false;
          }

          const principalActual = existentes.find(
            (r) => r.esprincipal === -1 && r.id !== registroId,
          );
          if (principalActual && !confirmarCambioPrincipal) {
            const nombrePrincipalActual = await nombreDeUsuario(trx, principalActual.idusuario);
            throw new Rechazo(
              409,
              `Ya hay un responsable principal: ${nombrePrincipalActual}. ¿Quieres que este pase a ser el principal?`,
              { requiereConfirmacion: true, nombrePrincipalActual },
            );
          }

          await sql`UPDATE ${sql.table(cfg.tabla)}
            SET esprincipal = 0
            WHERE idexpediente = ${id} AND ${sql.id(cfg.pk)} <> ${registroId} AND esprincipal <> 0`.execute(
            trx,
          );
          await sql`UPDATE ${sql.table(cfg.tabla)}
            SET esprincipal = -1
            WHERE ${sql.id(cfg.pk)} = ${registroId} AND idexpediente = ${id}`.execute(trx);
          await recalcularCabeceraResp(trx, id, tipo);
          return true;
        });
      },
    );

    app.delete<{ Params: { id: string; registroId: string } }>(
      `/api/expedientes/:id/entidades/${tipo}/:registroId`,
      async (request, reply) => {
        if (soloTramitadores(request, reply)) return reply;
        const params = paramsRegistroSchema.safeParse(request.params);
        if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
        const { id, registroId } = params.data;

        return escribir(request, reply, id, true, async (trx) => {
          await bloquearNoKey(trx, id);
          const { rows: objetivoRows } = await sql<{ id: number; esprincipal: number }>`
            SELECT ${sql.id(cfg.pk)} AS id, esprincipal
            FROM ${sql.table(cfg.tabla)}
            WHERE ${sql.id(cfg.pk)} = ${registroId} AND idexpediente = ${id}`.execute(trx);
          const objetivo = objetivoRows[0];
          if (!objetivo) {
            throw new Rechazo(404, MENSAJES_ENTIDADES_FICHA.responsableNoEncontrado);
          }

          await sql`DELETE FROM ${sql.table(cfg.tabla)}
            WHERE ${sql.id(cfg.pk)} = ${registroId} AND idexpediente = ${id}`.execute(trx);

          // S11: al borrar el principal, promociona la fila restante de menor PK.
          if (objetivo.esprincipal === -1) {
            const { rows: siguientes } = await sql<{ id: number }>`
              SELECT ${sql.id(cfg.pk)} AS id FROM ${sql.table(cfg.tabla)}
              WHERE idexpediente = ${id}
              ORDER BY ${sql.id(cfg.pk)} ASC
              LIMIT 1`.execute(trx);
            const siguiente = siguientes[0];
            if (siguiente) {
              await sql`UPDATE ${sql.table(cfg.tabla)}
                SET esprincipal = -1
                WHERE ${sql.id(cfg.pk)} = ${siguiente.id}`.execute(trx);
            }
          }
          // S10: recalcular columna legacy (NULL si no queda ninguno).
          await recalcularCabeceraResp(trx, id, tipo);
          return true;
        });
      },
    );
  }
}
