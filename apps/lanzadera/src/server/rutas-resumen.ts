import type { FastifyInstance } from "fastify";
import { type Resumen, resumenAppSchema } from "../shared/resumen.js";
import { type AuthDeps, requerirSesion } from "./auth.js";
import type { ProveedorResumen } from "./resumen.js";

export function registrarResumen(
  app: FastifyInstance,
  deps: AuthDeps,
  proveedor: ProveedorResumen,
): void {
  const { db, ahora } = deps;

  app.get("/api/resumen", async (request, reply): Promise<Resumen | undefined> => {
    const sesion = await requerirSesion(deps, request, reply);
    if (!sesion) return undefined;
    const ahoraMs = ahora();

    const propias = await db
      .selectFrom("accesos as x")
      .innerJoin("aplicaciones as a", "a.id", "x.aplicacion_id")
      .select("a.clave")
      .where("x.usuario_id", "=", sesion.efectivoId)
      .orderBy("a.id")
      .execute();

    const aplicaciones = await Promise.all(
      propias.map(async ({ clave }) => {
        try {
          return resumenAppSchema.parse(await proveedor.obtener(clave, ahoraMs));
        } catch (error) {
          request.log.warn({ err: error, clave }, "resumen no disponible");
          return resumenAppSchema.parse({
            clave,
            estado: "no_disponible",
            ultimaLectura: null,
            destacados: [],
          });
        }
      }),
    );
    return { generadoEn: ahoraMs.toISOString(), aplicaciones };
  });
}
