import type { Me } from "../shared/me";

/**
 * Quién ha entrado, la vuelta a la Lanzadera y, en una suplantación, la franja que la explica. La sesión y la
 * suplantación son de la Lanzadera: aquí solo se enlaza a ella. No es el marco común (cabecera y menú).
 */
export function Sesion({ me, catalogo }: { me: Me | undefined; catalogo: boolean }) {
  const suplantacion = me?.impersonation;
  return (
    <>
      <nav className="sesion" aria-label="Lanzadera">
        <a className="lk" href="/">
          Volver a la Lanzadera
        </a>
        {me && (
          <span className="sub">
            Ha entrado <b>{suplantacion?.actor ?? me.name}</b>
          </span>
        )}
      </nav>
      {me && suplantacion && (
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
            )}{" "}
            <a className="lk" href="/">
              {suplantacion.mode === "ver"
                ? "Salir o actuar desde la Lanzadera"
                : "Salir desde la Lanzadera"}
            </a>
          </span>
        </div>
      )}
    </>
  );
}
