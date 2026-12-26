import type { ReactNode } from "react";

/** El menú lateral: el contenedor y su nombre para el lector de pantalla. Las secciones van dentro. */
export function Lateral({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <nav className="side" aria-label={etiqueta}>
      {children}
    </nav>
  );
}
