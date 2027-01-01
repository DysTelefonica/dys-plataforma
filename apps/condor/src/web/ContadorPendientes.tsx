import { useQuery } from "@tanstack/react-query";
import { fetchSolicitudes } from "./api";

/** The list of «Tareas pendientes», asking for the smallest page: only its total counts. */
const RUTA = "/api/solicitudes?porPagina=1&soloPendientes=true";

/** As `lblContadorTareas` of the Access: only the number, and nothing with zero or if it cannot be counted. */
export function ContadorPendientes() {
  const { data, isError } = useQuery({
    queryKey: ["solicitudes", RUTA],
    queryFn: ({ signal }) => fetchSolicitudes(RUTA, signal),
  });
  if (isError || !data?.total) return null;
  // The space separates the name from the number in the accessible name of the link.
  return (
    <>
      {" "}
      <span className="badge b-red num">{data.total.toLocaleString("es-ES")}</span>
    </>
  );
}
