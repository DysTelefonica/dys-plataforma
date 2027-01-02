import { lazy, Suspense } from "react";
import type { Me } from "../shared/auth";

// The painted screens are only loaded when one of them is opened.
const PaginaPendiente = lazy(() =>
  import("./PaginaPendiente").then((modulo) => ({ default: modulo.PaginaPendiente })),
);

/** A screen that the web does not have yet (`/pantallas/:clave`). */
export const PaginaPantalla = ({ me }: { me: Me }) => (
  <Suspense fallback={<p role="status">Cargando la pantalla…</p>}>
    <PaginaPendiente me={me} />
  </Suspense>
);
