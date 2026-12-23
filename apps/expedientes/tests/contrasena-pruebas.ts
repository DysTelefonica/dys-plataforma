import { randomBytes } from "node:crypto";

/**
 * Contraseñas de las pruebas: aleatorias en cada ejecución (cada fichero de prueba carga su propio
 * módulo), nunca un literal. Superan el mínimo de 12 caracteres de la siembra y son distintas entre sí.
 */
export const PASSWORD_PRUEBAS = randomBytes(18).toString("base64url");
export const PASSWORD_ADMIN_PRUEBAS = randomBytes(18).toString("base64url");
