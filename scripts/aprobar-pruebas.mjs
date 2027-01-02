// Aprueba una versión ya publicada para el entorno de pruebas: pone la etiqueta «pruebas» sobre su imagen, sin construir
// nada. Lo usa .github/workflows/aprobar-pruebas.yml, a mano y desde main:
//   node scripts/aprobar-pruebas.mjs <aplicación> sha-<7 caracteres>
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const REGISTRO = "ghcr.io/dystelefonica";
const ES_COMMIT = /^[0-9a-f]{40}$/;
export const APLICACIONES = {
  lanzadera: { imagen: "lanzadera-web", migraciones: "apps/lanzadera/src/server/migrations" },
  // La puerta no guarda datos.
  puerta: { imagen: "plataforma-puerta", migraciones: null },
  expedientes: { imagen: "expedientes-web", migraciones: "apps/expedientes/src/server/migrations" },
  "servicios-comunes": {
    imagen: "servicios-comunes-web",
    migraciones: "apps/servicios-comunes/src/server/migrations",
  },
  "no-conformidades": {
    imagen: "no-conformidades-web",
    // Solo la cadena que corre en las máquinas: `replica/` construye bases desechables.
    migraciones: "apps/no-conformidades/src/server/migrations/web",
  },
  "gestion-riesgos": {
    imagen: "gestion-riesgos-web",
    // Solo la cadena que corre en las máquinas: `replica/` construye bases desechables.
    migraciones: "apps/gestion-riesgos/src/server/migrations/web",
  },
  seguridad: {
    imagen: "seguridad-web",
    // Solo la cadena que corre en las máquinas: `replica/` construye bases desechables.
    migraciones: "apps/seguridad/src/server/migrations/web",
  },
  hps: {
    imagen: "hps-web",
    // Solo la cadena que corre en las máquinas: `replica/` construye bases desechables.
    migraciones: "apps/hps/src/server/migrations/web",
  },
  condor: {
    imagen: "condor-web",
    // Solo la cadena que corre en las máquinas: `replica/` construye bases desechables.
    migraciones: "apps/condor/src/server/migrations/web",
  },
  // APGEDYS todavía no tiene base de datos.
  apgedys: { imagen: "apgedys-web", migraciones: null },
};

const ejecutarReal = (programa, argumentos) =>
  execFileSync(programa, argumentos, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Huella y commit de una imagen publicada; `null` si esa etiqueta no existe. Cualquier otro fallo se propaga. */
export function leerImagen(ejecutar, referencia) {
  const inspeccionar = (formato) =>
    JSON.parse(
      ejecutar("docker", ["buildx", "imagetools", "inspect", referencia, "--format", `{{json ${formato}}}`]),
    );
  let huella;
  try {
    huella = inspeccionar(".Manifest").digest;
  } catch (error) {
    if (/: not found\s*$/m.test(String(error.stderr ?? ""))) return null;
    throw error;
  }
  const { Env = [], Labels } = inspeccionar(".Image").config;
  const commit =
    Env.find((v) => v.startsWith("APP_COMMIT="))?.slice("APP_COMMIT=".length) ??
    Labels?.["org.opencontainers.image.revision"];
  return { huella, commit };
}

export function aprobar(aplicacion, version, ejecutar = ejecutarReal) {
  const datos = Object.hasOwn(APLICACIONES, aplicacion) ? APLICACIONES[aplicacion] : undefined;
  if (!datos) throw new Error(`Aplicación desconocida: use ${Object.keys(APLICACIONES).join(", ")}.`);
  if (!/^sha-[0-9a-f]{7}$/.test(version)) throw new Error("La versión tiene que ser sha- y siete caracteres.");
  const seCumple = (...argumentos) => {
    try {
      ejecutar("git", argumentos);
      return true;
    } catch (error) {
      // 1: no se cumple; 128: git no conoce ese commit.
      if (error.status === 1 || error.status === 128) return false;
      throw error;
    }
  };

  const nombre = `${REGISTRO}/${datos.imagen}`;
  const nueva = leerImagen(ejecutar, `${nombre}:${version}`);
  if (!nueva) throw new Error(`${datos.imagen}:${version} no está publicada.`);
  // El commit completo lo dice la imagen: la etiqueta tiene que ser la suya.
  if (!ES_COMMIT.test(nueva.commit ?? "") || !nueva.commit.startsWith(version.slice(4))) {
    throw new Error(`La imagen ${version} no dice que salga de ese commit.`);
  }
  if (!seCumple("merge-base", "--is-ancestor", nueva.commit, "HEAD")) {
    throw new Error(`${version} no es de un commit de main.`);
  }

  const etiqueta = `${nombre}:pruebas`;
  const anterior = leerImagen(ejecutar, etiqueta);
  const resultado = { aplicacion, version, nueva, anterior, migraciones: [], cambia: true };
  if (anterior?.huella === nueva.huella) return { ...resultado, cambia: false };
  if (anterior && datos.migraciones) {
    // Sale de la imagen, igual que el de la nueva, y va a `git`: solo vale un commit entero.
    if (!ES_COMMIT.test(anterior.commit ?? "")) {
      throw new Error(`La imagen aprobada ahora en ${datos.imagen} no dice de qué commit sale.`);
    }
    resultado.migraciones = ejecutar("git", [
      ...["diff", "--name-only", anterior.commit, nueva.commit, "--", datos.migraciones],
    ])
      .split("\n")
      .filter(Boolean);
    const avanza = seCumple("merge-base", "--is-ancestor", anterior.commit, nueva.commit);
    if (!avanza && resultado.migraciones.length > 0) {
      throw new Error(
        "No se puede volver a esa versión moviendo la etiqueta: hay migraciones de por medio y no arrancaría. " +
          "Hay que restaurar la copia de la base.",
      );
    }
  }

  ejecutar("docker", ["buildx", "imagetools", "create", "--tag", etiqueta, `${nombre}@${nueva.huella}`]);
  if (leerImagen(ejecutar, etiqueta)?.huella !== nueva.huella) {
    throw new Error("La etiqueta no ha quedado en la imagen aprobada: revísela antes de seguir.");
  }
  return resultado;
}

export function resumen({ aplicacion, version, nueva, anterior, migraciones, cambia }) {
  const fila = (que, imagen) =>
    `| ${que} | ${imagen ? `\`${imagen.commit}\` | \`${imagen.huella}\`` : "ninguna | ninguna"} |`;
  const sobreMigraciones = !APLICACIONES[aplicacion].migraciones
    ? "No guarda datos: no hay migraciones."
    : !anterior
      ? "Primera aprobación: no se sabe si lleva migraciones respecto a lo instalado."
      : migraciones.length > 0
        ? `**Lleva migraciones:** para volver atrás hay que restaurar la copia.\n\n${migraciones.map((m) => `- \`${m}\``).join("\n")}`
        : "Sin migraciones: se puede volver atrás moviendo la etiqueta.";
  return [
    `## ${aplicacion}: ${cambia ? `aprobada ${version}` : `${version} ya era la aprobada`}`,
    "",
    "| | Commit | Huella |",
    "| --- | --- | --- |",
    fila("Antes", anterior),
    fila("Ahora", nueva),
    "",
    ...(cambia ? [sobreMigraciones, ""] : []),
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const texto = resumen(aprobar(process.argv[2] ?? "", process.argv[3] ?? ""));
    console.log(texto);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto);
  } catch (error) {
    console.error(`${error.message}\n${error.stderr ?? ""}`.trim());
    process.exit(1);
  }
}
