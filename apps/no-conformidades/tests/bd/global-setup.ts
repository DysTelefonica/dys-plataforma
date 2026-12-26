import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Los contenedores se llaman `no-conformidades-web-test-*`.
export default crearGlobalSetup({ prefijo: "no-conformidades-web-test" });
