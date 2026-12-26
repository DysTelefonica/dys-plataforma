// Un solo React en cada aplicación web que use @dys/ui, también las que se creen después: los componentes con
// estado de paquetes/ui se rompen al ejecutarse (no al compilar) si la aplicación y el paquete cargan copias distintas.
// Necesita las dependencias instaladas (`pnpm install`): resuelve `react` y `react-dom` como lo haría Node.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PAQUETES_REACT = ["react", "react-dom"];

/** Carpeta real del paquete tal como lo resolvería `desde`, o `null` si no se encuentra. */
function resolver(desde, paquete) {
  try {
    const manifiesto = createRequire(join(desde, "package.json")).resolve(`${paquete}/package.json`);
    return realpathSync(manifiesto);
  } catch {
    return null;
  }
}

const usaUi = (dir) => {
  const { dependencies, devDependencies, peerDependencies } = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf8"),
  );
  return [dependencies, devDependencies, peerDependencies].some((d) => d && "@dys/ui" in d);
};

export function comprobarReact(raiz) {
  const infracciones = [];
  const ui = join(raiz, "paquetes", "ui");
  const carpetaApps = join(raiz, "apps");
  const apps = readdirSync(carpetaApps).filter(
    (n) =>
      statSync(join(carpetaApps, n)).isDirectory() && existsSync(join(carpetaApps, n, "package.json")),
  );

  for (const app of apps) {
    const dir = join(carpetaApps, app);
    if (!usaUi(dir)) continue;
    for (const paquete of PAQUETES_REACT) {
      const propio = resolver(dir, paquete);
      const delUi = resolver(ui, paquete);
      if (!propio || !delUi) {
        infracciones.push(
          `apps/${app}: no se puede resolver \`${paquete}\` desde ${propio ? "paquetes/ui" : "la aplicación"}; ¿falta \`pnpm install\`?`,
        );
      } else if (propio !== delUi) {
        infracciones.push(
          `apps/${app}: \`${paquete}\` de la aplicación y el de paquetes/ui son copias distintas (${propio} y ${delUi}); debe haber una sola.`,
        );
      }
    }
  }
  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const infracciones = comprobarReact(resolve(import.meta.dirname, ".."));
  for (const i of infracciones) console.error(i);
  if (infracciones.length > 0) process.exit(1);
  console.log("React: un solo React en cada aplicación que usa @dys/ui.");
}
