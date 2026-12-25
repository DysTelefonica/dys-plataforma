// Empaqueta el CLI en un solo fichero para Node: `dist/cli/desarrollo.cjs`.
// Las opciones son las del bundler (esbuild) y una sola excepción, explicada abajo.
import { build } from "esbuild";

/*
 * zod trae los mensajes de error en unos 40 idiomas (`zod/v4/locales`) y los deja todos dentro del paquete aunque
 * solo se use uno: pesaban 366 KB de los 947 KB del CLI. Aquí solo se sustituye ese índice de idiomas por un
 * módulo vacío; el inglés (el de por defecto) no pasa por él y el resto del código de zod no cambia.
 */
const sinIdiomasDeZod = {
  name: "sin-idiomas-de-zod",
  setup(b) {
    b.onResolve({ filter: /\/locales\/index\.js$/ }, (args) =>
      /[\\/]zod[\\/]/.test(args.importer)
        ? { path: args.path, namespace: "sin-idiomas" }
        : undefined,
    );
    b.onLoad({ filter: /.*/, namespace: "sin-idiomas" }, () => ({
      contents: "export {};",
      loader: "js",
    }));
  },
};

await build({
  entryPoints: ["src/cli/main.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  loader: { ".css": "text" },
  outfile: "dist/cli/desarrollo.cjs",
  logLevel: "warning",
  plugins: [sinIdiomasDeZod],
});
