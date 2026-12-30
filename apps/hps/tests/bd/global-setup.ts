import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Containers are named `hps-web-test-*`.
export default crearGlobalSetup({ prefijo: "hps-web-test" });
