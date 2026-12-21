import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  type ClaveEditable,
  CORREO_LARGO,
  type CuerpoRac,
  claveEntidadSchema,
  cuerpoEntidadSchema,
  cuerpoRacSchema,
  esEditable,
  MAX_CORREO_RAC,
  MAX_NOMBRE_ENTIDAD,
  NOMBRE_LARGO,
  type RespuestaEmpresa,
  type RespuestaEntidad,
} from "../shared/entidades.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { TABLAS } from "./entidades.js";
import { sincronizarCabeceraPecal } from "./entidades-ficha.js";
import { errorDeConsulta } from "./expedientes.js";
import { avisarPorFamilia, type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";

/*
 * Alta, edición y baja de los catálogos (Gestor de entidades). Calca los `Registrar` y `Eliminar` de
 * classes/{Ejercito,CPV,GradoClasificacion,OrganoContratacion,OficinaPrograma,Comercial,LugarEjecucion,PECAL,RAC}
 * Operaciones.cls:
 *  - «Falta el campo X» (nombre vacío) y «Ese nombre de X ya está registrado» (sin distinguir mayúsculas,
 *    solo si el nombre cambia), con el literal de cada catálogo (X es el nombre del campo en el legacy);
 *  - la descripción vacía se guarda a NULL; el alta sale por identity y la edición y la baja, por id;
 *  - «No hay cambios que guardar» al editar sin cambios (Form_Form<X>.cls, ComandoRegistrar_Click);
 *  - la baja bloquea «N/A» («Es una opción Estructural que otras herramientas necesitan.No se puede borrar») y
 *    la fila en uso, con el mensaje de cada catálogo;
 *  - no registra el último cambio (el legacy no lo hace) y es solo para quien tiene el permiso de tramitador
 *    (`EsAdministrador`, `Form_Open` de cada formulario); en «Ver como» la escritura la rechaza el hook de la
 *    suplantación y «Actuar como» exige su confirmación.
 *
 * Defectos del legacy corregidos (docs/defectos-legacy.md): el nombre de solo espacios se rechaza (S4, se
 * recorta); «en uso» se comprueba por id en Grados, Órganos y Oficinas (el legacy lo hacía por nombre o nunca
 * bloqueaba); el mensaje del Ejército dice «Ese Ejercito» y no «Ese RAC»; un nombre con apóstrofo ya no rompe
 * la consulta de nombres repetidos; la comparación de «sin cambios» distingue mayúsculas, así que se puede
 * corregir solo la capitalización de un nombre.
 *
 * Ejército, CPV, Grados, Órganos y Oficinas no avisan a E2E ni recalculan nada al renombrarse (decisión de
 * SANEAMIENTO, S9). Comerciales, Lugares, PECAL y RAC sí, como `ResyncCatalogo`
 * (ExpedienteOperaciones.cls:696-812): al renombrarse (y, en RAC, al cambiar solo el correo, #267) PECAL recalcula
 * `cadenapecal` y `pecal` de los expedientes que lo usan (`trasRenombrar`, en la transacción de la edición, con
 * `sincronizarCabeceraPecal` de la pestaña Entidades) y los cuatro avisan a E2E por familia
 * (`NotificarCambioE2EPorFamilia`) después de confirmar y sin que un fallo del aviso deshaga lo guardado, igual
 * que el resto de escrituras. No se escribe `TbExpedientesConEntidades` (Opción B) ni el último cambio.
 * Ese recalculado cambia tambien con solo cambiar las mayúsculas del nombre (el legacy, que no lo detecta, dejaba
 * la cadena con la capitalización antigua). Lugares es `text` y no tiene el tope de 255; el correo del RAC es
 * `varchar(255)` y el legacy no valida su formato. Alta de los cuatro: por identity (L4 (1)).
 *
 * Empresas (`tbsuministradores`) tiene sus propias reglas y su propia ruta en `empresas-escritura.ts`, que reutiliza
 * de aquí `responderEscritura` (auditoría, aviso a E2E y respuesta de rechazos) y `expedientesQueUsan`.
 *
 * Concurrencia (S6, S10): el último que edita gana; la edición y la baja bloquean la fila del catálogo
 * (`FOR UPDATE`) y la baja comprueba «en uso» después de bloquearla y antes del `DELETE`, en la misma
 * transacción. El nombre repetido lo decide también el índice único sin mayúsculas: dos altas iguales a la
 * vez terminan una en 201 y la otra en 409.
 */

export const SOLO_TRAMITADORES = "Solo las personas tramitadoras pueden modificar las entidades.";
const NO_EDITABLE = "Este catálogo todavía no se puede modificar.";
export const NO_ENCONTRADO = "No se ha encontrado ese registro.";
export const SIN_CAMBIOS = "No hay cambios que guardar";
export const ID_NO_VALIDO = "Parámetros no válidos: id.";
const ESTRUCTURAL = "Es una opción Estructural que otras herramientas necesitan.No se puede borrar";

export type Trx = Transaction<Database>;

/** Una escritura rechazada: deshace la transacción y responde con este estado (503: no se puede comprobar una regla). */
export class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 404 | 409 | 503,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Catalogo = {
  /** Nombre del campo en los mensajes del legacy («Falta el campo Ejercito»). */
  etiqueta: string;
  /** Cómo nombra el legacy el campo en «Ese nombre de … ya está registrado» si no es la etiqueta (Comerciales: «comercial»). */
  enDuplicado?: string;
  /** Mensaje con el que se rechaza la baja si la fila está en uso, o `null` si no lo está. */
  enUso: (trx: Trx, id: number) => Promise<string | null>;
  /** Efectos de renombrar en otras tablas (cadenapecal…), dentro de la transacción de la edición. */
  trasRenombrar?: (trx: Trx, id: number) => Promise<void>;
  /** Tabla de relación con los expedientes: a los de este catálogo se avisa a E2E al renombrarlo. */
  avisaE2E?: Relacion;
  /** El nombre no tiene tope de 255 (columna `text`). */
  sinTopeDeNombre?: true;
  /** Solo RAC: tiene el campo `correo`. */
  correo?: true;
};

export type Relacion = { tabla: string; columna: string };
const RELACION_COMERCIALES = { tabla: "tbexpedientescomerciales", columna: "idcomercial" };
const RELACION_LUGARES = { tabla: "tbexpedienteslugaresejecucion", columna: "idlugarejecucion" };
const RELACION_PECAL = { tabla: "tbexpedientespecal", columna: "idpecal" };
const RELACION_RACS = { tabla: "tbexpedientesracs", columna: "idrac" };

/** Los expedientes que usan una fila del catálogo (`SELECT DISTINCT IDExpediente` de `ResyncCatalogo`), por id. */
export async function expedientesQueUsan(trx: Trx, r: Relacion, id: number): Promise<number[]> {
  const { rows } = await sql<{ idexpediente: number }>`
    SELECT DISTINCT idexpediente FROM ${sql.table(`expedientes_legacy.${r.tabla}`)}
    WHERE ${sql.ref(r.columna)} = ${id} ORDER BY idexpediente`.execute(trx);
  return rows.map((x) => x.idexpediente);
}

const CADENA_PECAL_LARGA =
  "Con ese nombre, la cadena de PECAL de algún expediente superaría los 255 caracteres.";

const EXPEDIENTES = sql.table("expedientes_legacy.tbexpedientes");

/** Ejército, CPV, Comerciales, Lugares, PECAL y RAC (`getExpedientesCon…`): el mensaje lleva el código de los expedientes. */
const conListaDeExpedientes =
  (mensaje: string, consulta: (id: number) => ReturnType<typeof sql<{ codexp: string }>>) =>
  async (trx: Trx, id: number) => {
    const { rows } = await consulta(id).execute(trx);
    return rows.length ? `${mensaje} \n${rows.map((r) => r.codexp).join("\n")}` : null;
  };

/** Grados, Órganos y Oficinas: basta con que un expediente la use, y se comprueba por id. */
const porId = (mensaje: string, columna: string) => async (trx: Trx, id: number) => {
  const { rows } = await sql`SELECT 1 FROM ${EXPEDIENTES}
    WHERE ${sql.ref(columna)} = ${id} LIMIT 1`.execute(trx);
  return rows.length ? mensaje : null;
};

const porRelacion = (mensaje: string, r: Relacion) =>
  conListaDeExpedientes(
    mensaje,
    (id) => sql<{ codexp: string }>`SELECT coalesce(e.codexp, '') AS codexp
      FROM ${EXPEDIENTES} e
      WHERE EXISTS (SELECT 1 FROM ${sql.table(`expedientes_legacy.${r.tabla}`)} x
        WHERE x.idexpediente = e.idexpediente AND ${sql.ref(`x.${r.columna}`)} = ${id})
      ORDER BY e.idexpediente`,
  );

const CATALOGOS: Record<ClaveEditable, Catalogo> = {
  ejercitos: {
    etiqueta: "Ejercito",
    enUso: conListaDeExpedientes(
      "Ese Ejercito forma parte de estos expedientes",
      (id) => sql<{ codexp: string }>`SELECT coalesce(codexp, '') AS codexp FROM ${EXPEDIENTES}
        WHERE idejercito = ${id} ORDER BY idexpediente`,
    ),
  },
  cpv: {
    etiqueta: "CPV",
    enUso: porRelacion("Ese CPV forma parte de estos expedientes", {
      tabla: "tbexpedientescpvs",
      columna: "idcpv",
    }),
  },
  comerciales: {
    etiqueta: "Comercial",
    enDuplicado: "comercial",
    enUso: porRelacion("Ese comercial forma parte de estos expedientes", RELACION_COMERCIALES),
    avisaE2E: RELACION_COMERCIALES,
  },
  lugares: {
    etiqueta: "LugarEjecucion",
    enUso: porRelacion("Ese Lugar de Ejecución forma parte de estos expedientes", RELACION_LUGARES),
    avisaE2E: RELACION_LUGARES,
    sinTopeDeNombre: true,
  },
  pecal: {
    etiqueta: "PECAL",
    enUso: porRelacion("Esa PECAL forma parte de estos expedientes", RELACION_PECAL),
    avisaE2E: RELACION_PECAL,
    // `ActualizarCadenaPECAL` de cada expediente afectado, en la misma transacción que el renombrado.
    trasRenombrar: async (trx, id) => {
      try {
        for (const expediente of await expedientesQueUsan(trx, RELACION_PECAL, id)) {
          await sincronizarCabeceraPecal(trx, expediente);
        }
      } catch (error) {
        // `cadenapecal` es `varchar(255)`: más largo no cabe (el legacy dejaba el renombrado hecho y la cadena vieja).
        if ((error as { code?: unknown }).code === "22001") {
          throw new Rechazo(409, CADENA_PECAL_LARGA);
        }
        throw error;
      }
    },
  },
  racs: {
    etiqueta: "RAC",
    enUso: porRelacion("Ese RAC forma parte de estos expedientes", RELACION_RACS),
    avisaE2E: RELACION_RACS,
    correo: true,
  },
  grados: {
    etiqueta: "GradoClasificacion",
    enUso: porId("Al menos un expediente usa este grado de clasificación", "idgradoclasificacion"),
  },
  organos: {
    etiqueta: "OrganoContratacion",
    enUso: porId("Al menos un expediente usa este OrganoContratacion", "idorganocontratacion"),
  },
  oficinas: {
    etiqueta: "OficinaPrograma",
    enUso: porId("Al menos un expediente usa este OficinaPrograma", "idoficinaprograma"),
  },
};

export const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

export const idSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().positive().max(2_147_483_647));

