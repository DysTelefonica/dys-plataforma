import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { Link, type To, useLocation } from "react-router";
import { fetchPeticion } from "../api";
import { SesionCaducada } from "../SesionCaducada";
import { estadoDe, Fallo } from "../solicitudes/FichaSolicitud";
import { DatosPeticion } from "./DatosPeticion";

type Props = {
  id: string;
  /** The list, with its filters. */
  lista: To;
  /** Somebody already says that the session expired. */
  caducada: boolean;
};

/** Record of a petición de sub-suministrador (`frmPeticionSub` at 26be0a2), read only. */
export function FichaPeticion({ id, lista, caducada }: Props) {
  const { pathname, search } = useLocation();
  const titulo = useRef<HTMLHeadingElement>(null);
  const idTitulo = useId();
  const peticion = useQuery({
    queryKey: ["peticion", id],
    queryFn: ({ signal }) => fetchPeticion(id, signal),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: each petition that opens takes the focus.
  useEffect(() => titulo.current?.focus(), [id]);

  const p = peticion.data;
  return (
    <section className="sol-ficha" aria-labelledby={idTitulo}>
      <div className="sol-ficha-cabecera">
        <h2 id={idTitulo} ref={titulo} tabIndex={-1}>
          {p ? `Petición ${p.id}` : "Petición"}
        </h2>
        <Link className="btn sm" to={lista}>
          Cerrar la ficha
        </Link>
      </div>
      <p role="status" className={p ? "sr" : "sub"}>
        {p ? `Petición ${p.id} cargada.` : peticion.isPending && "Cargando la petición…"}
      </p>
      {estadoDe(peticion.error) === 401 && !caducada && <SesionCaducada />}
      {peticion.error && (
        <Fallo error={peticion.error} que="la petición" reintentar={peticion.refetch} />
      )}
      {p && (
        <>
          <DatosPeticion peticion={p} />
          <p>
            <Link
              className="btn sm"
              to={`/expedientes/${p.idExpediente}`}
              state={{ desde: `${pathname}${search}` }}
            >
              Ver expediente
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
