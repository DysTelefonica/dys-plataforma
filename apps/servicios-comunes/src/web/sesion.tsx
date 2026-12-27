import type { Me } from "../shared/me";

/**
 * Quién ha entrado y, en una suplantación, lo que cambia en esta pantalla. La sesión y la suplantación son de la
 * Lanzadera: la cabecera y la franja comunes enlazan a ella (`marco.tsx`); sin sesión, el enlace va aquí.
 */
export function Sesion({ me, catalogo }: { me: Me | undefined; catalogo: boolean }) {
  if (!me) {
    return (
      <nav className="sesion" aria-label="Lanzadera">
        <a className="lk" href="/">
          Volver a la Lanzadera
        </a>
      </nav>
    );
  }
  const suplantacion = me.impersonation;
  return (
    <>
      <p className="sub quien">
        Ha entrado <b>{suplantacion?.actor ?? me.name}</b>
      </p>
      {suplantacion && (
        <div
          className="note amb"
          id="aviso-suplantacion"
          role="status"
          style={{ marginBottom: 10 }}
        >
          <span>
            {suplantacion.mode === "ver" ? (
              <>
                <b>Suplantación de solo lectura.</b> {suplantacion.actor} está viendo la pantalla
                como {me.name}.{" "}
                {catalogo
                  ? "No se puede responder el catálogo."
                  : "No se puede crear tareas, comentar, mover ni enviar fichas."}
              </>
            ) : (
              <>
                <b>Modo «actuar».</b> {suplantacion.actor} está actuando como {me.name}.{" "}
                {catalogo
                  ? "Cada respuesta se guarda al momento en su nombre y queda registrada con el nombre de ambas personas."
                  : "Cada cambio pedirá confirmación y se hará en su nombre. La ficha de prueba no está disponible."}
              </>
            )}
          </span>
        </div>
      )}
    </>
  );
}
