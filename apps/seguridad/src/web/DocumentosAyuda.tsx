import { useQuery } from "@tanstack/react-query";
import type { PantallaConAyuda } from "../shared/ficha";
import { fetchAyudaDocumental, urlDescargaAyuda } from "./api";
import { Icon } from "./Icon";

/** Links to the help documents of a screen. Without any, or if they cannot be read, nothing is shown. */
export function DocumentosAyuda({ pantalla, tipo }: { pantalla: PantallaConAyuda; tipo?: number }) {
  const { data } = useQuery({
    queryKey: ["ayuda-documental", pantalla, tipo],
    queryFn: ({ signal }) => fetchAyudaDocumental(pantalla, tipo, signal),
    staleTime: 5 * 60_000,
  });
  if (!data?.documentos.length) return null;

  return (
    <section className="documentos-ayuda" aria-label="Documentación de ayuda">
      <span className="campo-ayuda">Documentación de ayuda:</span>
      {data.documentos.map(({ formulario, archivo }) => (
        <a
          key={archivo}
          href={urlDescargaAyuda(formulario, archivo)}
          download
          className="btn btn-compacto"
        >
          <Icon nombre="download" tam="sm" />
          <span>{archivo}</span>
        </a>
      ))}
    </section>
  );
}
