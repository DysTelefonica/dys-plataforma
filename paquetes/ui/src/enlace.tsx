import type { ReactNode } from "react";

export type PropsEnlace = {
  destino: string;
  /** Solo es el enlace activo si la dirección coincide entera, no por prefijo. */
  exacto?: boolean;
  className?: string;
  ariaLabel?: string;
  children: ReactNode;
};

/** Cómo pinta una aplicación sus enlaces del marco; quien use un enrutador pasa el suyo. */
export type Enlace = (props: PropsEnlace) => ReactNode;

/** El enlace de siempre: un `<a href>`. */
export const enlaceHtml: Enlace = ({ destino, className, ariaLabel, children }) => (
  <a className={className} href={destino} aria-label={ariaLabel}>
    {children}
  </a>
);
