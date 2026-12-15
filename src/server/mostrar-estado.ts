import type { FastifyInstance } from "fastify";
import type { Kysely } from "kysely";
import { guardarMostrarEstadoSchema, type MostrarEstado } from "../shared/mostrar-estado.js";
import type { Database } from "./db.js";

/** Los dos valores que el legacy guarda en `MostrarEstado` (Text(2)). */
const VALOR = { si: "Sí", no: "No" } as const;
const SIN_USUARIO_RED =
  "Tu usuario no tiene un usuario de red asociado: no se puede guardar «Mostrar estado».";

/**
 * Preferencia «Mostrar estado» por persona, en `TbConfMostrarEstado`, como el legacy
 * (`RegistrarMostrarEstado`, `FUNCIONES UTILES.bas:3503-3560`; lectura `getMostrarEstado`,
 * `constructor.bas:5128-5160`):
 * - la fila se busca por `UsuarioRed` sin distinguir mayúsculas (Jet) y la primera es la que cuenta;
 * - sin fila el valor es «Sí» (`Variables Globales.bas:458-463`); lo que no es «Sí» cuenta como No;
 * - guardar actualiza la fila o inserta una nueva; si el valor ya es el guardado, no escribe.
 */
export function registrarMostrarEstado(app: FastifyInstance, db: Kysely<Database>): void {
  const ruta = "/api/preferencias/mostrar-estado";
  const identidadDe = (request: { identidad: { usuarioRed: string | null } | null }) => {
    if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    return request.identidad;
  };
  const filaDe = (usuarioRed: string) =>
    db
      .selectFrom("expedientes_legacy.tbconfmostrarestado")
      .select(["id", "mostrarestado"])
      .where((eb) => eb(eb.fn("lower", ["usuariored"]), "=", usuarioRed.toLowerCase()))
      .orderBy("id")
      .limit(1)
      .executeTakeFirst();

  app.get(ruta, async (request): Promise<MostrarEstado> => {
    const { usuarioRed } = identidadDe(request);
    const fila = usuarioRed ? await filaDe(usuarioRed) : undefined;
    return { mostrarEstado: fila ? fila.mostrarestado === VALOR.si : true, guardado: !!fila };
  });

  app.put(ruta, async (request, reply): Promise<MostrarEstado | undefined> => {
    const { usuarioRed } = identidadDe(request);
    if (!usuarioRed) return reply.code(409).send({ error: SIN_USUARIO_RED });
    const parsed = guardarMostrarEstadoSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Valor no válido: mostrarEstado debe ser sí o no." });
    }
    const { mostrarEstado } = parsed.data;
    const valor = mostrarEstado ? VALOR.si : VALOR.no;
    const fila = await filaDe(usuarioRed);
    if (!fila) {
      await db
        .insertInto("expedientes_legacy.tbconfmostrarestado")
        .values({ usuariored: usuarioRed, mostrarestado: valor })
        .execute();
    } else if (fila.mostrarestado !== valor) {
      await db
        .updateTable("expedientes_legacy.tbconfmostrarestado")
        .set({ mostrarestado: valor })
        .where("id", "=", fila.id)
        .execute();
    }
    return { mostrarEstado, guardado: true };
  });
}
