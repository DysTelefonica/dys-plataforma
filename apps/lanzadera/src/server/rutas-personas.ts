import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply } from "fastify";
import { sql } from "kysely";
import { z } from "zod";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import {
  altaPersonaSchema,
  cambioDatosSchema,
  cambioPermisosSchema,
  contrasenaValida,
  type DatosEditables,
  type EdicionPersona,
  MENSAJE_CONTRASENA,
  MENSAJE_CORREO,
  MENSAJE_ENLACE,
  MENSAJE_NOMBRE,
  MENSAJE_PERMISOS,
  MENSAJE_SIN_MARCAR,
  normalizarDatos,
  type OpcionesAlta,
  type PermisosPersona,
  type PersonaRegistrada,
  quitarPermisosSchema,
  validarDatos,
} from "../shared/personas.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import { anotarAdministracion } from "./auditoria-administracion.js";
import {
  type AuthDeps,
  type BloqueoPorDireccion,
  demasiadosIntentos,
  type LimiteIp,
} from "./auth.js";
import {
  bloquearEdiciones,
  camposRepetidos,
  candidatosResponsable,
  datosDeFila,
  editarPersona,
  filaDe,
  rechazoDeCampos,
  resolverResponsable,
} from "./edicion-personas.js";
import {
  anotarFalloDelEnlace,
  type ConfigEnlaceCorreo,
  enviarEnlacePorCorreo,
} from "./enlace-correo.js";
import { crearEnlace, entregaDelEnlace, usarEnlace } from "./enlaces.js";
import { esSi, filaActiva, personaLegacyDe } from "./permisos-legacy.js";
import {
  ADMINISTRADORA,
  CORREO_REPETIDO,
  correoParaPermisos,
  escribirPermisos,
  Rechazo,
  valoresPorAplicacion,
} from "./permisos-personas.js";
import { insertarPersonaLegacy } from "./seed-datos.js";
import { requerirAdmin } from "./suplantacion.js";

const YA_TENIA_PERMISOS =
  "Esa persona ya tiene permisos guardados en Access: regístrela sin permisos y revíselos después.";
const SUPLANTANDO =
  "No se puede registrar a una persona, crear enlaces ni modificar datos mientras se ve o se actúa como otra persona.";
const OTRA_ADMINISTRADORA =
  "No se puede crear un enlace para otra persona administradora: se hace con la orden enlace-admin en la propia máquina.";
const ADMINISTRADORA_SIN_CORREO =
  "A una persona administradora no se le envía un enlace por correo: se hace con la orden enlace-admin en la propia máquina.";
const LIMITE_ENLACES_CORREO =
  "Ya se han enviado tres enlaces por correo a esa persona en la última hora. Espere antes de enviar otro.";
const NO_ENVIADO =
  "No se ha enviado el enlace por correo ni se ha creado ninguno nuevo: el anterior, si lo había, sigue valiendo. Inténtelo más tarde.";
const NO_ACTIVA_ENLACE = "Esa persona no está activa: no se le puede dar un enlace.";
const YA_REGISTRADA = "Esa persona ya está registrada en la Lanzadera.";
const YA_EN_LEGACY_CON_DATOS =
  "Esa persona ya tiene datos en la Lanzadera de Access, y no se sustituyen al registrarla. Indique solo el correo, el nombre y los permisos, y modifique los demás datos después.";
const SIN_DATOS: DatosEditables = {
  nombre: null,
  matricula: null,
  usuarioRed: null,
  telefono: null,
  movil: null,
  responsable: null,
  administrador: false,
  activado: true,
};
const CAMPOS_OPCIONALES = ["matricula", "usuarioRed", "telefono", "movil", "responsable"] as const;
const NO_ACTIVA =
  "Esa persona figura en Access, pero no está activa (de baja, bloqueada o sin activar): no se registra de nuevo ni se reactiva desde aquí.";

function mensajeDeAlta(error: z.ZodError): string {
  const campos = new Set(error.issues.map((i) => i.path[0]));
  return [
    campos.has("correo") && MENSAJE_CORREO,
    campos.has("nombre") && MENSAJE_NOMBRE,
    campos.has("permisos") && MENSAJE_PERMISOS,
  ]
    .filter(Boolean)
    .join(" ");
}

