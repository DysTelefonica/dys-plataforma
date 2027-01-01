/**
 * Los parámetros de la dirección en este momento. `useSearchParams` da los del último pintado: dos cambios seguidos
 * partirían de los mismos y el segundo desharía el primero.
 */
export const parametrosActuales = (): URLSearchParams =>
  new URLSearchParams(window.location.search);
