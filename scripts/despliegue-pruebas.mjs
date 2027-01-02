// Planifica y promueve el despliegue continuo en el entorno de pruebas desde main:
//   node scripts/despliegue-pruebas.mjs plan
//   node scripts/despliegue-pruebas.mjs promover <aplicación> sha-<7 caracteres>
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { APLICACIONES, aprobar, leerImagen, resumen } from "./aprobar-pruebas.mjs";

const REGISTRO = "ghcr.io/dystelefonica";
const ES_COMMIT = /^[0-9a-f]{40}$/;
const COMMIT_CERO = "0".repeat(40);

export const CONSTRUCCION = {
  lanzadera: {
    imagen: APLICACIONES.lanzadera.imagen,
    context: ".",
    dockerfile: "apps/lanzadera/Dockerfile",
    cacheScope: "lanzadera",
    dependeDePaquetes: true,
  },
  puerta: {
    imagen: APLICACIONES.puerta.imagen,
    context: "apps/puerta",
    dockerfile: "apps/puerta/Dockerfile",
    cacheScope: "puerta",
    dependeDePaquetes: false,
  },
  expedientes: {
    imagen: APLICACIONES.expedientes.imagen,
    context: ".",
    dockerfile: "apps/expedientes/Dockerfile",
    cacheScope: "expedientes",
    dependeDePaquetes: true,
  },
  "servicios-comunes": {
    imagen: APLICACIONES["servicios-comunes"].imagen,
    context: ".",
    dockerfile: "apps/servicios-comunes/Dockerfile",
    cacheScope: "servicios-comunes",
    dependeDePaquetes: true,
  },
  "no-conformidades": {
    imagen: APLICACIONES["no-conformidades"].imagen,
    context: ".",
    dockerfile: "apps/no-conformidades/Dockerfile",
    cacheScope: "no-conformidades",
    dependeDePaquetes: true,
  },
  "gestion-riesgos": {
    imagen: APLICACIONES["gestion-riesgos"].imagen,
    context: ".",
    dockerfile: "apps/gestion-riesgos/Dockerfile",
    cacheScope: "gestion-riesgos",
    dependeDePaquetes: true,
  },
  seguridad: {
    imagen: APLICACIONES.seguridad.imagen,
    context: ".",
    dockerfile: "apps/seguridad/Dockerfile",
    cacheScope: "seguridad",
    dependeDePaquetes: true,
  },
  hps: {
    imagen: APLICACIONES.hps.imagen,
    context: ".",
    dockerfile: "apps/hps/Dockerfile",
    cacheScope: "hps",
    dependeDePaquetes: true,
  },
  condor: {
    imagen: APLICACIONES.condor.imagen,
    context: ".",
    dockerfile: "apps/condor/Dockerfile",
    cacheScope: "condor",
    dependeDePaquetes: true,
  },
  apgedys: {
    imagen: APLICACIONES.apgedys.imagen,
    context: ".",
    dockerfile: "apps/apgedys/Dockerfile",
    cacheScope: "apgedys",
    dependeDePaquetes: true,
  },
};

/**
 * Las que en pruebas aplican ellas mismas su réplica al actualizarse, con copia previa de la base: al arrancar
 * (`MIGRAR_REPLICA=1`) o desde el guion que las actualiza.
 */
const MIGRAN_SU_REPLICA = new Set(["expedientes", "lanzadera", "hps", "condor"]);

