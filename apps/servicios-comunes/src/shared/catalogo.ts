import { z } from "zod";

/**
 * Catálogo de funciones de una aplicación (`catalogo/<app>.json`): lo que ve la persona usuaria y nada más. Se genera
 * fuera de este repositorio y no se escribe a mano. Es estricto: un campo de más es un error, no se ignora.
 */
const texto = z.string().min(1);

export const catalogoSchema = z
  .strictObject({
    app: texto,
    nombre: texto,
    version: texto,
    fecha: z.iso.date(),
    /** SHA-256 del catálogo completo del que sale. */
    huella: z.string().regex(/^[0-9a-f]{64}$/),
    areas: z.array(z.strictObject({ id: texto, nombre: texto })).min(1),
    funciones: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[A-Z]+-\d{3}$/),
          area: texto,
          nombre: texto,
          descripcion: texto,
          donde: texto,
          quien: texto,
          uso: texto,
        }),
      )
      .min(1),
  })
  .superRefine((catalogo, ctx) => {
    const areas = new Set(catalogo.areas.map((a) => a.id));
    if (areas.size !== catalogo.areas.length) {
      ctx.addIssue({ code: "custom", path: ["areas"], message: "área repetida" });
    }
    const vistas = new Set<string>();
    catalogo.funciones.forEach((f, i) => {
      if (vistas.has(f.id)) {
        ctx.addIssue({ code: "custom", path: ["funciones", i, "id"], message: "id repetido" });
      }
      if (!areas.has(f.area)) {
        ctx.addIssue({
          code: "custom",
          path: ["funciones", i, "area"],
          message: "área desconocida",
        });
      }
      vistas.add(f.id);
    });
  });
export type Catalogo = z.infer<typeof catalogoSchema>;
