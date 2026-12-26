import type { ReactNode } from "react";

/** Una lista del menú lateral, con su título si lo tiene; las entradas (`<li>`) van dentro. */
export function SeccionLateral({
  titulo,
  claseTitulo,
  id,
  etiqueta,
  children,
}: {
  titulo?: string;
  /** Se añade a la clase del título. */
  claseTitulo?: string;
  /** Con título, la lista se nombra por él; sin él no hace falta. */
  id?: string;
  /** Nombre de la lista cuando no tiene título. */
  etiqueta?: string;
  children: ReactNode;
}) {
  return (
    <>
      {titulo !== undefined && (
        <p className={claseTitulo ? `eyebrow ${claseTitulo}` : "eyebrow"} id={id}>
          {titulo}
        </p>
      )}
      <ul aria-labelledby={titulo !== undefined ? id : undefined} aria-label={etiqueta}>
        {children}
      </ul>
    </>
  );
}