const idsSchema = z.object({
  id: z.coerce.number().int().positive(),
  idAplicacion: z.coerce.number().int().positive(),
});
const APLICACION_DESCONOCIDA = "La aplicación no existe en el catálogo.";
const idsConocidos = new Set(APLICACIONES_LEGACY.map((a) => a.idaplicacion));

const accesoSchema = z.object({ token: z.string().min(1).max(512), password: z.unknown() });

const FICHA_OCUPADA =
  "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.";

function rechazar(reply: FastifyReply, error: unknown) {
  if (error instanceof Rechazo) {
    return reply.code(error.estado).send({ ...error.extra, error: error.message });
  }
  // La base ha agotado la espera de un bloqueo (`lock_timeout`): la transacción se ha deshecho entera.
  if ((error as { code?: string } | null)?.code === "55P03") {
    return reply.code(503).send({ error: FICHA_OCUPADA });
  }
  throw error;
}

/** Las aplicaciones del catálogo en las que se pueden dar permisos, con su `idaplicacion` del legacy. */
async function catalogoDePermisos(db: AuthDeps["db"]) {
  const catalogo = await db
    .selectFrom("aplicaciones")
    .select(["clave", "nombre"])
    .orderBy("id")
    .execute();
  const idDe = new Map(APLICACIONES_LEGACY.map((a) => [a.clave, a.idaplicacion]));
  return catalogo.flatMap((a) => {
    const idAplicacion = idDe.get(a.clave);
    return idAplicacion === undefined ? [] : [{ idAplicacion, ...a }];
  });
}

