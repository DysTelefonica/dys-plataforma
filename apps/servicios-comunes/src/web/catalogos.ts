import { queryOptions } from "@tanstack/react-query";
import { api } from "./cliente";

/** Los catálogos que la persona puede responder: los pide la pantalla del catálogo y el menú lateral. */
export const catalogosPropios = () =>
  queryOptions({
    queryKey: ["catalogos"],
    queryFn: ({ signal }) => api.catalogos(signal),
  });
