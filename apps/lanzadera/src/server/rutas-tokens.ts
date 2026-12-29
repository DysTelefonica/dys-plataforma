import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { parteDisponible } from "../shared/ambitos.js";
import {
  type CatalogoTokens,
  crearTokenSchema,
  MENSAJE_AMBITOS,
  type TokenAjeno,
  type TokenCreado,
  type TokenListado,
} from "../shared/tokens.js";
import { type AuthDeps, type BloqueoPorDireccion, type LimiteIp, requerirSesion } from "./auth.js";
import { confirmandoContrasena } from "./confirmar-contrasena.js";
import { fichaLegacyDe } from "./permisos-legacy.js";
import type { Identidad } from "./suplantacion.js";
import { catalogoDe, crearToken, retirarToken, validarAmbitos } from "./tokens.js";

const SUPLANTANDO = "No se pueden gestionar tokens mientras se ve o se actúa como otra persona.";
const SIN_ACCESO = "No tiene acceso a los tokens.";
const SOLO_ADMIN = "Solo las personas administradoras pueden ver los tokens de todas.";
const NO_EXISTE = "El token no existe.";
const ID_NO_VALIDO = "Identificador no válido.";
const DEMASIADOS = "Ya tiene 10 tokens. Retire alguno para crear otro.";
const INCORRECTA = { error: "La contraseña no es correcta.", campo: "contrasena" };
const DIA_MS = 86_400_000;

const idSchema = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

type FilaToken = {
  id: number;
  nombre: string;
  principio: string;
  ambitos: string[];
  creado_en: Date;
  caduca_en: Date;
  ultimo_uso: Date | null;
};

const listado = (fila: FilaToken, ahora: Date): TokenListado => ({
  id: fila.id,
  nombre: fila.nombre,
  principio: fila.principio,
  ambitos: fila.ambitos,
  creadoEn: fila.creado_en.toISOString(),
  caducaEn: fila.caduca_en.toISOString(),
  diasRestantes: Math.ceil((fila.caduca_en.getTime() - ahora.getTime()) / DIA_MS),
  ultimoUso: fila.ultimo_uso?.toISOString() ?? null,
});

/**
 * Los tokens personales. Solo existen si `TOKENS_PERSONAS` nombra a alguien: sin lista no se registra ninguna ruta.
 * Nunca con «Ver como» ni «Actuar como». El valor de un token solo sale en la respuesta que lo crea.
 */
