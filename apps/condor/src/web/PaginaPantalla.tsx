import { lazy, Suspense } from "react";
import type { Me } from "../shared/me";

// The painted screens are only loaded when one of them is opened.
const PaginaPendiente = lazy(() =>
  import("./PaginaPendiente").then((modulo) => ({ default: modulo.PaginaPendiente })),
);

/** A screen that the web does not have yet, with its description apart from the rest of the application. */
export function PaginaPantalla({ me }: { me: Me }) {
  return (
    <Suspense fallback={<p role="status">Cargando la pantalla…</p>}>
      <PaginaPendiente me={me} />
    </Suspense>
  );
}
