import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Un postgres:16 desechable por ejecución (paquete `@dys/pruebas-pg`); los contenedores se llaman `servicios-comunes-test-*`.
export default crearGlobalSetup({ prefijo: "servicios-comunes-test" });
