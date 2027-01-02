import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { FichaNc, RiesgosExpediente as Riesgos } from "../shared/ficha-proyecto";
import { fetchRiesgos } from "./api-ficha";
import { Dialogo } from "./Dialogo";
import { Preparando } from "./Formulario";
import { Pendientes } from "./pendientes/Pendientes";

const Marca = ({ color, children }: { color: "amb" | "blu"; children: string }) => (
  <>
    {" "}
    <span className={`badge b-${color}`}>{children}</span>
  </>
);

/** Un riesgo, con si está asociado y por qué, aun estándolo, no está entre los que se ofrecen. */
export const Riesgo = (r: FichaNc["general"]["riesgos"][number] & { asociado?: boolean }) => (
  <>
    {`${r.codigo || "Sin código"} ${r.descripcion}`.trim()}
    {r.asociado && <Marca color="blu">Asociado</Marca>}
    {r.retirado && <Marca color="amb">Retirado</Marca>}
    {r.otraEdicion && <Marca color="amb">No es de la última edición del expediente</Marca>}
  </>
);

const Lista = ({ titulo, riesgos }: { titulo: string; riesgos: Riesgos["items"] }) => (
  <div className="bloque">
    <h3>{titulo}</h3>
    <ul className="documentos">
      {riesgos.map((r) => (
        <li key={r.id}>
          <Riesgo {...r} />
        </li>
      ))}
    </ul>
  </div>
);

const SIN_CANDIDATOS = {
  expediente: "La no conformidad no tiene expediente.",
  ediciones: "El expediente no tiene proyectos con ediciones en Gestión de Riesgos.",
  riesgos: "La última edición del expediente no tiene riesgos sin retirar.",
};

/** Los que se ofrecen y, aparte, los demás que tiene asociados la no conformidad. */
function ListaRiesgos({ falta, items }: Riesgos) {
  const candidatos = items.filter((r) => r.candidato);
  const otros = items.filter((r) => !r.candidato);
  return (
    <>
      {candidatos.length > 0 ? (
        <Lista titulo="Riesgos de la última edición" riesgos={candidatos} />
      ) : (
        <p className="note amb">{SIN_CANDIDATOS[falta ?? "riesgos"]}</p>
      )}
      {otros.length > 0 && <Lista titulo="Otros riesgos asociados" riesgos={otros} />}
    </>
  );
}

function Ventana({ nc, cerrar }: { nc: number; cerrar: () => void }) {
  const { data, error, refetch } = useQuery({
    queryKey: ["edicion", "riesgos", nc],
    queryFn: ({ signal }) => fetchRiesgos(nc, signal),
    gcTime: 0,
  });
  return (
    <Dialogo
      titulo="Riesgos del expediente"
      texto="Los de su última edición, contando todos sus proyectos y sin los retirados, y los demás que tiene asociados esta no conformidad."
      no="Cerrar"
      onNo={cerrar}
    >
      {data && <ListaRiesgos {...data} />}
      <Pendientes etiqueta="Cambiar los riesgos asociados" lugar="riesgos" />
      {!data && <Preparando error={error} reintentar={() => void refetch()} />}
    </Dialogo>
  );
}

/** En la ficha: el botón que enseña los riesgos del expediente. Solo para Calidad y administradores. */
export function RiesgosExpediente({ nc }: { nc: number }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div>
      <button type="button" className="ver" onClick={() => setAbierta(true)}>
        Ver los riesgos del expediente
      </button>
      {abierta && <Ventana nc={nc} cerrar={() => setAbierta(false)} />}
    </div>
  );
}