/** El texto recortado de un cuadro de texto: sin espacios (ni tabuladores ni saltos) al principio y al final. */
export const recortar = (texto: string | null | undefined) => (texto ?? "").trim();

/** Longitud en caracteres, como cuenta `varchar(255)` (un emoji cuenta uno, no dos). */
export const longitud = (texto: string) => [...texto].length;

/** Un texto que no cabe en el índice único del nombre (`lugarejecucion` es `text`: sin tope de 255, pero con el del índice). */
const noCabeEnElIndice = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "54000";
const NOMBRE_NO_CABE = "El nombre es demasiado largo para guardarse.";

export const esChoqueDeUnicidad = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";

type Contexto = { clave: ClaveEditable; catalogo: Catalogo };
type Visto = { nombre?: string };
export type Salida = {
  estado: 200 | 201 | 204;
  id: number;
  cuerpo?: RespuestaEntidad | RespuestaEmpresa;
  /** Expedientes a los que avisar a E2E (por familia) una vez confirmada la escritura. */
  avisar?: number[];
};
type Datos = { nombre: string; descripcion: string | null; correo: string | null };

export type Escritura = {
  app: FastifyInstance;
  db: Kysely<Database>;
  avisoE2E: PuertoAvisoCambioE2E;
  request: FastifyRequest;
  reply: FastifyReply;
  /** El catálogo, en el recurso de la auditoría (`entidad:<clave>[:<id>]`). */
  clave: string;
  accion: "create" | "update" | "delete";
  idPedido: number | undefined;
  /** Convierte un fallo de la base en un rechazo con el mensaje del legacy; `undefined` si no es uno. */
  rechazoDe: (error: unknown) => Promise<Rechazo | undefined>;
};

