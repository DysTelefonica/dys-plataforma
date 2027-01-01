import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { esTramitador } from "../shared/perfil.js";
import {
  altaUsuarioTecnicoSchema,
  ID_APLICACION_EXPEDIENTES,
  MENSAJES_USUARIO_TECNICO as M,
  normalizarAltaTecnico,
  preguntaCorreoExistente,
  type RespuestaAltaTecnico,
  type RespuestaExistente,
  type UsuarioExistente,
  validarAltaTecnico,
} from "../shared/usuario-tecnico.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./expedientes.js";

/*
 * Alta de un usuario técnico desde la pestaña Entidades (botón «+» de Responsables): calca
 * `UsuarioRegistrado_Alta` (`modUsuarioRegistradoHelper.bas:160-240, :419-534`) y la pregunta previa de
 * `Form_FormUsuarioRegistradoAlta.ComandoGuardar_Click`, sobre `lanzadera_legacy.tbusuariosaplicaciones` y
 * `tbusuariosaplicacionespermisos` (odd/tasks/exp-104.md; contrato en docs/contrato-postgresql.md: la única escritura
 * de la web en esas tablas, por decisión del propietario).
 *
 * - Una sola transacción con un bloqueo consultivo fijo: serializa el cálculo de `T-AUT-NNN` y la comprobación de
 *   nombre, matrícula y usuario de red, que no tienen índice único (la única defensa son estas comprobaciones).
 * - El correo ya existente (sin distinguir mayúsculas): de baja se rechaza; activo, no se toca su fila de usuario y solo
 *   se asegura el permiso técnico de la aplicación 19 con `INSERT … ON CONFLICT … DO UPDATE … WHERE … IS DISTINCT FROM`.
 * - Nuevo: la matrícula vacía se sustituye por la siguiente `T-AUT-NNN`; el `id` lo da la identidad de la tabla.
 *   Un 23505 sobre la clave del correo (otra aplicación inserta a la vez, sin tomar el bloqueo) responde con la pregunta
 *   del usuario existente, no con un 500.
 * - Auditoría en `expedientes.auditoria` (con la IP) dentro de la misma transacción: no hay éxito sin su fila.
 * - Solo quien tiene el permiso de tramitador (`EsAdministrador`, `Form_Open`), y nunca durante una suplantación: da un
 *   permiso, y eso no se hace en nombre de otra persona (contrato de entrada, 2.7).
 *
 * Defectos del legacy corregidos: ninguno de efecto en los datos. Se añade el tope de 255 caracteres de las columnas
 * (en el legacy lo rechazaba el motor con un error técnico) y las comparaciones de nombre, matrícula y usuario de red
 * no distinguen mayúsculas, como el `=` de Jet del legacy (`ExisteValor`).
 */

export const CLAVE_BLOQUEO_USUARIO_TECNICO = "lanzadera_legacy.tbusuariosaplicaciones.alta_tecnico";
const CLAVE_PRIMARIA_CORREO = "tbusuariosaplicaciones_primarykey";
const PREFIJO_MATRICULA_AUTO = "T-AUT-";
const REGISTRADO_POR_DESCONOCIDO = "desconocido";
const RUTA = "/api/usuarios-tecnicos";

class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 409,
    mensaje: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensaje);
  }
}

type Trx = Transaction<Database>;
type Ejecutor = Kysely<Database> | Trx;
type Existente = UsuarioExistente & { id: number; correo: string; deBaja: boolean };

const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

/** `BuscarUsuarioPorCorreo`: sin distinguir mayúsculas (Jet); devuelve el correo tal como está guardado. */
async function buscarPorCorreo(ejecutor: Ejecutor, correo: string): Promise<Existente | null> {
  const { rows } = await sql<{
    id: number;
    correo: string;
    nombre: string | null;
    usuariored: string | null;
    debaja: boolean;
  }>`SELECT id, correousuario AS correo, nombre, usuariored, fechabaja IS NOT NULL AS debaja
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(correousuario) = lower(${correo}) ORDER BY id LIMIT 1`.execute(ejecutor);
  const fila = rows[0];
  if (!fila) return null;
  return {
    id: fila.id,
    correo: fila.correo,
    nombre: fila.nombre ?? "",
    usuarioRed: fila.usuariored ?? "",
    deBaja: fila.debaja,
  };
}

