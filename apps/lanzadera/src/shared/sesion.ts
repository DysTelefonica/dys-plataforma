/**
 * Cabecera con la que una página marca lo que pide sola (sondeos), sin que la persona haga nada: no alarga la
 * sesión. Vale también para las demás aplicaciones, porque la puerta la reenvía. El servidor no puede distinguir
 * esas peticiones de otra forma: la que no la lleva cuenta como actividad.
 */
export const CABECERA_DE_FONDO = "x-peticion-de-fondo";
