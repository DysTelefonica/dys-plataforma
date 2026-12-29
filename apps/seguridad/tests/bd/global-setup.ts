import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Containers are named `seguridad-web-test-*`.
export default crearGlobalSetup({ prefijo: "seguridad-web-test" });
