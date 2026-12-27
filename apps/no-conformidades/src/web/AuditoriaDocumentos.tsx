import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router";
import type { Me } from "../shared/me";
import { fetchAuditorias } from "./api";
import { Documentos } from "./EdicionDocumentos";
import { PantallaEditable } from "./FichaEditable";
import { Preparando } from "./NuevaMarco";
import { descripcionAuditoria } from "./reglas-auditorias";

/** Los documentos propios de una auditoría, en su propia dirección. Salen de la lista, que los trae enteros. */
export function AuditoriaDocumentos({ me, caducada }: { me: Me; caducada: boolean }) {
  const { id } = useParams();
  const { state } = useLocation();
  const lista = useQuery({
    queryKey: ["auditorias", ""],
    queryFn: ({ signal }) => fetchAuditorias(new URLSearchParams(), signal),
  });
  const auditoria = lista.data?.items.find((a) => String(a.id) === id);
  return (
    <>
      <p>
        <Link to={{ pathname: "/auditorias", search: state?.busqueda }}>
          Volver a las auditorías
        </Link>
      </p>
      <div>
        <h1>{auditoria?.nombre ?? "Documentos de una auditoría"}</h1>
        {auditoria && <p className="sub">{descripcionAuditoria(auditoria)}</p>}
      </div>
      <Preparando
        consultas={[lista]}
        caducada={caducada}
        fallo="No se han podido cargar los documentos."
      />
      {lista.data && !auditoria && (
        <p className="note amb" role="alert">
          <b>Esa auditoría no existe o ya no está.</b>
        </p>
      )}
      {auditoria && (
        <PantallaEditable key={auditoria.id} me={me}>
          <section className="card panel" aria-label="Documentos de la auditoría">
            <Documentos
              dueno={{
                base: "auditorias",
                id: auditoria.id,
                codigo: auditoria.nombre,
                tareas: [],
              }}
              documentos={auditoria.documentos}
              titulo="Documentos de la auditoría"
              ayuda="Solo los de la propia auditoría. Los de cada no conformidad están en su ficha."
              vacio="Todavía no tiene documentos."
            />
          </section>
        </PantallaEditable>
      )}
    </>
  );
}