export function registrarTokens(
  app: FastifyInstance,
  deps: AuthDeps,
  limite: LimiteIp,
  bloqueo: BloqueoPorDireccion,
  personas: ReadonlySet<number>,
  apagadas: ReadonlySet<string>,
): void {
  if (personas.size === 0) return;
  const { db, ahora } = deps;

  /** ¿Está esta persona en `TOKENS_PERSONAS`? Se mira con el legacy: la lista lleva sus identificadores. */
  const enLista = async (correo: string) => {
    const ficha = await fichaLegacyDe(db, correo);
    return ficha !== null && personas.has(ficha.id);
  };

  /** Exige sesión, que no sea una suplantación y que la persona esté en la lista; si no, responde y devuelve `null`. */
  const requerir = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<Identidad | null> => {
    const identidad = await requerirSesion(deps, request, reply);
    if (!identidad) return null;
    if (identidad.suplantacion) {
      await reply.code(403).send({ error: SUPLANTANDO });
      return null;
    }
    if (!(await enLista(identidad.actorCorreo))) {
      await reply.code(403).send({ error: SIN_ACCESO });
      return null;
    }
    return identidad;
  };

  app.get("/api/tokens/catalogo", async (request, reply) => {
    const identidad = await requerir(request, reply);
    if (!identidad) return;
    const catalogo: CatalogoTokens = {
      aplicaciones: (await catalogoDe(db, identidad.actorCorreo, apagadas)).map((a) => ({
        ...a,
        partes: a.partes.map((p) => ({
          ...p,
          niveles: [...p.niveles],
          disponible: parteDisponible(a, p),
        })),
      })),
    };
    return reply.header("Cache-Control", "no-store").send(catalogo);
  });

  app.get("/api/tokens", async (request, reply) => {
    const identidad = await requerir(request, reply);
    if (!identidad) return;
    const momento = ahora();
    const filas = await db
      .selectFrom("tokens_personales")
      .select(["id", "nombre", "principio", "ambitos", "creado_en", "caduca_en", "ultimo_uso"])
      .where("usuario_id", "=", identidad.actorId)
      .where("retirado_en", "is", null)
      .where("caduca_en", ">", momento)
      .orderBy("creado_en", "desc")
      .orderBy("id", "desc")
      .execute();
    return reply
      .header("Cache-Control", "no-store")
      .send({ tokens: filas.map((f) => listado(f, momento)) });
  });

  app.get("/api/admin/tokens", async (request, reply) => {
    const identidad = await requerir(request, reply);
    if (!identidad) return;
    if (!identidad.actorEsAdmin) return reply.code(403).send({ error: SOLO_ADMIN });
    const momento = ahora();
    const filas = await db
      .selectFrom("tokens_personales as t")
      .innerJoin("usuarios as u", "u.id", "t.usuario_id")
      .select([
        "t.id",
        "t.nombre",
        "t.principio",
        "t.ambitos",
        "t.creado_en",
        "t.caduca_en",
        "t.ultimo_uso",
        "u.id as persona_id",
        "u.nombre as persona_nombre",
      ])
      .where("t.retirado_en", "is", null)
      .where("t.caduca_en", ">", momento)
      .orderBy("t.creado_en", "desc")
      .orderBy("t.id", "desc")
      .execute();
    const tokens: TokenAjeno[] = filas.map((f) => ({
      ...listado(f, momento),
      persona: { id: f.persona_id, nombre: f.persona_nombre },
    }));
    return reply.header("Cache-Control", "no-store").send({ tokens });
  });

  app.post("/api/tokens", async (request, reply) => {
    const identidad = await requerir(request, reply);
    if (!identidad) return;
    const entrada = crearTokenSchema.safeParse(request.body);
    if (!entrada.success) {
      const [problema] = entrada.error.issues;
      return reply
        .code(400)
        .send({ error: problema?.message ?? MENSAJE_AMBITOS, campo: problema?.path[0] });
    }
    const { nombre, dias, ambitos: pedidos, contrasena } = entrada.data;
    const ambitos = validarAmbitos(pedidos, await catalogoDe(db, identidad.actorCorreo, apagadas));
    if (!ambitos) return reply.code(400).send({ error: MENSAJE_AMBITOS, campo: "ambitos" });

    const creado = await confirmandoContrasena(
      deps,
      limite,
      bloqueo,
      request,
      reply,
      identidad,
      contrasena,
      INCORRECTA,
      async (trx, usuario, momento) => {
        // Otra vez, ya con su fila bloqueada: si entre tanto la han desactivado o ha perdido un permiso, no se crea.
        const siguen = validarAmbitos(ambitos, await catalogoDe(trx, usuario.email, apagadas));
        if (!siguen) return "sin_ambitos" as const;
        return crearToken(trx, {
          usuarioId: usuario.id,
          nombre,
          dias,
          ambitos: siguen,
          ahora: momento,
        });
      },
    );
    if (creado === undefined) return;
    if (creado === "sin_ambitos") {
      return reply.code(400).send({ error: MENSAJE_AMBITOS, campo: "ambitos" });
    }
    if (creado === null) return reply.code(409).send({ error: DEMASIADOS });
    const token: TokenCreado = {
      ...listado(
        {
          id: creado.id,
          nombre,
          principio: creado.principio,
          ambitos,
          creado_en: creado.creadoEn,
          caduca_en: creado.caducaEn,
          ultimo_uso: null,
        },
        creado.creadoEn,
      ),
      valor: creado.valor,
    };
    return reply.code(201).header("Cache-Control", "no-store").send(token);
  });

  app.post("/api/tokens/:id/retirar", async (request, reply) => {
    const identidad = await requerir(request, reply);
    if (!identidad) return;
    const ids = idSchema.safeParse(request.params);
    if (!ids.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const momento = ahora();
    const encontrado = await db.transaction().execute(async (trx) => {
      // Sin bloquear: de quién es no cambia nunca, y hace falta para saber qué filas bloquear primero.
      const token = await trx
        .selectFrom("tokens_personales")
        .select(["id", "usuario_id"])
        .where("id", "=", ids.data.id)
        .executeTakeFirst();
      // Quien no es el dueño ni administra no distingue un token ajeno de uno que no existe.
      const propio = token?.usuario_id === identidad.actorId;
      if (!token || !(propio || identidad.actorEsAdmin)) return false;
      // Las filas de las personas (la del dueño y la de quien retira, por orden de `id`) antes que la del token: es el
      // orden de quien cambia su contraseña, usa un enlace o desactiva a la persona. Al revés, si coinciden, la base
      // aborta a una de las dos.
      const personas = [...new Set([token.usuario_id, identidad.actorId])].sort((a, b) => a - b);
      for (const personaId of personas) {
        await trx
          .selectFrom("usuarios")
          .select("id")
          .where("id", "=", personaId)
          .forUpdate()
          .execute();
      }
      await trx
        .selectFrom("tokens_personales")
        .select("id")
        .where("id", "=", token.id)
        .forUpdate()
        .execute();
      await retirarToken(trx, token.id, {
        usuarioId: token.usuario_id,
        actorId: identidad.actorId,
        ahora: momento,
        motivo: propio ? "propietario" : "administrador",
      });
      return true;
    });
    if (!encontrado) return reply.code(404).send({ error: NO_EXISTE });
    return reply.code(204).send();
  });
}
