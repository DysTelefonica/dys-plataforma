export { esApi, METODOS_SEGUROS, registrarAcceso, rutaDe } from "./acceso.js";
export { exigirMismoOrigen } from "./origen.js";
export { crearAdaptadorPase } from "./pase-adaptador.js";
export type {
  NotaPase,
  PaseVerificado,
  ResultadoPase,
  TokenDePase,
  VerificadorPase,
} from "./pase-verificador.js";
export { crearVerificadorPase } from "./pase-verificador.js";
export type { PermisosAplicacion } from "./permisos.js";
export {
  NINGUN_PERMISO,
  PERMISOS,
  permisosAplicacionSchema,
  tieneAcceso,
} from "./permisos.js";
export type {
  IdentidadBase,
  IdentidadRegistrada,
  PersonaRef,
  Registro,
  ResolverIdentidad,
  Suplantacion,
} from "./puerto.js";
export { crearIdentidadSimulada } from "./simulada.js";
export { exigirEscrituraPermitida, FALTA_CONFIRMACION, SOLO_LECTURA } from "./suplantacion.js";
