import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely } from "kysely";
import { loginSchema, type Me } from "../shared/auth.js";
import type { AccesosSesionTable, Database } from "./db.js";
import { menuDe } from "./menu.js";
import { personaLegacyDe } from "./permisos-legacy.js";
import { cerrarSesion, iniciarSesion, type PlazosSesion } from "./sesiones.js";
import { finalizar, type Identidad, suplantacionPublica } from "./suplantacion.js";

/** Fallos seguidos de una persona desde una misma dirección antes de bloquear esa pareja. */
export const MAX_FALLOS = 5;
/**
 * Fallos de una persona sumando todas las direcciones antes de bloquear la cuenta entera. Es mayor para que nadie
 * pueda dejar fuera a otra persona con solo cinco intentos desde cualquier sitio.
 */
export const MAX_FALLOS_CUENTA = 50;
export const BLOQUEO_MS = 15 * 60 * 1000;

/** Intentos de login por IP: ventana fija. Un 429 no depende de la cuenta, para no revelar cuáles existen. */
/** Fallos de login por IP y ventana. Solo cuentan los fallos: detrás de Citrix o de un NAT muchas personas comparten IP. */
export const MAX_INTENTOS_IP = 50;
export const VENTANA_INTENTOS_MS = 15 * 60 * 1000;
const MAX_IPS_EN_MEMORIA = 10_000;

export type AuthDeps = { db: Kysely<Database>; ahora: () => Date; plazos: PlazosSesion };

/** Lo que cambia en cada entorno y la web necesita saber; llega de la configuración. */
export type Entorno = {
  /** Dirección de la versión web de cada aplicación, por clave. */
  aplicacionesWeb: ReadonlyMap<string, string>;
  entornoPruebas: boolean;
};

const incorrecto = (reply: FastifyReply) =>
  reply.code(401).send({ error: "Correo o contraseña incorrectos." });

/**
 * Exige sesión: responde 401 y devuelve `null` si no la hay. La identidad la resuelve el control
 * de suplantación en cada petición; `efectivoId` es de quien son los datos (el sujeto si hay suplantación).
 */