/** `ExisteValor`: ¿algún usuario, activo o de baja, tiene ya ese valor en la columna? */
async function existeValor(
  trx: Trx,
  columna: "nombre" | "matricula" | "usuariored",
  valor: string,
): Promise<boolean> {
  const { rows } = await sql`SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(${sql.ref(columna)}) = lower(${valor}) LIMIT 1`.execute(trx);
  return rows.length > 0;
}

/**
 * `SiguienteMatriculaAutomatica`: el mayor n de los valores `T-AUT-<dígitos>` de matrícula y usuario de red de todas
 * las filas (también las de baja) más uno, con al menos tres dígitos (`modUsuarioRegistradoHelper.bas:372-401`). El Access
 * no distingue mayúsculas (`Like 'T-AUT-*'`, `:378-379`, y `UCase$(Left$(…)) <> PREFIJO`, `:396`), así que `^T-AUT-[0-9]+$`
 * (L3) se aplica sin distinguirlas, y ignora los sufijos de más de nueve dígitos (`Len(m_Sufijo) > 9`, `:398`: evita el
 * desbordamiento).
 */
async function siguienteMatriculaAutomatica(trx: Trx): Promise<string> {
  const { rows } = await sql<{
    maximo: number;
  }>`SELECT coalesce(max(substring(v FROM 7)::integer), 0) AS maximo
    FROM (SELECT matricula AS v FROM lanzadera_legacy.tbusuariosaplicaciones
          UNION ALL SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones) x
    WHERE v ~* '^T-AUT-[0-9]{1,9}$'`.execute(trx);
  const siguiente = (rows[0]?.maximo ?? 0) + 1;
  return `${PREFIJO_MATRICULA_AUTO}${String(siguiente).padStart(3, "0")}`;
}

/**
 * `AsegurarPermisoTecnico`: inserta el permiso técnico de la aplicación 19 (el resto de banderas a «No») o, si la fila
 * ya existe, solo pone `esusuariotecnico = 'Sí'` y únicamente si no lo estaba (idempotente: sin cambio no hay
 * escritura). Escribe con el correo guardado.
 */
