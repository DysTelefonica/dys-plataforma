/** Lo que hay en pantalla se queda: solo se avisa. */
export function SesionCaducada() {
  return (
    <p className="note amb" role="alert">
      <b>Su sesión ha caducado.</b> <a href={import.meta.env.BASE_URL}>Volver a entrar</a>
    </p>
  );
}
