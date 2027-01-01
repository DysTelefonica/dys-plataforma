import { consultaExpedientesSchema } from "../../shared/expedientes";

/** What `registros/filtros.ts` needs to keep this search in the URL. */
export const BUSQUEDA = {
  ruta: "/expedientes",
  consulta: consultaExpedientesSchema,
  texto: { campo: "q", etiqueta: "Palabra clave" },
};