export async function requerirSesion(
  _deps: AuthDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<Identidad | null> {
  if (!request.identidad) {
    await reply.code(401).send({ error: "Sesión no iniciada." });
    return null;
  }
  return request.identidad;
}

/** Fallos de login por IP: se comparte entre el login y el uso de un enlace de acceso. */
export type LimiteIp = {
  /** ¿Ha agotado la IP sus fallos en la ventana vigente? */
  superado(ip: string, ahoraMs: number): boolean;
  /** Anota un intento como fallo; el que acaba bien lo devuelve. */
  anotar(ip: string, ahoraMs: number): void;
  devolver(ip: string): void;
};

export function crearLimiteIp(): LimiteIp {
  const fallosPorIp = new Map<string, { desde: number; total: number }>();

  /** Fallos vigentes de la IP en su ventana (0 si la ventana ya venció). */
  const fallosDe = (ip: string, ahoraMs: number): number => {
    const v = fallosPorIp.get(ip);
    return v && ahoraMs - v.desde < VENTANA_INTENTOS_MS ? v.total : 0;
  };

  return {
    superado: (ip, ahoraMs) => fallosDe(ip, ahoraMs) >= MAX_INTENTOS_IP,
    /** El mapa está acotado: al llenarse se descarta la entrada más antigua. */
    anotar(ip, ahoraMs) {
      const previo = fallosPorIp.get(ip);
      const actual =
        previo && ahoraMs - previo.desde < VENTANA_INTENTOS_MS
          ? { desde: previo.desde, total: previo.total + 1 }
          : { desde: ahoraMs, total: 1 };
      fallosPorIp.delete(ip);
      if (fallosPorIp.size >= MAX_IPS_EN_MEMORIA) {
        const masAntigua = fallosPorIp.keys().next().value;
        if (masAntigua !== undefined) fallosPorIp.delete(masAntigua);
      }
      fallosPorIp.set(ip, actual);
    },
    devolver(ip) {
      const v = fallosPorIp.get(ip);
      if (v && v.total > 0) v.total -= 1;
    },
  };
}

/**
 * Fallos de cada persona desde cada dirección, en memoria. Los de una dirección se olvidan a los 15 minutos del último;
 * con cinco, esa persona no entra desde ella hasta entonces. Se pierden al reiniciar: el tope por cuenta, que está en la base, no.
 */
export type BloqueoPorDireccion = {
  bloqueada(usuarioId: number, ip: string, ahoraMs: number): boolean;
  anotar(usuarioId: number, ip: string, ahoraMs: number): void;
  /** Sin `ip`, olvida todas las direcciones de la persona. */
  olvidar(usuarioId: number, ip?: string): void;
};

export function crearBloqueoPorDireccion(): BloqueoPorDireccion {
  const personas = new Map<number, Map<string, { total: number; ultimo: number }>>();
  const vigente = (f: { ultimo: number }, ahoraMs: number) => ahoraMs - f.ultimo < BLOQUEO_MS;

  return {
    bloqueada(usuarioId, ip, ahoraMs) {
      const f = personas.get(usuarioId)?.get(ip);
      return f !== undefined && vigente(f, ahoraMs) && f.total >= MAX_FALLOS;
    },
    anotar(usuarioId, ip, ahoraMs) {
      const direcciones = personas.get(usuarioId) ?? new Map();
      for (const [otra, f] of direcciones) if (!vigente(f, ahoraMs)) direcciones.delete(otra);
      const total = (direcciones.get(ip)?.total ?? 0) + 1;
      direcciones.set(ip, { total, ultimo: ahoraMs });
      personas.set(usuarioId, direcciones);
    },
    olvidar(usuarioId, ip) {
      if (ip === undefined) personas.delete(usuarioId);
      else {
        const direcciones = personas.get(usuarioId);
        direcciones?.delete(ip);
        if (direcciones?.size === 0) personas.delete(usuarioId);
      }
    },
  };
}

/** Respuesta común cuando una IP ha agotado sus intentos. */
export const demasiadosIntentos = (reply: FastifyReply) =>
  reply
    .code(429)
    .header("Retry-After", String(VENTANA_INTENTOS_MS / 1000))
    .send({ error: "Demasiados intentos. Inténtalo de nuevo más tarde." });

export function registrarAuth(
  app: FastifyInstance,
  deps: AuthDeps,
  entorno: Entorno,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
): void {
  const { db, ahora, plazos } = deps;
  // Hash de relleno, calculado al arrancar: verificarlo cuando el correo no existe iguala el tiempo de respuesta.
  const relleno = hash("relleno-sin-usuario");

  app.post("/api/auth/login", async (request, reply) => {
    // El intento se reserva como fallo ANTES de esperar a Argon2, para que una ráfaga concurrente
    // no pase entera antes de contarse; si acaba bien, se devuelve.
    if (limite.superado(request.ip, ahora().getTime())) return demasiadosIntentos(reply);
    limite.anotar(request.ip, ahora().getTime());
    const entrada = loginSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: "Datos de acceso no válidos." });
    const { email, password } = entrada.data;
    const ahoraMs = ahora();

    // La fila se bloquea durante la comprobación para que los intentos concurrentes se cuenten.
    const resultado = await db.transaction().execute(async (trx) => {
      // Todo rechazo escribe una fila, también el de un correo que no es de nadie: así tardan lo mismo. El límite por
      // dirección, que responde antes de llegar aquí, acota cuántas puede provocar un desconocido.
      const anotarRechazo = (motivo: AccesosSesionTable["motivo"], usuarioId: number | null) =>
        trx
          .insertInto("accesos_sesion")
          .values({
            momento: ahoraMs,
            evento: "rechazo",
            motivo,
            usuario_id: usuarioId,
            sesion_id: null,
            ip: request.ip,
          })
          .execute();
      const usuario = await trx
        .selectFrom("usuarios")
        .select(["id", "email", "password_hash", "fallos_login", "bloqueado_hasta"])
        .where("email", "=", email.toLowerCase())
        .forUpdate()
        .executeTakeFirst();

      if (!usuario) {
        await verify(await relleno, password).catch(() => false);
        await anotarRechazo("desconocida", null);
        return { tipo: "incorrecto" } as const;
      }
      // Bloqueada: misma respuesta que una contraseña incorrecta (no revela que la cuenta existe),
      // sin comprobar la contraseña ni tocar el contador.
      if (
        (usuario.bloqueado_hasta && usuario.bloqueado_hasta > ahoraMs) ||
        bloqueo.bloqueada(usuario.id, request.ip, ahoraMs.getTime())
      ) {
        await verify(await relleno, password).catch(() => false);
        await anotarRechazo("bloqueo", usuario.id);
        return { tipo: "incorrecto" } as const;
      }

      // Solo entra quien está activo en el legacy; si no, misma respuesta y mismo coste, sin tocar el contador.
      if (!(await personaLegacyDe(trx, usuario.email))?.activa) {
        await verify(await relleno, password).catch(() => false);
        await anotarRechazo("no_activa", usuario.id);
        return { tipo: "incorrecto" } as const;
      }

      const acierto = await verify(usuario.password_hash, password).catch(() => false);
      if (acierto) {
        bloqueo.olvidar(usuario.id, request.ip);
        await trx
          .updateTable("usuarios")
          .set({ fallos_login: 0, bloqueado_hasta: null })
          .where("id", "=", usuario.id)
          .execute();
        return { tipo: "ok", usuarioId: usuario.id } as const;
      }

      bloqueo.anotar(usuario.id, request.ip, ahoraMs.getTime());
      // Un bloqueo ya vencido empieza la cuenta de cero.
      const previos = usuario.bloqueado_hasta ? 0 : usuario.fallos_login;
      const fallos = previos + 1;
      const hasta = fallos >= MAX_FALLOS_CUENTA ? new Date(ahoraMs.getTime() + BLOQUEO_MS) : null;
      await trx
        .updateTable("usuarios")
        .set({ fallos_login: fallos, bloqueado_hasta: hasta })
        .where("id", "=", usuario.id)
        .execute();
      await anotarRechazo("contrasena", usuario.id);
      return { tipo: "incorrecto", cuentaBloqueada: hasta ? usuario.id : undefined } as const;
    });

    if (resultado.tipo === "incorrecto") {
      if ("cuentaBloqueada" in resultado && resultado.cuentaBloqueada !== undefined) {
        // Tantos fallos desde varias direcciones no son un despiste. Nunca el correo: solo el id de la cuenta.
        request.log.warn(
          { usuarioId: resultado.cuentaBloqueada },
          "cuenta bloqueada por fallos de acceso desde varias direcciones",
        );
      }
      return incorrecto(reply);
    }
    limite.devolver(request.ip);
    await iniciarSesion(db, request, reply, resultado.usuarioId, ahoraMs, plazos);
    return reply.code(204).send();
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const suplantacion = request.identidad?.suplantacion;
    if (suplantacion) {
      await finalizar(db, suplantacion.id, ahora());
      if (request.auditoria) request.auditoria.detalle.evento = "logout";
    }
    await cerrarSesion(db, request, reply, ahora());
    return reply.code(204).send();
  });

  app.get("/api/me", async (request, reply): Promise<Me | undefined> => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return undefined;
    const usuario = await db
      .selectFrom("usuarios")
      .select(["id", "email", "nombre", "cargo"])
      .where("id", "=", sesion.efectivoId)
      .executeTakeFirstOrThrow();
    const { esAdmin, aplicaciones, otrasAplicaciones } = await menuDe(db, usuario.email);
    return {
      ahora: ahora().toISOString(),
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        cargo: usuario.cargo,
      },
      esAdmin,
      entornoPruebas: entorno.entornoPruebas,
      aplicaciones: aplicaciones.map((a) => ({
        ...a,
        url: entorno.aplicacionesWeb.get(a.clave) ?? null,
      })),
      otrasAplicaciones,
      suplantacion: sesion.suplantacion ? suplantacionPublica(sesion.suplantacion) : null,
    };
  });
}
