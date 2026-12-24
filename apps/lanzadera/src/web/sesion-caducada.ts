import type { Me } from "../shared/auth.js";

/**
 * ¿Puede quien acaba de entrar seguir en la página que dejó abierta la sesión caducada? Solo la misma persona, y no si
 * estaba viendo a otra: la suplantación termina con la sesión, y la página mostraría datos que ya no le tocan.
 */
export const puedeSeguir = (anterior: Me, actual: Me | null): boolean =>
  actual !== null &&
  !anterior.suplantacion &&
  !actual.suplantacion &&
  actual.usuario.id === anterior.usuario.id;
