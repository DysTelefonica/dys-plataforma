import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useLocation, useParams } from "react-router";
import { fetchExpediente } from "../api";
import { SesionCaducada } from "../SesionCaducada";
import { estadoDe, Fallo } from "../solicitudes/FichaSolicitud";
import { o } from "../solicitudes/formato";
import { DatosExpediente } from "./DatosExpediente";

/** Record of an expediente (`frmDetalleExpediente` at 26be0a2), read only. The server decides who opens each one. */
export function PaginaExpediente({ caducada }: { caducada: boolean }) {
  const { id = "" } = useParams();
  // The petition or the search it was opened from. A shared link has none.
  const desde = (useLocation().state as { desde?: unknown } | null)?.desde;
  const titulo = useRef<HTMLHeadingElement>(null);
  const expediente = useQuery({
    queryKey: ["expediente", id],
    queryFn: ({ signal }) => fetchExpediente(id, signal),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: each expediente that opens takes the focus.
  useEffect(() => titulo.current?.focus(), [id]);

  const e = expediente.data;
  const nombre = e && `Expediente ${o(e.codigo, String(e.id))}`;
  return (
    <>
      <h1 ref={titulo} tabIndex={-1}>
        {nombre ?? "Expediente"}
      </h1>
      <p>
        {typeof desde === "string" ? (
          <Link className="btn sm" to={desde} state={{ abierto: id }}>
            {desde.startsWith("/expedientes") ? "Volver a la búsqueda" : "Volver a la petición"}
          </Link>
        ) : (
          <Link className="btn sm" to="/peticiones">
            Ir a las peticiones
          </Link>
        )}
      </p>
      <p role="status" className={e ? "sr" : "sub"}>
        {e ? `${nombre} cargado.` : expediente.isPending && "Cargando el expediente…"}
      </p>
      {estadoDe(expediente.error) === 401 && !caducada && <SesionCaducada />}
      {expediente.error && (
        <Fallo error={expediente.error} que="el expediente" reintentar={expediente.refetch} />
      )}
      {e && (
        <section className="sol-ficha" aria-label="Datos del expediente">
          <DatosExpediente expediente={e} />
        </section>
      )}
    </>
  );
}
