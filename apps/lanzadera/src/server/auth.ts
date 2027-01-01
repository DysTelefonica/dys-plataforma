import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kysely, Selectable, Transaction } from "kysely";
import { CONTRASENA_CADUCADA, loginSchema, type Me } from "../shared/auth.js";
import { avisarBloqueoPorCorreo, type CorreoLanzadera } from "./aviso-bloqueo.js";
import { diasHastaCaducar } from "./caducidad.js";
import type { AccesosSesionTable, Database, UsuariosTable } from "./db.js";
import { datosDeFila, filaDe } from "./edicion-personas.js";
import { menuDe } from "./menu.js";
import { fichaLegacyDe, personaLegacyDe } from "./permisos-legacy.js";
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

export type AuthDeps = {
  db: Kysely<Database>;
  ahora: () => Date;
  plazos: PlazosSesion;
  /** Cuántos días vale la contraseña de la web; sin él, no caduca. */
  contrasenaCaducaDias?: number;
  correo: CorreoLanzadera;
  cookieSegura?: boolean;
  /** El dominio que se exige al correo de una persona nueva; sin él, no se comprueba. */
  dominioCorreo?: string;
};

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

/** `maximo`: los intentos que admite cada dirección por ventana; cada uso del límite lleva su propia cuenta. */
export function crearLimiteIp(maximo = MAX_INTENTOS_IP): LimiteIp {
  const fallosPorIp = new Map<string, { desde: number; total: number }>();

  /** Fallos vigentes de la IP en su ventana (0 si la ventana ya venció). */
  const fallosDe = (ip: string, ahoraMs: number): number => {
    const v = fallosPorIp.get(ip);
    return v && ahoraMs - v.desde < VENTANA_INTENTOS_MS ? v.total : 0;
  };

  return {
    superado: (ip, ahoraMs) => fallosDe(ip, ahoraMs) >= maximo,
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
  const parejas = new Map<string, { usuarioId: number; total: number; ultimo: number }>();
  const claveDe = (usuarioId: number, ip: string) => `${usuarioId}:${ip}`;
  const vigente = (f: { ultimo: number }, ahoraMs: number) => ahoraMs - f.ultimo < BLOQUEO_MS;

  return {
    bloqueada(usuarioId, ip, ahoraMs) {
      const clave = claveDe(usuarioId, ip);
      const f = parejas.get(clave);
      if (!f) return false;
      parejas.delete(clave);
      if (!vigente(f, ahoraMs)) return false;
      parejas.set(clave, f);
      return f.total >= MAX_FALLOS;
    },
    anotar(usuarioId, ip, ahoraMs) {
      const clave = claveDe(usuarioId, ip);
      const previo = parejas.get(clave);
      const total = (previo && vigente(previo, ahoraMs) ? previo.total : 0) + 1;
      parejas.delete(clave);
      if (parejas.size >= MAX_IPS_EN_MEMORIA) {
        const masAntigua = parejas.keys().next().value;
        if (masAntigua !== undefined) parejas.delete(masAntigua);
      }
      parejas.set(clave, { usuarioId, total, ultimo: ahoraMs });
    },
    olvidar(usuarioId, ip) {
      if (ip !== undefined) parejas.delete(claveDe(usuarioId, ip));
      else {
        for (const [clave, f] of parejas) {
          if (f.usuarioId === usuarioId) parejas.delete(clave);
        }
      }
    },
  };
}

/** Respuesta común cuando una IP ha agotado sus intentos. */
export const demasiadosIntentos = (reply: FastifyReply) =>
  reply
    .code(429)
    .header("Retry-After", String(VENTANA_INTENTOS_MS / 1000))
    .send({ error: "Demasiados intentos. Inténtelo de nuevo más tarde." });

/** Desde dónde y cuándo se escribe una contraseña. */
type Intento = { ip: string; momento: Date; bloqueo: BloqueoPorDireccion };
type Cuenta = Pick<Selectable<UsuariosTable>, "id" | "fallos_login" | "bloqueado_hasta">;

/** Anota un rechazo en la auditoría del inicio de sesión. */
export async function anotarRechazo(
  trx: Transaction<Database>,
  { ip, momento }: Pick<Intento, "ip" | "momento">,
  motivo: AccesosSesionTable["motivo"],
  usuarioId: number | null,
): Promise<void> {
  await trx
    .insertInto("accesos_sesion")
    .values({ momento, evento: "rechazo", motivo, usuario_id: usuarioId, sesion_id: null, ip })
    .execute();
}

/** ¿Está bloqueada la cuenta entera, o la persona desde esa dirección? */
export const cuentaBloqueada = (usuario: Cuenta, { ip, momento, bloqueo }: Intento): boolean =>
  (usuario.bloqueado_hasta !== null && usuario.bloqueado_hasta > momento) ||
  bloqueo.bloqueada(usuario.id, ip, momento.getTime());

/**
 * Cuenta una contraseña equivocada, al entrar o al cambiarla. Dice si con ella se bloquea la cuenta entera, y entonces
 * avisa por correo a quienes administran. Quien bloquea lo decide la base: solo la sentencia que pasa la cuenta de
 * libre a bloqueada lo consigue, así que un bloqueo avisa una vez aunque lleguen fallos a la vez. Nunca avisa el límite
 * por dirección, que no toca la cuenta.
 */
export async function anotarFalloDeContrasena(
  trx: Transaction<Database>,
  usuario: Cuenta,
  intento: Intento,
  correo: CorreoLanzadera,
): Promise<boolean> {
  intento.bloqueo.anotar(usuario.id, intento.ip, intento.momento.getTime());
  // Un bloqueo ya vencido empieza la cuenta de cero.
  const fallos = (usuario.bloqueado_hasta ? 0 : usuario.fallos_login) + 1;
  const alcanzaElTope = fallos >= MAX_FALLOS_CUENTA;
  const hasta = new Date(intento.momento.getTime() + BLOQUEO_MS);
  const actualizada = await trx
    .updateTable("usuarios")
    .set({ fallos_login: fallos, bloqueado_hasta: alcanzaElTope ? hasta : null })
    .where("id", "=", usuario.id)
    // Con una cuenta que ya está bloqueada, otro fallo no la bloquea otra vez.
    .$if(alcanzaElTope, (consulta) =>
      consulta.where((eb) =>
        eb.or([eb("bloqueado_hasta", "is", null), eb("bloqueado_hasta", "<=", intento.momento)]),
      ),
    )
    .executeTakeFirst();
  await anotarRechazo(trx, intento, "contrasena", usuario.id);
  const bloquea = alcanzaElTope && actualizada.numUpdatedRows === 1n;
  if (bloquea) {
    await avisarBloqueoPorCorreo(trx, correo, {
      usuarioId: usuario.id,
      desde: intento.momento,
      hasta,
    });
  }
  return bloquea;
}

/** Tantos fallos desde varias direcciones no son un despiste. Nunca el correo: solo el id de la cuenta. */
export const avisarCuentaBloqueada = (request: FastifyRequest, usuarioId: number): void =>
  request.log.warn({ usuarioId }, "cuenta bloqueada por fallos de acceso desde varias direcciones");

// Hash de relleno, calculado al arrancar: verificarlo cuando el correo no existe iguala el tiempo de respuesta.
const relleno = hash("relleno-sin-usuario");

type Incorrecto = { tipo: "incorrecto"; cuentaBloqueada?: number };
type Acceso =
  | Incorrecto
  | { tipo: "ok"; usuario: { id: number; email: string }; caducada: boolean };

/**
 * Comprueba el correo y la contraseña de quien todavía no tiene sesión: lo comparten iniciar sesión y cambiar una
 * contraseña caducada. Deja la fila de la persona bloqueada, para que los intentos concurrentes se cuenten. Todos los
 * rechazos son iguales y cuestan lo mismo: que ha caducado solo se sabe después de acertar la contraseña.
 */
export async function comprobarAcceso(
  trx: Transaction<Database>,
  { correo, contrasenaCaducaDias: plazoDias }: AuthDeps,
  intento: Intento,
  email: string,
  password: string,
): Promise<Acceso> {
  // Todo rechazo escribe una fila, también el de un correo que no es de nadie: así tardan lo mismo. El límite por
  // dirección, que responde antes de llegar aquí, acota cuántas puede provocar un desconocido.
  const usuario = await trx
    .selectFrom("usuarios")
    .select(["id", "email", "password_hash", "fallos_login", "bloqueado_hasta", "contrasena_desde"])
    .where("email", "=", email.toLowerCase())
    .forUpdate()
    .executeTakeFirst();
  const rechazar = async (motivo: AccesosSesionTable["motivo"]): Promise<Incorrecto> => {
    await verify(await relleno, password).catch(() => false);
    await anotarRechazo(trx, intento, motivo, usuario?.id ?? null);
    return { tipo: "incorrecto" };
  };

  if (!usuario) return rechazar("desconocida");
  // Bloqueada: misma respuesta que una contraseña incorrecta (no revela que la cuenta existe),
  // sin comprobar la contraseña ni tocar el contador.
  if (cuentaBloqueada(usuario, intento)) return rechazar("bloqueo");
  // Solo entra quien está activo en el legacy; si no, misma respuesta y mismo coste, sin tocar el contador.
  if (!(await personaLegacyDe(trx, usuario.email))?.activa) return rechazar("no_activa");

  if (!(await verify(usuario.password_hash, password).catch(() => false))) {
    const bloquea = await anotarFalloDeContrasena(trx, usuario, intento, correo);
    return { tipo: "incorrecto", cuentaBloqueada: bloquea ? usuario.id : undefined };
  }
  // Sin plazo no se consulta nada más.
  const dias =
    plazoDias === undefined
      ? null
      : diasHastaCaducar({
          desde: usuario.contrasena_desde,
          ahora: intento.momento,
          plazoDias,
          nuncaCaduca: datosDeFila(await filaDe(trx, usuario.email)).nuncaCaduca,
        });
  return { tipo: "ok", usuario, caducada: dias !== null && dias < 0 };
}

/** La respuesta de `comprobarAcceso` cuando no se entra, siempre la misma. */
export function rechazarAcceso(request: FastifyRequest, reply: FastifyReply, r: Incorrecto) {
  if (r.cuentaBloqueada !== undefined) avisarCuentaBloqueada(request, r.cuentaBloqueada);
  return incorrecto(reply);
}

export function registrarAuth(
  app: FastifyInstance,
  deps: AuthDeps,
  entorno: Entorno,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
  conTokens: ReadonlySet<number>,
): void {
  const { db, ahora, plazos } = deps;

  app.post("/api/auth/login", async (request, reply) => {
    // El intento se reserva como fallo ANTES de esperar a Argon2, para que una ráfaga concurrente
    // no pase entera antes de contarse; si acaba bien, se devuelve.
    if (limite.superado(request.ip, ahora().getTime())) return demasiadosIntentos(reply);
    limite.anotar(request.ip, ahora().getTime());
    const entrada = loginSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: "Datos de acceso no válidos." });
    const { email, password } = entrada.data;
    const ahoraMs = ahora();

    const intento = { ip: request.ip, momento: ahoraMs, bloqueo };
    const resultado = await db.transaction().execute(async (trx) => {
      const acceso = await comprobarAcceso(trx, deps, intento, email, password);
      // Caducada no es una entrada: no se escribe nada.
      if (acceso.tipo === "incorrecto" || acceso.caducada) return acceso;
      bloqueo.olvidar(acceso.usuario.id, request.ip);
      await trx
        .updateTable("usuarios")
        .set({ fallos_login: 0, bloqueado_hasta: null })
        .where("id", "=", acceso.usuario.id)
        .execute();
      return acceso;
    });

    if (resultado.tipo === "incorrecto") return rechazarAcceso(request, reply, resultado);
    limite.devolver(request.ip);
    if (resultado.caducada) {
      // Nunca el correo: solo el id de la cuenta.
      request.log.info(
        { usuarioId: resultado.usuario.id },
        "sign-in stopped: the web password has expired",
      );
      return reply.code(401).send(CONTRASENA_CADUCADA);
    }
    await iniciarSesion(
      db,
      request,
      reply,
      resultado.usuario.id,
      ahoraMs,
      plazos,
      Boolean(deps.cookieSegura),
    );
    return reply.code(204).send();
  });

  app.post("/api/auth/logout", async (request, reply) => {
    const suplantacion = request.identidad?.suplantacion;
    if (suplantacion) {
      // En la misma transacción, como al salir: una suplantación no termina sin que conste por qué.
      const detalle = { evento: "logout" };
      await finalizar(db, suplantacion.id, ahora(), { filaId: request.auditoria?.filaId, detalle });
      if (request.auditoria) Object.assign(request.auditoria.detalle, detalle);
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
    // Nunca mientras se ve o se actúa como otra persona: los tokens son de quien tiene la sesión.
    const tokens =
      conTokens.size > 0 &&
      !sesion.suplantacion &&
      conTokens.has((await fichaLegacyDe(db, sesion.actorCorreo))?.id ?? 0);
    return {
      ahora: ahora().toISOString(),
      usuario: {
        id: usuario.id,
        email: usuario.email,
        nombre: usuario.nombre,
        cargo: usuario.cargo,
      },
      esAdmin,
      tokens,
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