/**
 * Ejecuta la escritura, la audita y responde. Un `Rechazo` (o el fallo que `rechazoDe` convierte en uno) responde con
 * su estado y su mensaje y no deja nada escrito; cualquier otro fallo sigue siendo un error. El aviso a E2E va después
 * de confirmar y no es fatal.
 */
export async function responderEscritura(
  { app, db, avisoE2E, request, reply, clave, accion, idPedido, rechazoDe }: Escritura,
  trabajo: () => Promise<Salida>,
) {
  const auditar = (
    outcome: "success" | "failure",
    mensaje: string,
    id: number | undefined,
    extra: Record<string, unknown> = {},
  ) =>
    app.observability.audit({
      action: `entidad.${accion}`,
      outcome,
      resource: { type: "entidad", id: id === undefined ? clave : `${clave}:${id}` },
      message: mensaje,
      details: { catalogo: clave, ...extra },
    });
  try {
    const salida = await trabajo();
    auditar("success", `Entidad ${accion} done`, salida.id);
    // Como el legacy, el aviso va después de confirmar y no es fatal (`avisarPorFamilia` no lanza).
    if (salida.avisar?.length) {
      await avisarPorFamilia(db, avisoE2E, {
        expedientes: salida.avisar,
        usuario: usuarioDeAviso(identidadDe(request)),
        log: request.log,
      });
    }
    const respuesta = reply.code(salida.estado);
    return salida.cuerpo ? respuesta.send(salida.cuerpo) : respuesta.send();
  } catch (error) {
    const rechazo = error instanceof Rechazo ? error : await rechazoDe(error);
    if (!rechazo) throw error;
    auditar("failure", `Entidad ${accion} rejected`, idPedido, { status_code: rechazo.estado });
    return reply.code(rechazo.estado).send({ error: rechazo.message });
  }
}

