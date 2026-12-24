import { ejecutarClientes } from "./clientes-orden.js";

// pnpm clientes <orden> (desarrollo) · node dist/server/clientes-cli.js <orden> (imagen). Ayuda: clientes-orden.ts.
process.exitCode = await ejecutarClientes(process.argv.slice(2), process.env, {
  out: (t) => console.log(t),
  err: (t) => console.error(t),
});
