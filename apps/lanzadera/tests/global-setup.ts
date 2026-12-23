import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Un postgres:16 desechable por ejecución (paquete `@dys/pruebas-pg`); los contenedores se llaman `lanzadera-web-test-*`.
export default crearGlobalSetup({ prefijo: "lanzadera-web-test" });