const COMPARTIDOS_PAQUETES = new Set(["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]);

const ejecutarReal = (programa, argumentos) =>
  execFileSync(programa, argumentos, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Parsea DESPLIEGUE_CONTINUO_PRUEBAS: vacío/0/false/no -> vacío; asterisco/todas/all/1/true -> todas; lista por comas. */
export function parsearHabilitadas(valor) {
  const limpio = String(valor ?? "").trim();
  if (!limpio || /^(0|false|no|off)$/i.test(limpio)) return new Set();
  if (/^(\*|1|true|todas|all|si|sí)$/i.test(limpio)) return new Set(Object.keys(APLICACIONES));
  const resultado = new Set();
  for (const parte of limpio.split(",")) {
    const app = parte.trim();
    if (!app) continue;
    if (!Object.hasOwn(APLICACIONES, app)) {
      throw new Error(`Aplicación desconocida en DESPLIEGUE_CONTINUO_PRUEBAS: ${app}`);
    }
    resultado.add(app);
  }
  return resultado;
}

/** Comprueba si la hora en Europe/Madrid cae en la ventana de copias nocturnas (02:00–03:59). */
export function enVentanaCopias(fecha = new Date()) {
  const horaTexto = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(fecha);
  const hora = Number.parseInt(horaTexto, 10);
  return hora >= 2 && hora < 4;
}

/** Determina qué aplicaciones cambian con la lista de rutas modificadas. */
export function aplicacionesAfectadas(archivos) {
  const afectadas = new Set();
  let afectaPaquetes = false;
  for (const rutaRaw of archivos) {
    const ruta = String(rutaRaw).trim().replace(/\\/g, "/");
    if (!ruta) continue;
    if (ruta.startsWith("paquetes/") || COMPARTIDOS_PAQUETES.has(ruta)) {
      afectaPaquetes = true;
      continue;
    }
    const coincidencia = /^apps\/([^/]+)\//.exec(ruta);
    if (coincidencia && Object.hasOwn(APLICACIONES, coincidencia[1])) {
      afectadas.add(coincidencia[1]);
    }
  }
  if (afectaPaquetes) {
    for (const [app, cfg] of Object.entries(CONSTRUCCION)) {
      if (cfg.dependeDePaquetes) afectadas.add(app);
    }
  }
  return Object.keys(APLICACIONES).filter((app) => afectadas.has(app));
}

/**
 * Filtra rutas dentro de una aplicación que exigen intervención previa en el servidor
 * antes de mover la etiqueta `:pruebas` automáticamente.
 */
export function archivosConFreno(aplicacion, archivos) {
  const prefijo = `apps/${aplicacion}/`;
  return archivos
    .map((r) => String(r).trim().replace(/\\/g, "/"))
    .filter((ruta) => {
      if (!ruta.startsWith(prefijo)) return false;
      const relativa = ruta.slice(prefijo.length);
      if (/^compose(?:\.[^/]+)?\.ya?ml$/.test(relativa)) return true;
      if (/^config\/[^/]+\.sql$/.test(relativa)) return true;
      if (relativa.startsWith("src/server/migrations/replica/")) return !MIGRAN_SU_REPLICA.has(aplicacion);
      return false;
    });
}

/** Calcula la matriz de aplicaciones a construir y promover para un push o ejecución manual. */
export function planificar({
  variableHabilitadas,
  aplicacionManual = "",
  antes = "",
  despues = "HEAD",
  ejecutar = ejecutarReal,
}) {
  const manual = String(aplicacionManual ?? "").trim();
  if (manual && manual !== "auto") {
    const elegidas =
      manual === "todas"
        ? Object.keys(APLICACIONES)
        : Object.hasOwn(APLICACIONES, manual)
          ? [manual]
          : (() => {
              throw new Error(`Aplicación desconocida: ${manual}`);
            })();
    return {
      aplicaciones: elegidas,
      habilitadas: elegidas,
      motivoVacio: null,
      matrix: { include: elegidas.map((aplicacion) => ({ aplicacion, ...CONSTRUCCION[aplicacion] })) },
    };
  }

  const habilitadas = parsearHabilitadas(variableHabilitadas);
  if (habilitadas.size === 0) {
    return {
      aplicaciones: [],
      habilitadas: [],
      motivoVacio: "Despliegue continuo desactivado (`DESPLIEGUE_CONTINUO_PRUEBAS` sin aplicaciones).",
      matrix: { include: [] },
    };
  }

  const base = ES_COMMIT.test(antes) && antes !== COMMIT_CERO ? antes : `${despues}~1`;
  const diff = ejecutar("git", ["diff", "--name-only", base, despues]);
  const archivos = diff ? diff.split("\n").filter(Boolean) : [];
  const afectadas = aplicacionesAfectadas(archivos);
  const elegidas = afectadas.filter((app) => habilitadas.has(app));

  return {
    aplicaciones: elegidas,
    habilitadas: [...habilitadas],
    motivoVacio:
      elegidas.length === 0
        ? "Ninguna aplicación habilitada tiene cambios en este commit."
        : null,
    matrix: { include: elegidas.map((aplicacion) => ({ aplicacion, ...CONSTRUCCION[aplicacion] })) },
  };
}

/** Promueve `:pruebas` salvo ventana de copias (02:00–04:00 Madrid), falta de etiqueta previa o archivos con freno. */
export function promoverSiProcede(aplicacion, version, { fecha = new Date(), ejecutar = ejecutarReal } = {}) {
  const datos = Object.hasOwn(APLICACIONES, aplicacion) ? APLICACIONES[aplicacion] : undefined;
  if (!datos) throw new Error(`Aplicación desconocida: ${aplicacion}`);

  if (enVentanaCopias(fecha)) {
    return {
      promovida: false,
      aplicacion,
      version,
      motivo: "Ventana de copias nocturnas (02:00–04:00 Europe/Madrid): imagen publicada sin mover `:pruebas`.",
      frenos: [],
    };
  }

  const nombre = `${REGISTRO}/${datos.imagen}`;
  const anterior = leerImagen(ejecutar, `${nombre}:pruebas`);
  if (!anterior) {
    return {
      promovida: false,
      aplicacion,
      version,
      motivo:
        "No existe etiqueta `:pruebas` previa: la primera activación requiere verificación previa y ejecución manual de `aprobar-pruebas`.",
      frenos: [],
    };
  }
  if (!ES_COMMIT.test(anterior.commit ?? "")) {
    return {
      promovida: false,
      aplicacion,
      version,
      motivo: "La imagen actual en `:pruebas` no declara un commit válido; requiere revisión manual.",
      frenos: [],
    };
  }

  const nueva = leerImagen(ejecutar, `${nombre}:${version}`);
  if (!nueva || !ES_COMMIT.test(nueva.commit ?? "")) {
    throw new Error(`La imagen ${datos.imagen}:${version} no está publicada o no declara commit.`);
  }

  const diff = ejecutar("git", ["diff", "--name-only", anterior.commit, nueva.commit, "--", `apps/${aplicacion}`]);
  const frenos = archivosConFreno(aplicacion, diff ? diff.split("\n").filter(Boolean) : []);
  if (frenos.length > 0) {
    return {
      promovida: false,
      aplicacion,
      version,
      motivo:
        "Freno automático activado: hay cambios en compose, permisos SQL o estructura de réplica entre la versión actual de `:pruebas` y HEAD.",
      frenos,
    };
  }

  const resultado = aprobar(aplicacion, version, ejecutar);
  return { promovida: true, aplicacion, version, resultado, frenos: [] };
}

export function resumenPromocion(estado) {
  if (estado.promovida) return resumen(estado.resultado);
  const lineas = [
    `## ${estado.aplicacion}: imagen \`${estado.version}\` publicada sin mover \`:pruebas\``,
    "",
    estado.motivo,
    "",
  ];
  if (estado.frenos.length > 0) {
    lineas.push("Ficheros que requieren revisión manual antes de ejecutar `aprobar-pruebas`:", "");
    for (const f of estado.frenos) lineas.push(`- \`${f}\``);
    lineas.push("");
  }
  return lineas.join("\n");
}

/** Un freno espera a una persona y detiene todo lo que venga detrás: la ejecución sale en rojo para que se vea. */
export function avisoPromocion({ promovida, aplicacion, motivo, frenos }) {
  if (promovida) return null;
  return frenos.length > 0
    ? { texto: `::error title=Despliegue continuo frenado (${aplicacion})::${motivo}`, codigo: 1 }
    : { texto: `::warning title=Despliegue continuo sin promover (${aplicacion})::${motivo}`, codigo: 0 };
}

function escribirSalida(clave, valor) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${clave}=${valor}\n`);
}

function escribirResumen(texto) {
  console.log(texto);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${texto}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const comando = process.argv[2];
  try {
    if (comando === "plan") {
      const plan = planificar({
        variableHabilitadas: process.env.DESPLIEGUE_CONTINUO_PRUEBAS ?? "",
        aplicacionManual: process.env.APLICACION_MANUAL ?? "",
        antes: process.env.EVENT_BEFORE ?? "",
        despues: process.env.GITHUB_SHA || "HEAD",
      });
      escribirSalida("matrix", JSON.stringify(plan.matrix));
      escribirSalida("tiene_trabajos", plan.aplicaciones.length > 0 ? "true" : "false");
      escribirResumen(
        plan.aplicaciones.length > 0
          ? `## Despliegue continuo en pruebas\n\nAplicaciones a publicar: ${plan.aplicaciones.map((a) => `\`${a}\``).join(", ")}.\n`
          : `## Despliegue continuo en pruebas\n\n${plan.motivoVacio}\n`,
      );
    } else if (comando === "promover") {
      const aplicacion = process.argv[3] ?? "";
      const version = process.argv[4] ?? "";
      const estado = promoverSiProcede(aplicacion, version);
      escribirResumen(resumenPromocion(estado));
      const aviso = avisoPromocion(estado);
      if (aviso) {
        console.log(aviso.texto);
        process.exitCode = aviso.codigo;
      }
    } else {
      throw new Error("Uso: node scripts/despliegue-pruebas.mjs <plan|promover> [aplicación] [sha-xxxxxxx]");
    }
  } catch (error) {
    console.error(`${error.message}\n${error.stderr ?? ""}`.trim());
    process.exit(1);
  }
}
