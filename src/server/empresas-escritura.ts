import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql } from "kysely";
import {
  CAMPOS_EMPRESA_CON_TOPE,
  type CuerpoEmpresa,
  cuerpoEmpresaSchema,
  MAX_TEXTO_EMPRESA,
  type RespuestaEmpresa,
  textoLargoEmpresa,
} from "../shared/entidades.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import {
  esChoqueDeUnicidad,
  expedientesQueUsan,
  ID_NO_VALIDO,
  identidadDe,
  idSchema,
  longitud,
  NO_ENCONTRADO,
  Rechazo,
  recortar,
  responderEscritura,
  SIN_CAMBIOS,
  SOLO_TRAMITADORES,
  type Trx,
} from "./entidades-escritura.js";
import { errorDeConsulta } from "./expedientes.js";
import { actualizarJuridicaExpDe, bloquearExpedientes } from "./juridica-nc.js";
import type { PuertoAvisoCambioE2E } from "./notificar-e2e.js";

/*
 * Alta, edición y baja de las empresas (`tbsuministradores`, Gestor de entidades). Calca el legacy
 * (classes/SuministradorOperaciones.cls y forms/Form_FormSuministrador.cls, `Registrar` y `Eliminar`):
 *  - «Falta el campo Nombre» y «Falta el campo CIF» (:31-38; el legacy no recorta, la web sí, S4);
 *  - «Ese CIF de Suministrador ya está registrado» (:43-58) y «Ese Nemotécnico de Suministrador ya está
 *    registrado» (:60-78), sin distinguir mayúsculas (`getSuministrador`, constructor.bas:5226) y solo si el campo
 *    cambia; un nemotécnico vacío no se comprueba (en el legacy `getSuministrador` con todo vacío devuelve nada),
 *    así que varias empresas pueden no tenerlo;
 *  - TramitadoraHPS distinto de «Sí» y «No» se guarda como «No» (:39-41);
 *  - los campos vacíos se guardan a NULL (:96-156); el formulario solo tiene nombre, CIF, nemotécnico, dirección,
 *    código postal, ciudad y TramitadoraHPS (Form_FormSuministrador.cls:65-73): el alta deja la descripción y el
 *    consorcio propio vacíos y la edición los respeta;
 *  - «No hay cambios que guardar» al editar sin cambios en esos siete campos (Form_FormSuministrador.cls:103-148);
 *  - no hay «N/A» estructural en las empresas (el legacy no lo comprueba) ni último cambio;
 *  - solo para quien tiene el permiso de tramitador (`EsAdministrador`, Form_FormSuministrador.cls:218); en «Ver como»
 *    la escritura la rechaza el hook de la suplantación.
 *
 * Nemotécnico (L11): sin índice único, el alta y la edición toman `pg_advisory_xact_lock` antes de comprobarlo (web contra
 * web; contra el Access la carrera sigue, y el índice único es una decisión de DDL del propietario).
 *
 * Renombrar (nombre o nemotécnico, :85-90 y :163-172) lanza `ResyncCatalogo("suministrador")`, que para esta familia
 * solo avisa a E2E por familia de los expedientes que la usan (ExpedienteOperaciones.cls:736 y :797-803; la web no
 * mantiene la caché `tbexpedientesconentidades`, Opción B): el aviso va después de confirmar y no es fatal. Un cambio
 * solo de mayúsculas también avisa (L7). Además, el nombre y el nemotécnico forman la CadenaContratistas de los expedientes
 * donde la empresa es contratista principal: `SincronizarDerivados` → `Registrar` reescribe entonces
 * `TbNoConformidades.JuridicaExp` (NC-1, juridica-nc.ts), aquí en la misma transacción que la empresa.
 *
 * Baja. Defecto del legacy corregido (docs/defectos-legacy.md): el legacy solo mira `tbexpedientessuministradores`
 * (:203-210) y borrar una empresa en uso por HPS dejaba usuarios apuntando a una empresa que no existe; la web
 * cuenta las filas en TODAS las aplicaciones (L4 (2), L9; en Expedientes, vínculos y `tbjuridicas`, L11) en la MISMA transacción que el `DELETE` y después de
 * bloquear la fila con `SELECT … FOR UPDATE` (S10), de modo que nadie la enlaza entre la comprobación y el borrado.
 * Las claves ajenas de esas tablas (`NO ACTION`) son la defensa en profundidad; la de `tbexpedientessuministradores`
 * es en cascada y por eso la comprobación va antes. No se cuenta `agedys_legacy.tbsuministradoressap` (es el proveedor
 * SAP, otro dominio) ni Condor (L6). Si falta una de las tablas o el rol de la web no puede leerla, la baja se rechaza
 * (falla cerrado) y se registra un ERROR.
 */

