import { estadoGestionSchema, type FiltrosGestiones } from "../shared/gestiones";
import type { Me } from "../shared/me";

type Persona = Pick<Me, "nombre" | "rol">;

/** Everyone starts with active projects; Técnico and Calidad also start with their own ones. */
const filtrosIniciales = ({ nombre, rol }: Persona): FiltrosGestiones => ({
  q: "",
  estado: "activas",
  responsable: rol === "tecnico" ? nombre : "",
  calidad: rol === "calidad" ? nombre : "",
});

/** A parameter missing from the URL means the initial filter; an empty one, a filter removed on purpose. */
export function leerFiltros(params: URLSearchParams, persona: Persona): FiltrosGestiones {
  const iniciales = filtrosIniciales(persona);
  const estado = estadoGestionSchema.safeParse(params.get("estado"));
  return {
    q: params.get("q") ?? iniciales.q,
    estado: estado.success ? estado.data : iniciales.estado,
    responsable: params.get("responsable") ?? iniciales.responsable,
    calidad: params.get("calidad") ?? iniciales.calidad,
  };
}

/** Writes only what differs from the initial filters. */
export function escribirFiltros(filtros: FiltrosGestiones, persona: Persona): URLSearchParams {
  const iniciales = filtrosIniciales(persona);
  const params = new URLSearchParams();
  for (const clave of ["q", "estado", "responsable", "calidad"] as const) {
    if (filtros[clave] !== iniciales[clave]) params.set(clave, filtros[clave]);
  }
  return params;
}
