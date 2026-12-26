import { ejecutarImportarCatalogo } from "./catalogo-importar-orden.js";

// pnpm importar-catalogo <aplicacion> … (desarrollo) · node dist/server/catalogo-importar-cli.js <aplicacion> … (imagen).
// Ayuda: catalogo-importar-orden.ts.
process.exitCode = await ejecutarImportarCatalogo(process.argv.slice(2), process.env, {
  out: (t) => console.log(t),
  err: (t) => console.error(t),
});