type Aplicacion = "Expedientes" | "HPS" | "Solicitudes HPS" | "Gestión de Riesgos";

/** Dónde se guarda el id de una empresa en cada aplicación (L4 (2)): la tabla y sus columnas de empresa. */
const USOS: readonly { aplicacion: Aplicacion; tabla: string; columnas: readonly string[] }[] = [
  {
    aplicacion: "Expedientes",
    tabla: "expedientes_legacy.tbexpedientessuministradores",
    columnas: ["idsuministrador"],
  },
  // Las personas jurídicas también guardan el id de empresa (L11); se suman al grupo «Expedientes».
  {
    aplicacion: "Expedientes",
    tabla: "expedientes_legacy.tbjuridicas",
    columnas: ["idsuministrador"],
  },
  {
    aplicacion: "HPS",
    tabla: "hpst_legacy.tbusuarios",
    columnas: ["idempresausuario", "idempresahps"],
  },
  {
    aplicacion: "HPS",
    tabla: "hpst_legacy.tbusuarioshistoricos",
    columnas: ["idempresausuario", "idempresahps"],
  },
  { aplicacion: "HPS", tabla: "hpst_legacy.tbusuariossica", columnas: ["idempresatramitadora"] },
  {
    aplicacion: "HPS",
    tabla: "hpst_legacy.tbusuariossubcontratas",
    columnas: ["idempresausuario", "idempresatramitadora"],
  },
  {
    aplicacion: "Solicitudes HPS",
    tabla: "solicitudes_hps_legacy.tbsolicitudes",
    columnas: ["idempresausuario", "idempresatramitadora"],
  },
  {
    aplicacion: "Gestión de Riesgos",
    tabla: "gestion_riesgos_legacy.tbproyectosedicionessuministradores",
    columnas: ["idsuministrador"],
  },
];

const EMPRESAS = sql.table("expedientes_legacy.tbsuministradores");
/** Serializa las comprobaciones del nemotécnico (L11): no hay índice único, y sin esto dos altas iguales a la vez pasarían las dos. */
const BLOQUEO_NEMOTECNICO = sql`SELECT pg_advisory_xact_lock(hashtext('expedientes_legacy.tbsuministradores.nemotecnico'))`;
const RELACION_EXPEDIENTES = { tabla: "tbexpedientessuministradores", columna: "idsuministrador" };

const filas = (n: number) => `${n} ${n === 1 ? "fila" : "filas"}`;

/** «en Expedientes (3 filas), en HPS (2 filas) y en Solicitudes HPS (1 fila)». */
const enumerar = (usos: { aplicacion: string; n: number }[]) => {
  const partes = usos.map((u) => `en ${u.aplicacion} (${filas(u.n)})`);
  const ultima = partes.pop() as string;
  return partes.length ? `${partes.join(", ")} y ${ultima}` : ultima;
};

/** El rechazo de la baja de una empresa en uso: qué aplicaciones la usan y cuántas filas. */
export const mensajeEnUso = (usos: { aplicacion: string; n: number }[]) =>
  `Esta empresa está en uso y no se puede eliminar: se usa ${enumerar(usos)}.`;

const NO_COMPROBABLE = (aplicacion: string) =>
  `No se ha podido comprobar si la empresa se usa en ${aplicacion}. No se ha eliminado nada; inténtelo más tarde o avise al administrador.`;

/** Valores del formulario ya normalizados: lo que se compara y se guarda (`null` = vacío). */
type Datos = {
  nombre: string;
  cif: string;
  nemotecnico: string | null;
  direccion: string | null;
  cp: string | null;
  ciudad: string | null;
  tramitadoraHps: "Sí" | "No";
};

type FilaEmpresa = {
  id: number;
  nombre: string | null;
  cif: string;
  nemotecnico: string | null;
  direccion: string | null;
  cp: string | null;
  ciudad: string | null;
  tramitadoraHps: string | null;
  descripcion: string | null;
};

