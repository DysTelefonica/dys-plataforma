import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { contrasenaDebil, MENSAJE_CONTRASENA_DEBIL } from "../shared/contrasenas.js";
import {
  altaPersonaSchema,
  cambioDatosEnSesionSchema,
  cambioDatosSchema,
  cambioPermisosSchema,
  contrasenaValida,
  type EdicionPersona,
  MENSAJE_CONTRASENA,
  MENSAJE_CORREO,
  MENSAJE_ENLACE,
  MENSAJE_NOMBRE,
  MENSAJE_PERMISOS,
  MENSAJE_SIN_MARCAR,
  normalizarDatos,
  type OpcionesAlta,
  PANTALLA_DESACTUALIZADA,
  type PermisosPersona,
  type PersonaRegistrada,
  quitarPermisosSchema,
} from "../shared/personas.js";
import {
  comprobarPrecondicionesAlta,
  prepararDatosAlta,
  registrarPersonaEnBd,
} from "./alta-persona.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import {
  type AuthDeps,
  type BloqueoPorDireccion,
  demasiadosIntentos,
  type LimiteIp,
} from "./auth.js";
import { crearConfirmacion } from "./confirmaciones.js";
import {
  candidatosResponsable,
  comprobarPrecondicionesEdicion,
  datosDeFila,
  editarPersona,
  filaDe,
} from "./edicion-personas.js";
import {
  anotarFalloDelEnlace,
  type ConfigEnlaceCorreo,
  enviarEnlacePorCorreo,
} from "./enlace-correo.js";
import { crearEnlace, entregaDelEnlace, usarEnlace } from "./enlaces.js";
import { tieneAmbito } from "./ordenes.js";
import { fichaLegacyDe, personaLegacyDe } from "./permisos-legacy.js";
import {
  comprobarPrecondicionesPermisos,
  correoParaPermisos,
  escribirPermisos,
  Rechazo,
  valoresPorAplicacion,
} from "./permisos-personas.js";
import { requerirAdmin } from "./suplantacion.js";
import { requerirTokenAdmin, responderError, type UsoTokens } from "./uso-tokens.js";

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
const SIN_CAMBIOS = "No hay ningún cambio que guardar.";
const NUNCA_CADUCA_CON_TOKEN =
  "«Contraseña: nunca caduca» solo se cambia desde la ficha de la persona, en la Lanzadera.";
const CAMPOS_PERFIL = [
  "nombre",
  "matricula",
  "usuarioRed",
  "telefono",
  "movil",
  "responsable",
] as const;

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

/**
 * Las aplicaciones del catálogo en las que se pueden dar permisos, con su `idaplicacion` del legacy: como en el menú, no
 * están las que no tienen fila en `tbaplicaciones`.
 */
async function catalogoDePermisos(db: AuthDeps["db"]) {
  const [catalogo, sinFila] = await Promise.all([
    db.selectFrom("aplicaciones").select(["clave", "nombre"]).orderBy("id").execute(),
    aplicacionesSinFila(db),
  ]);
  const idDe = new Map(APLICACIONES_LEGACY.map((a) => [a.clave, a.idaplicacion]));
  return catalogo.flatMap((a) => {
    const idAplicacion = idDe.get(a.clave);
    if (idAplicacion === undefined || sinFila.some((s) => s.clave === a.clave)) return [];
    return [{ idAplicacion, ...a }];
  });
}