export function registrarPersonas(
  app: FastifyInstance,
  deps: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
  enlaceCorreo?: ConfigEnlaceCorreo,
): void {
  const { db, ahora } = deps;

  /** Exige una persona administradora real, sin suplantación en curso. */
  async function requerirAdminSinSuplantar(
    request: Parameters<typeof requerirAdmin>[1],
    reply: FastifyReply,
  ) {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return null;
    if (identidad.suplantacion) {
      await reply.code(403).send({ error: SUPLANTANDO });
      return null;
    }
    return identidad;
  }

  app.post("/api/admin/personas", async (request, reply) => {
    const identidad = await requerirAdminSinSuplantar(request, reply);
    if (!identidad) return;
    const entrada = altaPersonaSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: mensajeDeAlta(entrada.error) });
    const { correo, nombre, permisos = [] } = entrada.data;
    if (permisos.some((a) => !idsConocidos.has(a.idAplicacion))) {
      return reply.code(400).send({ error: MENSAJE_PERMISOS });
    }
    // Los datos opcionales siguen las mismas reglas que al modificarlos; aquí no hay nada guardado con lo que compararlos.
    const datos = normalizarDatos({
      nombre,
      matricula: entrada.data.matricula ?? null,
      usuarioRed: entrada.data.usuarioRed ?? null,
      telefono: entrada.data.telefono ?? null,
      movil: entrada.data.movil ?? null,
      responsable: entrada.data.responsable ?? null,
      administrador: false,
      activado: true,
    });
    const invalidos = validarDatos(datos, SIN_DATOS);
    // El nombre ya lo ha revisado el esquema, con su mensaje de siempre.
    delete invalidos.nombre;
    if (Object.keys(invalidos).length > 0) {
      return reply.code(400).send({ error: Object.values(invalidos).join(" "), campos: invalidos });
    }
    const dados = CAMPOS_OPCIONALES.filter((c) => datos[c] !== null);
    const momento = ahora();
    // Nadie conoce esta contraseña: la persona elegirá la suya con el enlace.
    const inutilizable = await hash(randomBytes(32).toString("base64url"));

    try {
      const id = await db.transaction().execute(async (trx) => {
        // El mismo bloqueo que las ediciones de datos, para que ninguna se cruce con un alta.
        await bloquearEdiciones(trx);
        // Serializa los altas del mismo correo: la segunda ve lo que dejó la primera.
        await sql`SELECT pg_advisory_xact_lock(hashtext(${`alta-persona:${correo}`}))`.execute(trx);
        const { rows } = await sql<{
          correousuario: string;
          activado: number;
          fechabaja: Date | null;
          fechabloqueo: Date | null;
          esadministrador: string | null;
        }>`SELECT correousuario, activado, fechabaja, fechabloqueo, esadministrador FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(trx);
        if (rows.length > 1) throw new Rechazo(409, CORREO_REPETIDO);
        const fila = rows[0];
        if (fila && !filaActiva(fila)) throw new Rechazo(409, NO_ACTIVA);
        const cuenta = await trx
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", correo)
          .executeTakeFirst();
        if (cuenta) throw new Rechazo(409, YA_REGISTRADA);

        if (permisos.length > 0 && fila && esSi(fila.esadministrador)) {
          throw new Rechazo(409, ADMINISTRADORA);
        }

        if (fila && dados.length > 0) throw new Rechazo(409, YA_EN_LEGACY_CON_DATOS);
        if (!fila) {
          // Como al modificar: la matrícula y el usuario de red no se repiten; el nombre no tiene esa regla al registrar.
          const repetidos = await camposRepetidos(
            trx,
            correo,
            { ...datos, nombre: null },
            () => true,
          );
          if (Object.keys(repetidos).length > 0) throw rechazoDeCampos(409, repetidos);
          await resolverResponsable(trx, correo, datos, { responsable: null, usuarioRed: null });
          await insertarPersonaLegacy(trx, {
            correo,
            nombre,
            esAdministrador: false,
            permisosAsignados: 0,
            fechaAlta: momento,
            datos,
          });
        }
        const { id } = await trx
          .insertInto("usuarios")
          .values({ email: correo, nombre, cargo: "", password_hash: inutilizable })
          .returning("id")
          .executeTakeFirstOrThrow();
        await anotarAdministracion(trx, {
          momento,
          actorId: identidad.actorId,
          accion: "persona_registrada",
          sujetoId: id,
          // Los nombres de los datos dados, nunca sus valores.
          detalle: {
            filaLegacy: fila ? "existente" : "creada",
            ...(dados.length > 0 ? { campos: dados } : {}),
          },
        });
        const guardados = await valoresPorAplicacion(trx, fila?.correousuario ?? correo);
        if (permisos.some((a) => guardados.has(a.idAplicacion))) {
          throw new Rechazo(409, YA_TENIA_PERMISOS);
        }
        // Las mismas reglas y la misma auditoría que al cambiarlos después; si una falla, no se guarda nada.
        for (const { idAplicacion, permisos: nuevo } of permisos) {
          await escribirPermisos(trx, {
            momento,
            actorId: identidad.actorId,
            sujetoId: id,
            correo: fila?.correousuario ?? correo,
            idAplicacion,
            anterior: null,
            nuevo,
          });
        }
        return id;
      });
      const registrada: PersonaRegistrada = { id, correo, nombre };
      return reply.code(201).send(registrada);
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  /** Permisos de una persona en cada aplicación del catálogo, tal como están guardados (`null`: sin fila). */
  app.get("/api/admin/personas/:id/permisos", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    const ids = idsSchema.pick({ id: true }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    try {
      const persona = await db
        .selectFrom("usuarios")
        .select("email")
        .where("id", "=", ids.data.id)
        .executeTakeFirst();
      if (!persona) throw new Rechazo(404, "La persona no existe.");
      const correo = await correoParaPermisos(db, persona.email);
      const valores = await valoresPorAplicacion(db, correo);
      const respuesta: PermisosPersona = {
        aplicaciones: (await catalogoDePermisos(db)).map((a) => ({
          ...a,
          valores: valores.get(a.idAplicacion) ?? null,
        })),
      };
      return reply.header("Cache-Control", "no-store").send(respuesta);
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  /** Lo que el diálogo de alta necesita: las aplicaciones en las que se pueden dar permisos y a quién se puede elegir de responsable. */
  app.get("/api/admin/alta/opciones", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    const respuesta: OpcionesAlta = {
      aplicaciones: await catalogoDePermisos(db),
      responsables: await candidatosResponsable(db, ""),
    };
    return reply.header("Cache-Control", "no-store").send(respuesta);
  });

  /** Guarda (`PUT`) o quita (`DELETE`) los permisos de una persona en una aplicación; ver `escribirPermisos`. */
  async function cambiarPermisos(
    request: Parameters<typeof requerirAdmin>[1],
    reply: FastifyReply,
    quitar: boolean,
  ) {
    const identidad = await requerirAdminSinSuplantar(request, reply);
    if (!identidad) return;
    const ids = idsSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    const cuerpo = (quitar ? quitarPermisosSchema : cambioPermisosSchema).safeParse(request.body);
    if (!cuerpo.success) {
      const sinMarcar = cuerpo.error.issues.some((i) => i.message === MENSAJE_SIN_MARCAR);
      return reply
        .code(400)
        .send({ error: sinMarcar ? MENSAJE_SIN_MARCAR : "Los datos no son válidos." });
    }
    const { id, idAplicacion } = ids.data;
    const { anterior } = cuerpo.data;
    const nuevo = quitar ? null : (cuerpo.data as z.infer<typeof cambioPermisosSchema>).nuevo;
    if (!idsConocidos.has(idAplicacion)) {
      return reply.code(404).send({ error: APLICACION_DESCONOCIDA });
    }
    const momento = ahora();
    try {
      const permisos = await db.transaction().execute(async (trx) => {
        const persona = await trx
          .selectFrom("usuarios")
          .select("email")
          .where("id", "=", id)
          .executeTakeFirst();
        if (!persona) throw new Rechazo(404, "La persona no existe.");
        return escribirPermisos(trx, {
          momento,
          actorId: identidad.actorId,
          sujetoId: id,
          correo: await correoParaPermisos(trx, persona.email),
          idAplicacion,
          anterior,
          nuevo,
        });
      });
      return reply.header("Cache-Control", "no-store").send({ permisos });
    } catch (error) {
      return rechazar(reply, error);
    }
  }
  app.put("/api/admin/personas/:id/permisos/:idAplicacion", (request, reply) =>
    cambiarPermisos(request, reply, false),
  );
  app.delete("/api/admin/personas/:id/permisos/:idAplicacion", (request, reply) =>
    cambiarPermisos(request, reply, true),
  );

  /** Los datos que se pueden modificar de una persona, el correo (que no se modifica) y a quién se puede elegir como responsable. */
  app.get("/api/admin/personas/:id/datos", async (request, reply) => {
    const identidad = await requerirAdmin(deps, request, reply);
    if (!identidad) return;
    const ids = idsSchema.pick({ id: true }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    try {
      const persona = await db
        .selectFrom("usuarios")
        .select("email")
        .where("id", "=", ids.data.id)
        .executeTakeFirst();
      if (!persona) throw new Rechazo(404, "La persona no existe.");
      const fila = await filaDe(db, persona.email);
      const respuesta: EdicionPersona = {
        datos: datosDeFila(fila),
        correo: fila.correousuario.trim(),
        fechaBaja: fila.fechabaja_texto,
        fechaBloqueo: fila.fechabloqueo_texto,
        responsables: await candidatosResponsable(db, persona.email),
      };
      return reply.header("Cache-Control", "no-store").send(respuesta);
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  /** Guarda los datos de una persona; ver `editarPersona`. Solo con la identidad propia, nunca suplantando. */
  app.put("/api/admin/personas/:id/datos", async (request, reply) => {
    const identidad = await requerirAdminSinSuplantar(request, reply);
    if (!identidad) return;
    const ids = idsSchema.pick({ id: true }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    const cuerpo = cambioDatosSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: "Los datos no son válidos." });
    const momento = ahora();
    try {
      const datos = await db.transaction().execute((trx) =>
        editarPersona(trx, {
          momento,
          actorId: identidad.actorId,
          sujetoId: ids.data.id,
          ...cuerpo.data,
        }),
      );
      return reply.header("Cache-Control", "no-store").send({ datos });
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  app.post("/api/admin/personas/:id/enlace", async (request, reply) => {
    const identidad = await requerirAdminSinSuplantar(request, reply);
    if (!identidad) return;
    const parametros = z
      .object({ id: z.coerce.number().int().positive() })
      .safeParse(request.params);
    if (!parametros.success) return reply.code(400).send({ error: "Identificador no válido." });
    const persona = await db
      .selectFrom("usuarios")
      .select(["id", "email"])
      .where("id", "=", parametros.data.id)
      .executeTakeFirst();
    if (!persona) return reply.code(404).send({ error: "La persona no existe." });
    if (persona.id === identidad.actorId) {
      return reply.code(403).send({
        error: "El enlace propio se crea con la orden enlace-admin en la propia máquina.",
      });
    }
    const estado = await personaLegacyDe(db, persona.email);
    // Con un enlace se fija la contraseña: sería una forma de entrar como otra persona administradora.
    if (estado?.esAdministrador) {
      return reply.code(403).send({ error: OTRA_ADMINISTRADORA });
    }
    if (!estado?.activa) {
      return reply
        .code(409)
        .send({ error: "Esa persona no está activa: no se le puede dar un enlace." });
    }
    const { token, expiraEn } = await db
      .transaction()
      .execute((trx) =>
        crearEnlace(trx, { usuarioId: persona.id, actorId: identidad.actorId, ahora: ahora() }),
      );
    return reply
      .code(201)
      .header("Cache-Control", "no-store")
      .send(entregaDelEnlace(token, expiraEn));
  });

  if (enlaceCorreo) {
    // Las mismas reglas que el enlace en pantalla; el enlace no se muestra: solo se dice si se ha enviado.
    app.post("/api/admin/personas/:id/enlace-correo", async (request, reply) => {
      const identidad = await requerirAdminSinSuplantar(request, reply);
      if (!identidad) return;
      const parametros = z
        .object({ id: z.coerce.number().int().positive() })
        .safeParse(request.params);
      if (!parametros.success) return reply.code(400).send({ error: "Identificador no válido." });
      const persona = await db
        .selectFrom("usuarios")
        .select(["id", "email"])
        .where("id", "=", parametros.data.id)
        .executeTakeFirst();
      if (!persona) return reply.code(404).send({ error: "La persona no existe." });
      const estado = await personaLegacyDe(db, persona.email);
      // También la propia: quien lea la cola sería quien administra la plataforma.
      if (estado?.esAdministrador) {
        return reply.code(403).send({ error: ADMINISTRADORA_SIN_CORREO });
      }
      if (!estado?.activa) return reply.code(409).send({ error: NO_ACTIVA_ENLACE });
      // En pruebas el único destino seguro sería quien administra, y entraría como otra persona: no se envía.
      if (deps.correo.ajustes.enPruebas) {
        return reply.send({ enviado: false, motivo: "pruebas" });
      }
      try {
        const envio = await enviarEnlacePorCorreo(db, deps.correo, enlaceCorreo, {
          usuarioId: persona.id,
          actorId: identidad.actorId,
          ahora: ahora(),
        });
        if (envio.tipo === "limite") {
          return reply.code(429).send({ error: LIMITE_ENLACES_CORREO });
        }
        if (envio.tipo === "no-elegible") {
          return reply.code(409).send({ error: NO_ACTIVA_ENLACE });
        }
        if (envio.tipo === "no-encolado") return reply.code(503).send({ error: NO_ENVIADO });
        return reply
          .header("Cache-Control", "no-store")
          .send({ enviado: true, expiraEn: envio.expiraEn.toISOString() });
      } catch (error) {
        // Del error solo el código de la base: el mensaje podría llevar datos.
        anotarFalloDelEnlace(deps.correo.log, error);
        return reply.code(503).send({ error: NO_ENVIADO });
      }
    });
  }

  app.post("/api/acceso", async (request, reply) => {
    if (limite.superado(request.ip, ahora().getTime())) return demasiadosIntentos(reply);
    // Todo intento cuenta como fallo hasta que acaba bien.
    limite.anotar(request.ip, ahora().getTime());
    const entrada = accesoSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: MENSAJE_ENLACE });
    const { token, password } = entrada.data;
    if (!contrasenaValida(password)) return reply.code(400).send({ error: MENSAJE_CONTRASENA });
    if (contrasenaDebil(password)) {
      return reply.code(400).send({ error: MENSAJE_CONTRASENA_DEBIL });
    }
    const uso = await usarEnlace(db, { token, password, ahora: ahora() });
    if (uso.tipo !== "ok") {
      const error = uso.tipo === "contrasena-debil" ? MENSAJE_CONTRASENA_DEBIL : MENSAJE_ENLACE;
      return reply.code(400).send({ error });
    }
    // Con la contraseña nueva se entra ya, también desde una dirección que estaba bloqueada.
    bloqueo.olvidar(uso.usuarioId);
    limite.devolver(request.ip);
    return reply.code(204).send();
  });
}
