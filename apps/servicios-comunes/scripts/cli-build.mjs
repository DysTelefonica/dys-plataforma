// Empaqueta los CLI en un solo fichero cada uno para Node: `dist/cli/desarrollo.cjs` y `dist/cli/dys.cjs`.
// Las opciones son las del bundler (esbuild) y una sola excepción, explicada abajo.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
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

// Las mismas opciones para los dos: solo cambian la entrada y la salida.
for (const [entrada, salida] of [
  ["src/cli/main.ts", "dist/cli/desarrollo.cjs"],
  ["src/cli/dys/main.ts", "dist/cli/dys.cjs"],
]) {
  await build({
    entryPoints: [entrada],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    loader: { ".css": "text" },
    outfile: salida,
    logLevel: "warning",
    plugins: [sinIdiomasDeZod],
  });
}

/*
 * `version.json` sale del fichero que se acaba de generar, nunca a mano: la huella es la de sus bytes y la versión es
 * la que dice el propio programa (`--version`), así que no hay una segunda copia que se pueda olvidar.
 */
const programa = "dist/cli/dys.cjs";
const dicho = execFileSync(process.execPath, [programa, "--version"], { encoding: "utf8" }).trim();
const version = /^dys (\d+\.\d+\.\d+)$/.exec(dicho)?.[1];
if (!version) throw new Error(`${programa} --version no dice una versión: «${dicho}»`);
const sha256 = createHash("sha256").update(readFileSync(programa)).digest("hex");
writeFileSync(
  "dist/cli/version.json",
  `${JSON.stringify({ version, fichero: "dys.cjs", sha256 }, null, 2)}\n`,
);