export function registrarPersonas(
  app: FastifyInstance,
  deps: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
  enlaceCorreo?: ConfigEnlaceCorreo,
  usoTokens?: UsoTokens,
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
    const conToken = request.tokenValor != null;
    const token = conToken
      ? await requerirTokenAdmin(usoTokens, request, reply, {
          comprobarAmbitos: (a) => tieneAmbito(a, "personas", "registro", "cambiar"),
          anotar: false,
        })
      : null;
    if (conToken && !token) return;
    const identidad = conToken ? null : await requerirAdminSinSuplantar(request, reply);
    if (!conToken && !identidad) return;

    const entrada = altaPersonaSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: mensajeDeAlta(entrada.error) });
    const { correo, nombre, permisos = [] } = entrada.data;
    if (permisos.some((a) => !idsConocidos.has(a.idAplicacion))) {
      return reply.code(400).send({ error: MENSAJE_PERMISOS });
    }
    const preparada = prepararDatosAlta(entrada.data);
    if (!preparada.ok) {
      return reply
        .code(400)
        .send({ error: Object.values(preparada.errores).join(" "), campos: preparada.errores });
    }

    if (token) {
      if (
        permisos.length > 0 &&
        !tieneAmbito(token.ambitos, "permisos", "aplicaciones", "cambiar")
      ) {
        return responderError(request, reply, { codigo: "token_sin_ambito", id: token.id });
      }
      await usoTokens?.anotarUso(request, token);
      try {
        return await crearConfirmacion(deps, reply, {
          actorId: token.usuarioId,
          token: { id: token.id, nombre: token.nombre },
          solicitud: { orden: "alta-persona", datos: entrada.data },
          comprobarPrecondiciones: async (trx) => {
            await comprobarPrecondicionesAlta(trx, preparada.datos, deps.dominioCorreo);
          },
        });
      } catch (error) {
        return rechazar(reply, error);
      }
    }

    if (!identidad) return;
    const momento = ahora();
    try {
      const id = await db.transaction().execute((trx) =>
        registrarPersonaEnBd(trx, {
          alta: preparada.datos,
          actorId: identidad.actorId,
          actorCorreo: identidad.actorCorreo,
          momento,
          dominioCorreo: deps.dominioCorreo,
        }),
      );
      const registrada: PersonaRegistrada = { id, correo, nombre };
      return reply.code(201).send(registrada);
    } catch (error) {
      return rechazar(reply, error);
    }
  });

  /** Permisos de una persona en cada aplicación del catálogo, tal como están guardados (`null`: sin fila). */
  app.get("/api/admin/personas/:id/permisos", async (request, reply) => {
    if (request.tokenValor != null) {
      const token = await requerirTokenAdmin(usoTokens, request, reply, {
        comprobarAmbitos: (a) => tieneAmbito(a, "permisos", "aplicaciones", "leer"),
      });
      if (!token) return;
    } else {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return;
    }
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
    if (request.tokenValor != null) {
      const token = await requerirTokenAdmin(usoTokens, request, reply, {
        comprobarAmbitos: (a) => tieneAmbito(a, "personas", "registro", "leer"),
      });
      if (!token) return;
    } else {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return;
    }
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
    const conToken = request.tokenValor != null;
    const token = conToken
      ? await requerirTokenAdmin(usoTokens, request, reply, {
          comprobarAmbitos: (a) => tieneAmbito(a, "permisos", "aplicaciones", "cambiar"),
          anotar: false,
        })
      : null;
    if (conToken && !token) return;
    const identidad = conToken ? null : await requerirAdminSinSuplantar(request, reply);
    if (!conToken && !identidad) return;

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

    if (token) {
      await usoTokens?.anotarUso(request, token);
      try {
        return await crearConfirmacion(deps, reply, {
          actorId: token.usuarioId,
          token: { id: token.id, nombre: token.nombre },
          solicitud:
            nuevo === null
              ? {
                  orden: "quitar-permisos-persona",
                  sujetoId: id,
                  datos: { idAplicacion, anterior },
                }
              : {
                  orden: "cambiar-permisos-persona",
                  sujetoId: id,
                  datos: { idAplicacion, anterior, nuevo },
                },
          comprobarPrecondiciones: async (trx) => {
            const persona = await trx
              .selectFrom("usuarios")
              .select("email")
              .where("id", "=", id)
              .executeTakeFirst();
            if (!persona) throw new Rechazo(404, "La persona no existe.");
            const correo = await correoParaPermisos(trx, persona.email);
            await comprobarPrecondicionesPermisos(trx, {
              correo,
              idAplicacion,
              anterior,
              nuevo,
            });
          },
        });
      } catch (error) {
        return rechazar(reply, error);
      }
    }

    if (!identidad) return;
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
    if (request.tokenValor != null) {
      const token = await requerirTokenAdmin(usoTokens, request, reply, {
        comprobarAmbitos: (a) =>
          tieneAmbito(a, "personas", "datos", "leer") ||
          tieneAmbito(a, "personas", "registro", "leer") ||
          tieneAmbito(a, "permisos", "administracion-global", "leer"),
      });
      if (!token) return;
    } else {
      const identidad = await requerirAdmin(deps, request, reply);
      if (!identidad) return;
    }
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
    const conToken = request.tokenValor != null;
    const token = conToken
      ? await requerirTokenAdmin(usoTokens, request, reply, {
          comprobarAmbitos: (a) =>
            tieneAmbito(a, "personas", "datos", "cambiar") ||
            tieneAmbito(a, "personas", "registro", "cambiar") ||
            tieneAmbito(a, "permisos", "administracion-global", "cambiar"),
          anotar: false,
        })
      : null;
    if (conToken && !token) return;
    const identidad = conToken ? null : await requerirAdminSinSuplantar(request, reply);
    if (!conToken && !identidad) return;

    const ids = idsSchema.pick({ id: true }).safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: "Identificador no válido." });
    const esquema = token ? cambioDatosSchema : cambioDatosEnSesionSchema;
    const cuerpo = esquema.safeParse(request.body);
    if (!cuerpo.success) {
      const vieja =
        !token && cuerpo.error.issues.some((i) => i.message === PANTALLA_DESACTUALIZADA);
      return reply
        .code(400)
        .send({ error: vieja ? PANTALLA_DESACTUALIZADA : "Los datos no son válidos." });
    }

    if (token) {
      const anterior = normalizarDatos(cuerpo.data.anterior);
      const nuevo = normalizarDatos(cuerpo.data.nuevo);
      if (nuevo.nuncaCaduca !== undefined && nuevo.nuncaCaduca !== anterior.nuncaCaduca) {
        return reply.code(400).send({ error: NUNCA_CADUCA_CON_TOKEN });
      }
      const cambiaDatos = CAMPOS_PERFIL.some((c) => nuevo[c] !== anterior[c]);
      const cambiaActivado = nuevo.activado !== anterior.activado;
      const cambiaAdministrador = nuevo.administrador !== anterior.administrador;
      if (!cambiaDatos && !cambiaActivado && !cambiaAdministrador) {
        return reply.code(400).send({ error: SIN_CAMBIOS });
      }
      if (
        (cambiaDatos && !tieneAmbito(token.ambitos, "personas", "datos", "cambiar")) ||
        (cambiaActivado && !tieneAmbito(token.ambitos, "personas", "registro", "cambiar")) ||
        (cambiaAdministrador &&
          !tieneAmbito(token.ambitos, "permisos", "administracion-global", "cambiar"))
      ) {
        return responderError(request, reply, { codigo: "token_sin_ambito", id: token.id });
      }
      await usoTokens?.anotarUso(request, token);
      try {
        return await crearConfirmacion(deps, reply, {
          actorId: token.usuarioId,
          token: { id: token.id, nombre: token.nombre },
          solicitud: {
            orden: "editar-datos-persona",
            sujetoId: ids.data.id,
            datos: cuerpo.data,
          },
          comprobarPrecondiciones: async (trx) => {
            await comprobarPrecondicionesEdicion(trx, {
              actorId: token.usuarioId,
              sujetoId: ids.data.id,
              ...cuerpo.data,
            });
          },
        });
      } catch (error) {
        return rechazar(reply, error);
      }
    }

    if (!identidad) return;
    const momento = ahora();
    try {
      const datos = await db.transaction().execute((trx) =>
        editarPersona(trx, {
          momento,
          actorId: identidad.actorId,
          actorCorreo: identidad.actorCorreo,
          sujetoId: ids.data.id,
          ...cuerpo.data,
        }),
      );
      // Recién reactivada, tampoco la frenan los fallos de contraseña que tuviera desde alguna dirección.
      if (!cuerpo.data.anterior.activado && datos.activado) bloqueo.olvidar(ids.data.id);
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
          originador: (await fichaLegacyDe(db, identidad.actorCorreo))?.usuarioRed,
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
