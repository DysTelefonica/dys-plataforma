import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { RecienCreada } from "./AvisoDeAlta";

/** Lo que deja en la dirección la pantalla que acaba de grabar. */
export type EstadoHecho = RecienCreada & {
  hecho: string;
  /** Lo que ha cambiado además. */
  ademas?: string | undefined;
  /** Algo que hay que mirar, aunque se haya grabado. */
  atencion?: string | null | undefined;
  /** La que se acaba de crear, si no es la de esta página. */
  nueva?: { id: number; codigo: string };
};

export type LoHecho = EstadoHecho & {
  /** Si no se ha hecho: `amb`, hay que mirarlo; `red`, ha fallado. */
  tono?: "amb" | "red";
};

/** Recibe el foco: así se ve y lo dicen los lectores de pantalla, esté donde esté lo que se ha pulsado. */
export function Hecho({ hecho, ademas, nueva, atencion, tono }: LoHecho) {
  const aviso = useRef<HTMLDivElement & HTMLParagraphElement>(null);
  useEffect(() => aviso.current?.focus(), []);
  const estado = { role: "status", tabIndex: -1, ref: aviso };
  const texto = (
    <>
      <b>{hecho}</b>
      {ademas && <span> {ademas}</span>}
      {nueva && (
        <>
          {" "}
          <Link to={`/proyecto/${nueva.id}`}>Abrir {nueva.codigo}</Link>
        </>
      )}
    </>
  );
  if (!atencion) {
    return (
      <p className={`note ${tono ?? "grn"}`} {...estado}>
        {texto}
      </p>
    );
  }
  return (
    <div className="hecho" {...estado}>
      <p className="note grn">{texto}</p>
      <p className="note amb">
        <b>{atencion}</b>
      </p>
    </div>
  );
}

/** Lo que acaba de hacer la pantalla de la que se viene. Una sola vez: al recargar ya no sale. */
export function HechoAlLlegar() {
  const { pathname, search, state } = useLocation();
  const navegar = useNavigate();
  const [alLlegar] = useState<Partial<EstadoHecho>>(state ?? {});
  // `recienCreada` tampoco se queda: al volver atrás no se avisa otra vez (AvisoDeAlta.tsx).
  const { hecho, ademas, atencion, nueva, recienCreada: _, ...demas } = alLlegar;
  // Solo al llegar: después, la dirección cambia con los filtros.
  // biome-ignore lint/correctness/useExhaustiveDependencies: es lo que había al llegar.
  useEffect(() => {
    if (hecho) void navegar({ pathname, search }, { replace: true, state: demas });
  }, []);
  return hecho && <Hecho {...{ hecho, ademas, atencion }} {...(nueva && { nueva })} />;
}
