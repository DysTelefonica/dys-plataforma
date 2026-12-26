// Las migraciones de todas las aplicaciones, también las que se creen después:
// - Una migración de la web no nombra un esquema `*_legacy`: esos esquemas son de Access y están certificados. La
//   réplica desechable (carpeta `replica`) queda fuera.
// - Una aplicación con migraciones tiene la prueba de que solo añaden (`verificarMigracionesSoloAnaden`).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Migraciones que nombran un `*_legacy` y se admiten: `{ fichero, motivo }`. Hoy ninguna. */
export const EXCEPCIONES = [];

/** Aplicaciones que aún no usan la prueba. Solo puede menguar: al usarla, se quitan de aquí. */
export const PENDIENTES = ["no-conformidades", "servicios-comunes"];

const CODIGO = /(?<!\.d)\.(?:[cm]?[jt]s|sql)$/;
const IGNORADAS = new Set(["node_modules", "dist", "coverage"]);

function ficheros(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((nombre) => {
    if (IGNORADAS.has(nombre)) return [];
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return ficheros(ruta);
    return CODIGO.test(nombre) ? [ruta] : [];
  });
}

/** Sin comentarios, pero con las mismas líneas. */
const sinComentarios = (texto) =>
  texto
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^\s*(?:\/\/|--).*$/gm, "");

export function comprobarMigraciones(
  raiz,
  { excepciones = EXCEPCIONES, pendientes = PENDIENTES } = {},
) {
  const infracciones = [];
  const usadas = new Set();
  const carpetaApps = join(raiz, "apps");
  const apps = readdirSync(carpetaApps).filter((n) => statSync(join(carpetaApps, n)).isDirectory());

  for (const app of apps) {
    const dir = join(carpetaApps, app);
    const codigo = ficheros(join(dir, "src"));
    const partes = (ruta) => relative(dir, ruta).split(sep);
    const web = codigo.filter(
      (r) => partes(r).includes("migrations") && !partes(r).includes("replica"),
    );
    if (web.length === 0) {
      if (codigo.some((r) => /["']kysely\/migration["']/.test(readFileSync(r, "utf8")))) {
        infracciones.push(
          `apps/${app}: usa migraciones, pero no están en una carpeta \`migrations\` y no se pueden comprobar.`,
        );
      }
      continue;
    }

    for (const ruta of web) {
      const nombre = relative(raiz, ruta).split(sep).join("/");
      const lineas = sinComentarios(readFileSync(ruta, "utf8")).split("\n");
      const malas = lineas.flatMap((l, i) => (/_legacy\b/i.test(l) ? [i + 1] : []));
      if (malas.length === 0) continue;
      const excepcion = excepciones.find((e) => e.fichero === nombre && e.motivo?.trim());
      if (excepcion) usadas.add(excepcion);
      else {
        infracciones.push(
          `${nombre}:${malas.join(",")}: una migración de la web no toca un esquema \`*_legacy\`; es de Access y está certificado.`,
        );
      }
    }

    const probada = ficheros(join(dir, "tests")).some((r) =>
      /\bverificarMigracionesSoloAnaden\(/.test(sinComentarios(readFileSync(r, "utf8"))),
    );
    if (!probada && !pendientes.includes(app)) {
      infracciones.push(
        `apps/${app}: tiene migraciones y ninguna prueba usa \`verificarMigracionesSoloAnaden\` (@dys/pruebas-pg).`,
      );
    }
    if (probada && pendientes.includes(app)) {
      infracciones.push(`apps/${app}: ya usa la prueba; quítela de PENDIENTES.`);
    }
  }

  for (const e of excepciones) {
    if (!usadas.has(e)) infracciones.push(`Excepción sin uso o sin motivo: ${e.fichero}.`);
  }
  for (const p of pendientes) {
    if (!apps.includes(p)) infracciones.push(`Pendiente que no existe: ${p}.`);
  }
  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const infracciones = comprobarMigraciones(resolve(import.meta.dirname, ".."));
  for (const i of infracciones) console.error(i);
  if (infracciones.length > 0) process.exit(1);
  console.log("Migraciones: solo tocan su esquema y tienen su prueba.");
}
