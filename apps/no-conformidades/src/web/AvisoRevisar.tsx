import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { ABIERTAS, type ConsultaNc } from "../shared/nc-proyecto";
import { PENDIENTES } from "../shared/seguimiento";
import { fetchSeguimiento } from "./api";
import { BUSQUEDA_NC } from "./filtros-nc";

/** Los filtros de la búsqueda que Seguimiento también tiene, con el nombre que llevan allí. */
const EN_SEGUIMIENTO = {
  jefe: "responsable",
  calidad: "calidad",
  expediente: "expediente",
} as const;

/**
 * «Abiertas» no trae todas las que hay que revisar (D-16): dice cuántas son, con la consulta de Seguimiento y los mismos
 * filtros. Con un filtro que Seguimiento no tiene no sale, porque el número no sería el de la lista. Si falla, tampoco.
 */
export function AvisoRevisar({ consulta }: { consulta: ConsultaNc | undefined }) {
  const filtros = new URLSearchParams();
  let equivale = consulta?.estado === ABIERTAS;
  for (const clave of BUSQUEDA_NC.claves) {
    const valor = consulta?.[clave];
    if (!valor || clave === "estado") continue;
    if (clave in EN_SEGUIMIENTO) {
      filtros.set(EN_SEGUIMIENTO[clave as keyof typeof EN_SEGUIMIENTO], String(valor));
    } else equivale = false;
  }
  const peticion = new URLSearchParams(filtros);
  peticion.set("estado", PENDIENTES);
  const { data } = useQuery({
    queryKey: ["seguimiento", "proyecto", "revision", peticion.toString()],
    queryFn: ({ signal }) => fetchSeguimiento.revision("proyecto", peticion, signal),
    enabled: equivale,
  });
  if (!equivale || !data?.total) return null;
  filtros.set("vista", "revision");
  return (
    <p className="note amb">
      Hay {data.total.toLocaleString("es-ES")} {data.total === 1 ? "pendiente" : "pendientes"} de
      revisar.{" "}
      <Link to={{ pathname: "/seguimiento", search: filtros.toString() }}>
        {data.total === 1 ? "Verla" : "Verlas"} en Seguimiento
      </Link>
    </p>
  );
}
