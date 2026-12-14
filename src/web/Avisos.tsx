import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { fetchAvisos, marcarAvisoLeido } from "./api";
import { Icon } from "./Icon";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

/** Campana de la cabecera: cuenta de avisos sin leer y un panel con los recientes. */
export function Avisos() {
  const queryClient = useQueryClient();
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const { data } = useQuery({
    queryKey: ["avisos"],
    queryFn: fetchAvisos,
    refetchInterval: 60_000,
  });
  const leer = useMutation({
    mutationFn: marcarAvisoLeido,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["avisos"] }),
  });

  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    const alHacerClic = (evento: MouseEvent) => {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false);
    };
    document.addEventListener("keydown", alPulsar);
    document.addEventListener("mousedown", alHacerClic);
    return () => {
      document.removeEventListener("keydown", alPulsar);
      document.removeEventListener("mousedown", alHacerClic);
    };
  }, [abierto]);

  const noLeidos = data?.noLeidos ?? 0;
  return (
    <div className="avisos" ref={contenedor}>
      <button
        className="iconbtn"
        type="button"
        aria-expanded={abierto}
        aria-controls="panel-avisos"
        onClick={() => setAbierto((a) => !a)}
        title="Notificaciones"
      >
        <Icon nombre="bell" />
        {noLeidos > 0 && (
          <span className="avisos-n" aria-hidden="true">
            {noLeidos}
          </span>
        )}
        <span className="sr">Notificaciones{noLeidos > 0 ? `: ${noLeidos} sin leer` : ""}</span>
      </button>
      {abierto && (
        <section className="avisos-panel" id="panel-avisos" aria-label="Notificaciones">
          {!data || data.avisos.length === 0 ? (
            <p className="avisos-vacio">No tienes avisos.</p>
          ) : (
            <ul>
              {data.avisos.map((a) => (
                <li key={a.id} className={a.leido ? "leido" : undefined}>
                  <p>{a.texto}</p>
                  <time dateTime={a.momento}>{fecha(a.momento)}</time>
                  {!a.leido && (
                    <button
                      type="button"
                      onClick={() => leer.mutate(a.id)}
                      disabled={leer.isPending}
                    >
                      Marcar como leído
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {leer.isError && <p role="alert">No se ha podido marcar el aviso. Inténtalo de nuevo.</p>}
        </section>
      )}
    </div>
  );
}
