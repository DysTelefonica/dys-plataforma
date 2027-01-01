import { useQuery } from "@tanstack/react-query";
import type { ResumenAplicacion } from "../shared/aplicaciones";
import { ApiError, fetchUsoAplicacion } from "./api";
import { Dialogo } from "./Dialogo";

const ENTRADA = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

/** Quién usa una aplicación, de solo lectura: las sesiones abiertas que han entrado en ella. */
export function DialogoUso({
  aplicacion,
  onCerrar,
}: {
  aplicacion: ResumenAplicacion;
  onCerrar: () => void;
}) {
  const uso = useQuery({
    queryKey: ["aplicacion", aplicacion.id, "uso"],
    queryFn: () => fetchUsoAplicacion(aplicacion.id),
    gcTime: 0,
  });
  const personas = uso.data?.estado === "web" ? uso.data.personas : null;
  return (
    <Dialogo icono="users" titulo={`Quién usa ${aplicacion.nombre}`} onCerrar={onCerrar}>
      <div className="db">
        {uso.isPending && <p className="hint">Cargando…</p>}
        {uso.isError && (
          <p className="err" role="alert">
            {uso.error instanceof ApiError
              ? uso.error.message
              : "No se ha podido consultar quién usa la aplicación."}
          </p>
        )}
        {uso.data?.estado === "access" && (
          <p>
            Esta aplicación sigue en Access: quién la usa se consulta en la Lanzadera de Access.
          </p>
        )}
        {personas && (
          <p className="hint">
            Personas con la sesión abierta en la Lanzadera que han entrado en esta aplicación; no
            asegura que la estén usando en este instante.
          </p>
        )}
        {personas?.length === 0 && (
          <p>Nadie con la sesión abierta ha entrado en esta aplicación.</p>
        )}
        {personas && personas.length > 0 && (
          <div className="tblw">
            <table className="tbl aplicaciones">
              <caption className="sr">Personas que usan {aplicacion.nombre}</caption>
              <thead>
                <tr>
                  <th scope="col">Nombre</th>
                  <th scope="col">Correo</th>
                  <th scope="col">Última entrada</th>
                </tr>
              </thead>
              <tbody>
                {personas.map((p) => (
                  <tr key={p.correo}>
                    <td data-l="Nombre">
                      <b>{p.nombre}</b>
                      {p.suplantacion && (
                        <span className="s2">
                          {p.suplantacion.modo === "actuar" ? "Actuando por" : "Viendo como"}{" "}
                          {p.suplantacion.nombre}
                        </span>
                      )}
                    </td>
                    <td data-l="Correo">{p.correo}</td>
                    <td data-l="Última entrada">{ENTRADA.format(new Date(p.ultimaEntrada))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}