export function registrarEntidadesEscritura(
  app: FastifyInstance,
  db: Kysely<Database>,
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  const yaRegistrado = (c: Catalogo) =>
    `Ese nombre de ${c.enDuplicado ?? c.etiqueta} ya está registrado`;

  /** Permiso y catálogo: lo que decide la ruta antes de mirar el id y el cuerpo. */
  function contexto(
    request: FastifyRequest<{ Params: { clave: string } }>,
    reply: FastifyReply,
  ): Contexto | undefined {
    if (!esTramitador(identidadDe(request).perfil)) {
      reply.code(403).send({ error: SOLO_TRAMITADORES });
      return undefined;
    }
    const clave = claveEntidadSchema.safeParse(request.params.clave);
    if (!clave.success) {
      reply.code(404).send({ error: "Catálogo desconocido." });
      return undefined;
    }
    if (!esEditable(clave.data)) {
      reply.code(404).send({ error: NO_EDITABLE });
      return undefined;
    }
    return { clave: clave.data, catalogo: CATALOGOS[clave.data] };
  }

  /** El id de la ruta (`/:id`); si no es un entero positivo responde 400. */
  function idDe(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const id = idSchema.safeParse(request.params.id);
    if (!id.success) reply.code(400).send({ error: ID_NO_VALIDO });
    return id.success ? id.data : undefined;
  }

  /** Nombre, descripción y (RAC) correo del cuerpo, ya validados y recortados; rechaza el nombre vacío o demasiado largo. */
  function datos(cuerpo: unknown, catalogo: Catalogo, visto: Visto): Datos {
    const parsed = (catalogo.correo ? cuerpoRacSchema : cuerpoEntidadSchema).safeParse(cuerpo);
    if (!parsed.success) throw new Rechazo(400, errorDeConsulta(parsed.error));
    const nombre = recortar(parsed.data.nombre);
    if (nombre === "") throw new Rechazo(409, `Falta el campo ${catalogo.etiqueta}`);
    if (!catalogo.sinTopeDeNombre && longitud(nombre) > MAX_NOMBRE_ENTIDAD) {
      throw new Rechazo(400, NOMBRE_LARGO);
    }
    const correo = catalogo.correo ? recortar((parsed.data as CuerpoRac).correo) || null : null;
    if (correo !== null && longitud(correo) > MAX_CORREO_RAC) throw new Rechazo(400, CORREO_LARGO);
    visto.nombre = nombre;
    return { nombre, descripcion: recortar(parsed.data.descripcion) || null, correo };
  }

  /** La fila tal como se responde: el RAC lleva además su correo. */
  const respuesta = (catalogo: Catalogo, id: number, d: Datos): RespuestaEntidad => ({
    id,
    nombre: d.nombre,
    descripcion: d.descripcion,
    ...(catalogo.correo && { correo: d.correo }),
  });

  /** ¿Hay otra fila con ese nombre, sin distinguir mayúsculas? (`getEjercito(p_Ejercito)` y análogas). */
  async function hayOtraConNombre(
    ejecutor: Kysely<Database> | Trx,
    clave: ClaveEditable,
    nombre: string,
    salvo?: number,
  ): Promise<boolean> {
    const t = TABLAS[clave];
    const { rows } = await sql`SELECT 1 FROM ${sql.table(`expedientes_legacy.${t.tabla}`)}
      WHERE lower(${sql.ref(t.nombre)}) = lower(${nombre})
      ${salvo === undefined ? sql`` : sql`AND ${sql.ref(t.id)} <> ${salvo}`} LIMIT 1`.execute(
      ejecutor,
    );
    return rows.length > 0;
  }

  /**
   * Ejecuta la escritura de un catálogo simple (`responderEscritura`). El choque con el índice único (dos altas o dos
   * renombrados iguales a la vez, que la comprobación previa no ve) responde con el mensaje del legacy; un nombre
   * que no cabe en el índice, con el suyo.
   */
  function manejar(
    request: FastifyRequest,
    reply: FastifyReply,
    { clave, catalogo }: Contexto,
    accion: "create" | "update" | "delete",
    idPedido: number | undefined,
    trabajo: (visto: Visto) => Promise<Salida>,
  ) {
    const visto: Visto = {};
    return responderEscritura(
      {
        app,
        db,
        avisoE2E,
        request,
        reply,
        clave,
        accion,
        idPedido,
        rechazoDe: async (error) => {
          if (visto.nombre === undefined) return undefined;
          if (noCabeEnElIndice(error)) return new Rechazo(400, NOMBRE_NO_CABE);
          if (
            esChoqueDeUnicidad(error) &&
            (await hayOtraConNombre(db, clave, visto.nombre, idPedido))
          ) {
            return new Rechazo(409, yaRegistrado(catalogo));
          }
          return undefined;
        },
      },
      () => trabajo(visto),
    );
  }

  app.post<{ Params: { clave: string } }>("/api/entidades/:clave", async (request, reply) => {
    const ctx = contexto(request, reply);
    if (!ctx) return reply;
    const t = TABLAS[ctx.clave];
    return manejar(request, reply, ctx, "create", undefined, async (visto) => {
      const d = datos(request.body, ctx.catalogo, visto);
      const fila = await db.transaction().execute(async (trx) => {
        if (await hayOtraConNombre(trx, ctx.clave, d.nombre)) {
          throw new Rechazo(409, yaRegistrado(ctx.catalogo));
        }
        const conCorreo = ctx.catalogo.correo === true;
        const { rows } = await sql<{ id: number }>`
          INSERT INTO ${sql.table(`expedientes_legacy.${t.tabla}`)}
            (${sql.ref(t.nombre)}, ${conCorreo ? sql`correo, ` : sql``}descripcion)
          VALUES (${d.nombre}, ${conCorreo ? sql`${d.correo}, ` : sql``}${d.descripcion})
          RETURNING ${sql.ref(t.id)} AS id`.execute(trx);
        return (rows[0] as { id: number }).id;
      });
      return { estado: 201, id: fila, cuerpo: respuesta(ctx.catalogo, fila, d) };
    });
  });

  app.put<{ Params: { clave: string; id: string } }>(
    "/api/entidades/:clave/:id",
    async (request, reply) => {
      const ctx = contexto(request, reply);
      if (!ctx) return reply;
      const id = idDe(request, reply);
      if (id === undefined) return reply;
      const t = TABLAS[ctx.clave];
      return manejar(request, reply, ctx, "update", id, async (visto) => {
        const d = datos(request.body, ctx.catalogo, visto);
        const { catalogo } = ctx;
        const avisar = await db.transaction().execute(async (trx) => {
          // La edición se serializa por la fila del catálogo; el último que escribe gana.
          const { rows } = await sql<{
            nombre: string;
            descripcion: string | null;
            correo: string | null;
          }>`SELECT ${sql.ref(t.nombre)} AS nombre, descripcion, ${catalogo.correo ? sql.ref("correo") : sql`NULL`} AS correo
            FROM ${sql.table(`expedientes_legacy.${t.tabla}`)}
            WHERE ${sql.ref(t.id)} = ${id} FOR UPDATE`.execute(trx);
          const actual = rows[0];
          if (!actual) throw new Rechazo(404, NO_ENCONTRADO);
          const renombra = d.nombre !== actual.nombre;
          const cambiaCorreo = catalogo.correo === true && d.correo !== actual.correo;
          if (!renombra && !cambiaCorreo && d.descripcion === actual.descripcion) {
            throw new Rechazo(409, SIN_CAMBIOS);
          }
          if (renombra && (await hayOtraConNombre(trx, ctx.clave, d.nombre, id))) {
            throw new Rechazo(409, yaRegistrado(catalogo));
          }
          await sql`UPDATE ${sql.table(`expedientes_legacy.${t.tabla}`)}
            SET ${sql.ref(t.nombre)} = ${d.nombre}, ${catalogo.correo ? sql`correo = ${d.correo}, ` : sql``}descripcion = ${d.descripcion}
            WHERE ${sql.ref(t.id)} = ${id}`.execute(trx);
          if (!renombra && !cambiaCorreo) return [];
          await catalogo.trasRenombrar?.(trx, id);
          return catalogo.avisaE2E ? await expedientesQueUsan(trx, catalogo.avisaE2E, id) : [];
        });
        return { estado: 200, id, cuerpo: respuesta(catalogo, id, d), avisar };
      });
    },
  );

  app.delete<{ Params: { clave: string; id: string } }>(
    "/api/entidades/:clave/:id",
    async (request, reply) => {
      const ctx = contexto(request, reply);
      if (!ctx) return reply;
      const id = idDe(request, reply);
      if (id === undefined) return reply;
      const t = TABLAS[ctx.clave];
      return manejar(request, reply, ctx, "delete", id, async () => {
        await db.transaction().execute(async (trx) => {
          // Se bloquea la fila antes de comprobar «en uso» y se borra en la misma transacción (S10).
          const { rows } = await sql<{ nombre: string }>`
            SELECT ${sql.ref(t.nombre)} AS nombre
            FROM ${sql.table(`expedientes_legacy.${t.tabla}`)}
            WHERE ${sql.ref(t.id)} = ${id} FOR UPDATE`.execute(trx);
          const fila = rows[0];
          if (!fila) throw new Rechazo(404, NO_ENCONTRADO);
          // `.Ejercito = "N/A"` del legacy compara sin distinguir mayúsculas.
          if (fila.nombre.toLowerCase() === "n/a") throw new Rechazo(409, ESTRUCTURAL);
          const uso = await ctx.catalogo.enUso(trx, id);
          if (uso) throw new Rechazo(409, uso);
          await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t.tabla}`)}
            WHERE ${sql.ref(t.id)} = ${id}`.execute(trx);
        });
        return { estado: 204, id };
      });
    },
  );
}