const vacioANull = (texto: string | null | undefined) => recortar(texto) || null;

/** Lo que el formulario manda, validado y recortado; rechaza lo que el legacy rechaza (nombre o CIF vacíos) y lo que no cabe en la columna. */
function datos(cuerpo: unknown): Datos {
  const parsed = cuerpoEmpresaSchema.safeParse(cuerpo);
  if (!parsed.success) throw new Rechazo(400, errorDeConsulta(parsed.error));
  const c: CuerpoEmpresa = parsed.data;
  const nombre = recortar(c.nombre);
  if (nombre === "") throw new Rechazo(409, "Falta el campo Nombre");
  const cif = recortar(c.cif);
  if (cif === "") throw new Rechazo(409, "Falta el campo CIF");
  const d: Datos = {
    nombre,
    cif,
    nemotecnico: vacioANull(c.nemotecnico),
    direccion: vacioANull(c.direccion),
    cp: vacioANull(c.cp),
    ciudad: vacioANull(c.ciudad),
    // `.TramitadoraHPS <> "Sí" And <> "No"` → «No» (sin distinguir mayúsculas, como Jet).
    tramitadoraHps: (c.tramitadoraHps ?? "").toLowerCase() === "sí" ? "Sí" : "No",
  };
  for (const campo of Object.keys(
    CAMPOS_EMPRESA_CON_TOPE,
  ) as (keyof typeof CAMPOS_EMPRESA_CON_TOPE)[]) {
    const valor = d[campo];
    if (valor !== null && longitud(valor) > MAX_TEXTO_EMPRESA) {
      throw new Rechazo(400, textoLargoEmpresa(campo));
    }
  }
  return d;
}

const respuesta = (id: number, d: Datos, descripcion: string | null): RespuestaEmpresa => ({
  id,
  ...d,
  descripcion,
});

const CIF_REPETIDO = "Ese CIF de Suministrador ya está registrado";
const NEMOTECNICO_REPETIDO = "Ese Nemotécnico de Suministrador ya está registrado";

