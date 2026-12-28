import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type AuthDeps, crearLimiteIp, demasiadosIntentos } from "./auth.js";
import { type ConfigEnlaceCorreo, enviarEnlacePorCorreo } from "./enlace-correo.js";

/** Pedidos de enlace por dirección y ventana (la de los fallos de acceso, 15 minutos): su propio presupuesto. */
export const MAX_OLVIDOS_IP = 20;

const olvidoSchema = z.object({ email: z.string().trim().min(1).max(254) });
const FALTA_CORREO = "Escriba su correo electrónico.";

/**
 * Lo que la página de acceso necesita saber, y «He olvidado mi contraseña». Sin la función encendida, la segunda ruta no
 * existe. La respuesta no depende de la cuenta ni espera al trabajo, que sigue en `trabajos` hasta que la aplicación se
 * cierra: la cuenta solo se ve en la cola y en la base, nunca en lo que contesta ni en cuánto tarda.
 */
export function registrarOlvido(
  app: FastifyInstance,
  deps: AuthDeps,
  enlaceCorreo: ConfigEnlaceCorreo | undefined,
  trabajos: Set<Promise<void>>,
): void {
  const { db, ahora, correo } = deps;

  app.get("/api/auth/opciones", async (_request, reply) =>
    reply.header("Cache-Control", "no-store").send({ enlacePorCorreo: enlaceCorreo !== undefined }),
  );
  if (!enlaceCorreo) return;
  const config = enlaceCorreo;

  const limite = crearLimiteIp(MAX_OLVIDOS_IP);

  /** Solo sale un enlace para una persona con cuenta, activa y que no administra; el resto, nada y sin decirlo. */
  async function atender(email: string, momento: Date): Promise<void> {
    const persona = await db
      .selectFrom("usuarios")
      .select("id")
      .where("email", "=", email.toLowerCase())
      .executeTakeFirst();
    if (!persona) return;
    await enviarEnlacePorCorreo(db, correo, config, {
      usuarioId: persona.id,
      actorId: null,
      ahora: momento,
      enPruebasALaPersona: true,
    });
  }

  app.post("/api/auth/olvido", async (request, reply) => {
    const momento = ahora();
    // Todo pedido cuenta, sea de quien sea; a diferencia de los fallos de acceso, ninguno se devuelve.
    if (limite.superado(request.ip, momento.getTime())) return demasiadosIntentos(reply);
    limite.anotar(request.ip, momento.getTime());
    const entrada = olvidoSchema.safeParse(request.body);
    if (!entrada.success) return reply.code(400).send({ error: FALTA_CORREO });

    const trabajo = atender(entrada.data.email, momento)
      // Solo el nombre del suceso: ni la dirección, ni el enlace, ni el error, que podría llevarlos.
      .catch(() =>
        correo.log.error("enlace_correo.fallo", "Access link e-mail could not be queued"),
      )
      .finally(() => trabajos.delete(trabajo));
    trabajos.add(trabajo);
    return reply.code(202).header("Cache-Control", "no-store").send({ recibido: true });
  });
}
