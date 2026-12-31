import { crearGlobalSetup } from "@dys/pruebas-pg/global-setup";

// Containers are named `condor-web-test-*`.
export default crearGlobalSetup({ prefijo: "condor-web-test" });
