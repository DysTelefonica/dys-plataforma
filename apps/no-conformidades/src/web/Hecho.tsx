import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

/** Lo que deja en la dirección la pantalla que acaba de grabar. */
export type EstadoHecho = {
  hecho: string;
  /** Lo que ha cambiado además. */
  ademas?: string | undefined;
  /** La que se acaba de crear, si no es la de esta página. */
  nueva?: { id: number; codigo: string };
};

/** Lo que acaba de hacer la pantalla de la que se viene. Una sola vez: al recargar ya no sale. */
export function Hecho() {
  const { pathname, search, state } = useLocation();
  const navegar = useNavigate();
  const [alLlegar] = useState<Partial<EstadoHecho>>(state ?? {});
  const { hecho, ademas, nueva, ...demas } = alLlegar;
  const aviso = useRef<HTMLParagraphElement>(null);
  // Solo al llegar: después, la dirección cambia con los filtros.
  // biome-ignore lint/correctness/useExhaustiveDependencies: es lo que había al llegar.
  useEffect(() => {
    if (!hecho) return;
    aviso.current?.focus();
    void navegar({ pathname, search }, { replace: true, state: demas });
  }, []);
  return (
    hecho && (
      <p className="note grn" role="status" tabIndex={-1} ref={aviso}>
        <b>{hecho}</b>
        {ademas && <span> {ademas}</span>}
        {nueva && (
          <>
            {" "}
            <Link to={`/proyecto/${nueva.id}`}>Abrir {nueva.codigo}</Link>
          </>
        )}
      </p>
    )
  );
}
