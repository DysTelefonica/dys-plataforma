import {
  type ConsultaExpedientes,
  consultaExpedientesSchema,
  PAGINA_DEFECTO,
} from "../shared/expedientes";

/** Lo que la dirección no dice, es el valor por defecto: así los enlaces de las tarjetas son cortos. */
const DEFECTOS: Partial<Record<keyof ConsultaExpedientes, unknown>> = {
  page: 1,
  size: PAGINA_DEFECTO,
  sort: "codigo",
  dir: "asc",
};

/** Lee la consulta de la dirección; si no es válida, vuelve a los valores por defecto y lo avisa. */
export function leerConsulta(params: URLSearchParams): {
  consulta: ConsultaExpedientes;
  invalida: boolean;
} {
  const parsed = consultaExpedientesSchema.safeParse(Object.fromEntries(params));
  if (parsed.success) return { consulta: parsed.data, invalida: false };
  return { consulta: consultaExpedientesSchema.parse({}), invalida: true };
}

/** La consulta como parámetros de dirección (y de API), sin los valores por defecto ni los vacíos. */
export function escribirConsulta(consulta: ConsultaExpedientes): URLSearchParams {
  const params = new URLSearchParams();
  for (const [clave, valor] of Object.entries(consulta)) {
    if (
      valor === undefined ||
      valor === "" ||
      valor === DEFECTOS[clave as keyof ConsultaExpedientes]
    ) {
      continue;
    }
    params.set(clave, String(valor));
  }
  return params;
}
