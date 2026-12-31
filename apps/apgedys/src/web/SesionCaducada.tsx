/** Keeps the current screen visible while warning that the session expired. */
export function SesionCaducada() {
  return (
    <p className="note amb" role="alert">
      <b>Su sesión ha caducado.</b> <a href={import.meta.env.BASE_URL}>Volver a entrar</a>
    </p>
  );
}