async function asegurarPermisoTecnico(trx: Trx, correoGuardado: string): Promise<void> {
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
      (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
       esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos)
    VALUES (${correoGuardado}, ${ID_APLICACION_EXPEDIENTES}, 'No', 'No', 'No', 'No', 'Sí', 'No', 'No')
    ON CONFLICT (correousuario, idaplicacion) DO UPDATE SET esusuariotecnico = 'Sí'
    WHERE lanzadera_legacy.tbusuariosaplicacionespermisos.esusuariotecnico IS DISTINCT FROM 'Sí'`.execute(
    trx,
  );
}

const esChoqueDeCorreo = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === "23505" &&
  (error as { constraint?: unknown }).constraint === CLAVE_PRIMARIA_CORREO;

const consultaSchema = z.object({ correo: z.string().max(1000).default("") });

export function registrarUsuarioTecnico(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  const soloTramitadores = (request: FastifyRequest, reply: FastifyReply) => {
    if (esTramitador(identidadDe(request).perfil)) return false;
    void reply.code(403).send({ error: M.soloPerfil });
    return true;
  };

  /** `UsuarioRegistrado_BuscarPorCorreo`: lo que pregunta el formulario antes de guardar si el correo ya existe. */
  app.get(`${RUTA}/existente`, async (request, reply): Promise<RespuestaExistente | undefined> => {
    if (soloTramitadores(request, reply)) return reply;
    const consulta = consultaSchema.safeParse(request.query);
    if (!consulta.success) {
      return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    }
    const correo = consulta.data.correo.trim().toLowerCase();
    if (correo === "") return { existente: null };
    const fila = await buscarPorCorreo(db, correo);
    return { existente: fila ? { nombre: fila.nombre, usuarioRed: fila.usuarioRed } : null };
  });

  app.post(RUTA, async (request, reply) => {
    if (soloTramitadores(request, reply)) return reply;
    const identidad = identidadDe(request);
    if (identidad.suplantacion) return reply.code(403).send({ error: M.suplantando });
    const cuerpo = altaUsuarioTecnicoSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const datos = normalizarAltaTecnico(cuerpo.data);
    const auditar = (
      outcome: "success" | "failure",
      accion: string,
      estado: number,
      id?: number,
      extra: Record<string, unknown> = {},
    ) =>
      app.observability.audit({
        action: `usuario_tecnico.${accion}`,
        outcome,
        resource: { type: "usuario_lanzadera", id: id === undefined ? "nuevo" : String(id) },
        message: `Alta de usuario técnico: ${accion}`,
        details: { status_code: estado, ...extra },
      });
    const invalido = validarAltaTecnico(datos);
    if (invalido) {
      auditar("failure", "rejected", 400);
      return reply.code(400).send({ error: invalido });
    }

    // Quien registra, como lo ve el legacy: su nombre, si no su usuario de red y, si no, «desconocido».
    const registradoPor =
      identidad.nombre.trim() || identidad.usuarioRed?.trim() || REGISTRADO_POR_DESCONOCIDO;

    try {
      const resultado = await db.transaction().execute(async (trx) => {
        await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_USUARIO_TECNICO}))`.execute(
          trx,
        );
        const momento = ahora();
        let respuesta: RespuestaAltaTecnico;
        let operacion: "alta" | "permiso";

        const existente = await buscarPorCorreo(trx, datos.correo);
        if (existente) {
          if (existente.deBaja) throw new Rechazo(409, M.deBaja);
          await asegurarPermisoTecnico(trx, existente.correo);
          respuesta = { id: existente.id, creado: false, matriculaAsignada: null };
          operacion = "permiso";
        } else {
          const asignada = datos.matricula === "" ? await siguienteMatriculaAutomatica(trx) : null;
          const matricula = asignada ?? datos.matricula;
          if (await existeValor(trx, "nombre", datos.nombre)) {
            throw new Rechazo(409, M.nombreRepetido);
          }
          if (await existeValor(trx, "matricula", matricula)) {
            throw new Rechazo(409, M.matriculaRepetida);
          }
          if (await existeValor(trx, "usuariored", matricula)) {
            throw new Rechazo(409, M.usuarioRedRepetido);
          }
          // `tienequecambiarlacontrasenia` a -1: aún no tiene contraseña en la Lanzadera y debe obtener una.
          const { rows } = await sql<{
            id: number;
          }>`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
              (correousuario, nombre, usuariored, matricula, fechaalta, activado, esadministrador,
               usuarioimborrable, passwordnuncacaduca, mantenerlanzaderaabierta,
               tienequecambiarlacontrasenia, permisosasignados, paratareasprogramadas, observaciones)
            VALUES (${datos.correo}, ${datos.nombre}, ${matricula}, ${matricula},
              (${momento.toISOString()}::timestamptz AT TIME ZONE 'Europe/Madrid'), -1, 'No',
              0, 0, 0, -1, 0, 0, ${`Usuario dado de alta desde Expedientes por ${registradoPor}`})
            RETURNING id`.execute(trx);
          await asegurarPermisoTecnico(trx, datos.correo);
          respuesta = {
            id: (rows[0] as { id: number }).id,
            creado: true,
            matriculaAsignada: asignada,
          };
          operacion = "alta";
        }

        const estado = respuesta.creado ? 201 : 200;
        await trx
          .insertInto("expedientes.auditoria")
          .values({
            momento,
            actor_id: Number(identidad.usuarioId),
            sujeto_id: null,
            suplantacion_id: null,
            metodo: "POST",
            ruta: RUTA,
            ip: request.ip,
            resultado: estado,
            detalle: {
              operacion: "alta_usuario_tecnico",
              resultado: operacion,
              idUsuario: respuesta.id,
            },
          })
          .execute();
        return { estado, respuesta, operacion };
      });
      auditar("success", resultado.operacion, resultado.estado, resultado.respuesta.id, {
        matricula_asignada: resultado.respuesta.matriculaAsignada !== null,
      });
      return reply.code(resultado.estado).send(resultado.respuesta);
    } catch (error) {
      if (error instanceof Rechazo) {
        auditar("failure", "rejected", error.estado);
        return reply.code(error.estado).send({ error: error.message, ...error.extra });
      }
      if (esChoqueDeCorreo(error)) {
        // Otra aplicación dio de alta ese correo entre nuestra comprobación y el INSERT: es el camino del usuario existente.
        const ganador = await buscarPorCorreo(db, datos.correo);
        if (ganador) {
          auditar("failure", "rejected", 409);
          const existente = { nombre: ganador.nombre, usuarioRed: ganador.usuarioRed };
          return reply.code(409).send({
            error: preguntaCorreoExistente(existente.nombre, existente.usuarioRed),
            existente,
          });
        }
      }
      throw error;
    }
  });
}