export function registrarEmpresasEscritura(
  app: FastifyInstance,
  db: Kysely<Database>,
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  /** Solo tramitadores. Responde 403 y devuelve `false` si no lo es. */
  function permitido(request: FastifyRequest, reply: FastifyReply): boolean {
    if (esTramitador(identidadDe(request).perfil)) return true;
    reply.code(403).send({ error: SOLO_TRAMITADORES });
    return false;
  }

  function idDe(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const id = idSchema.safeParse(request.params.id);
    if (!id.success) reply.code(400).send({ error: ID_NO_VALIDO });
    return id.success ? id.data : undefined;
  }

  /** ¿Hay otra empresa con ese valor en `columna`, sin distinguir mayúsculas? (`getSuministrador(p_CIF)` y `(p_Nemotecnico)`). */
  async function hayOtra(
    ejecutor: Kysely<Database> | Trx,
    columna: "cif" | "nemotecnico",
    valor: string,
    salvo?: number,
  ): Promise<boolean> {
    const { rows } = await sql`SELECT 1 FROM ${EMPRESAS}
      WHERE lower(${sql.ref(columna)}) = lower(${valor})
      ${salvo === undefined ? sql`` : sql`AND idsuministrador <> ${salvo}`} LIMIT 1`.execute(
      ejecutor,
    );
    return rows.length > 0;
  }

  /** El choque con el índice único del CIF (dos altas iguales a la vez, que la comprobación previa no ve). */
  const escritura = (
    request: FastifyRequest,
    reply: FastifyReply,
    accion: "create" | "update" | "delete",
    idPedido: number | undefined,
    trabajo: Parameters<typeof responderEscritura>[1],
  ) =>
    responderEscritura(
      {
        app,
        db,
        avisoE2E,
        request,
        reply,
        clave: "empresas",
        accion,
        idPedido,
        rechazoDe: async (error) =>
          esChoqueDeUnicidad(error) &&
          String((error as { constraint?: unknown }).constraint).startsWith("tbsuministradores_cif")
            ? new Rechazo(409, CIF_REPETIDO)
            : undefined,
      },
      trabajo,
    );

  app.post("/api/entidades/empresas", async (request, reply) => {
    if (!permitido(request, reply)) return reply;
    return escritura(request, reply, "create", undefined, async () => {
      const d = datos(request.body);
      const id = await db.transaction().execute(async (trx) => {
        if (await hayOtra(trx, "cif", d.cif)) throw new Rechazo(409, CIF_REPETIDO);
        if (d.nemotecnico !== null) await BLOQUEO_NEMOTECNICO.execute(trx);
        if (d.nemotecnico !== null && (await hayOtra(trx, "nemotecnico", d.nemotecnico))) {
          throw new Rechazo(409, NEMOTECNICO_REPETIDO);
        }
        // Como el `AltaConID` del legacy: solo los campos del formulario; descripción y consorcio propio quedan vacíos.
        const { rows } = await sql<{ id: number }>`
          INSERT INTO ${EMPRESAS} (nombre, cif, tramitadorahps, nemotecnico, direccion, cp, ciudad)
          VALUES (${d.nombre}, ${d.cif}, ${d.tramitadoraHps}, ${d.nemotecnico}, ${d.direccion}, ${d.cp}, ${d.ciudad})
          RETURNING idsuministrador AS id`.execute(trx);
        return (rows[0] as { id: number }).id;
      });
      return { estado: 201, id, cuerpo: respuesta(id, d, null) };
    });
  });

  app.put<{ Params: { id: string } }>("/api/entidades/empresas/:id", async (request, reply) => {
    if (!permitido(request, reply)) return reply;
    const id = idDe(request, reply);
    if (id === undefined) return reply;
    return escritura(request, reply, "update", id, async () => {
      const d = datos(request.body);
      const { avisar, descripcion, filasNc } = await db.transaction().execute(async (trx) => {
        // Orden de bloqueos como las escrituras de empresas de un expediente: primero los expedientes que usan la
        // empresa (en orden de id) y después la empresa; al revés se interbloquea (40P01) con quien coloca esta
        // empresa en un expediente que ya la usa. Solo hace falta si cambia el nombre o el nemotécnico.
        const previa = await sql<{ nombre: string | null; nemotecnico: string | null }>`
          SELECT nombre, nemotecnico FROM ${EMPRESAS} WHERE idsuministrador = ${id}`.execute(trx);
        const cambiaTexto = (
          v: { nombre: string | null; nemotecnico: string | null } | undefined,
        ) =>
          v !== undefined &&
          ((d.nombre ?? "") !== (v.nombre ?? "") ||
            (d.nemotecnico ?? "") !== (v.nemotecnico ?? ""));
        const bloqueados = cambiaTexto(previa.rows[0])
          ? await expedientesQueUsan(trx, RELACION_EXPEDIENTES, id)
          : [];
        await bloquearExpedientes(trx, bloqueados);
        // La edición se serializa por la fila de la empresa; el último que escribe gana.
        const { rows } = await sql<FilaEmpresa>`
          SELECT idsuministrador AS id, nombre, cif, nemotecnico, direccion, cp, ciudad,
                 tramitadorahps AS "tramitadoraHps", descripcion
          FROM ${EMPRESAS} WHERE idsuministrador = ${id} FOR UPDATE`.execute(trx);
        const actual = rows[0];
        if (!actual) throw new Rechazo(404, NO_ENCONTRADO);
        const cambia = (nuevo: string | null, viejo: string | null) =>
          (nuevo ?? "") !== (viejo ?? "");
        const renombra =
          cambia(d.nombre, actual.nombre) || cambia(d.nemotecnico, actual.nemotecnico);
        const cambiaCif = cambia(d.cif, actual.cif);
        if (
          !renombra &&
          !cambiaCif &&
          !cambia(d.direccion, actual.direccion) &&
          !cambia(d.cp, actual.cp) &&
          !cambia(d.ciudad, actual.ciudad) &&
          !cambia(d.tramitadoraHps, actual.tramitadoraHps)
        ) {
          throw new Rechazo(409, SIN_CAMBIOS);
        }
        if (cambiaCif && (await hayOtra(trx, "cif", d.cif, id))) {
          throw new Rechazo(409, CIF_REPETIDO);
        }
        const comprueba = d.nemotecnico !== null && cambia(d.nemotecnico, actual.nemotecnico);
        if (comprueba) await BLOQUEO_NEMOTECNICO.execute(trx);
        if (
          d.nemotecnico !== null &&
          comprueba &&
          (await hayOtra(trx, "nemotecnico", d.nemotecnico, id))
        ) {
          throw new Rechazo(409, NEMOTECNICO_REPETIDO);
        }
        // `rcdDatos.Edit`: solo los campos del formulario; la descripción y el consorcio propio se respetan.
        await sql`UPDATE ${EMPRESAS}
          SET nombre = ${d.nombre}, cif = ${d.cif}, tramitadorahps = ${d.tramitadoraHps},
              nemotecnico = ${d.nemotecnico}, direccion = ${d.direccion}, cp = ${d.cp}, ciudad = ${d.ciudad}
          WHERE idsuministrador = ${id}`.execute(trx);
        // `ResyncCatalogo("suministrador")` solo se lanza si cambia el nombre o el nemotécnico.
        const avisar = renombra ? await expedientesQueUsan(trx, RELACION_EXPEDIENTES, id) : [];
        // Los que se añadieron mientras se esperaba la empresa, antes de recalcular (en orden de id).
        await bloquearExpedientes(
          trx,
          avisar.filter((e) => !bloqueados.includes(e)),
        );
        const filasNc = await actualizarJuridicaExpDe(trx, avisar);
        return { avisar, descripcion: actual.descripcion, filasNc };
      });
      if (filasNc > 0) {
        app.observability.audit({
          action: "expediente.juridicaexp.update",
          outcome: "success",
          resource: { type: "entidad", id: `empresas:${id}` },
          message: "JuridicaExp of the non-conformities updated after renaming an empresa",
          details: { filas: filasNc, expedientes: avisar.length },
        });
      }
      return { estado: 200, id, cuerpo: respuesta(id, d, descripcion), avisar };
    });
  });

  /**
   * Cuántas filas de cada aplicación usan la empresa (`SELECT count(*)` por tabla, solo lectura). Si una tabla falta o
   * no se puede leer, rechaza la baja con 503 y deja un ERROR: borrar sin poder comprobarlo dejaría datos de otra
   * aplicación apuntando a una empresa que no existe.
   */
  async function usosDe(request: FastifyRequest, trx: Trx, id: number) {
    const porAplicacion = new Map<Aplicacion, number>();
    for (const uso of USOS) {
      try {
        const { rows } = await sql<{ n: number }>`
          SELECT count(*)::int AS n FROM ${sql.table(uso.tabla)}
          WHERE ${sql.join(
            uso.columnas.map((c) => sql`${sql.ref(c)} = ${id}`),
            sql` OR `,
          )}`.execute(trx);
        const n = rows[0]?.n ?? 0;
        if (n > 0) porAplicacion.set(uso.aplicacion, (porAplicacion.get(uso.aplicacion) ?? 0) + n);
      } catch (error) {
        request.log.error(
          {
            event_code: "empresa.baja.uso_no_comprobable",
            tabla: uso.tabla,
            aplicacion: uso.aplicacion,
            err: error,
          },
          "No se pudo comprobar si la empresa se usa: baja rechazada",
        );
        throw new Rechazo(503, NO_COMPROBABLE(uso.aplicacion));
      }
    }
    return [...porAplicacion].map(([aplicacion, n]) => ({ aplicacion, n }));
  }

  app.delete<{ Params: { id: string } }>("/api/entidades/empresas/:id", async (request, reply) => {
    if (!permitido(request, reply)) return reply;
    const id = idDe(request, reply);
    if (id === undefined) return reply;
    return escritura(request, reply, "delete", id, async () => {
      await db.transaction().execute(async (trx) => {
        // Se bloquea la fila antes de contar y se borra en la misma transacción (S10).
        const { rows } = await sql`SELECT 1 FROM ${EMPRESAS}
          WHERE idsuministrador = ${id} FOR UPDATE`.execute(trx);
        if (rows.length === 0) throw new Rechazo(404, NO_ENCONTRADO);
        const usos = await usosDe(request, trx, id);
        if (usos.length > 0) throw new Rechazo(409, mensajeEnUso(usos));
        await sql`DELETE FROM ${EMPRESAS} WHERE idsuministrador = ${id}`.execute(trx);
      });
      return { estado: 204, id };
    });
  });
}
