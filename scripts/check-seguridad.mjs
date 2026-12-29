// Invariantes mecánicos de seguridad del monorepo (contenedores, servidores y cliente web).
// Complementa a scripts/tests/acciones.test.mjs, contexto-imagen.test.mjs y check-publico.mjs.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DIGEST_SHA256 = /@sha256:[0-9a-f]{64}\b/;
const IMAGEN_NO_ROOT = /(?:^|\/)nginx-unprivileged(?:[:@]|$)/i;
const IGNORADAS = new Set(["node_modules", "dist", ".git", "coverage"]);
const TEST_RE = /\.test\.[cm]?[jt]sx?$/;

function rel(raiz, ruta) {
  return relative(raiz, ruta).split(sep).join("/");
}

function listar(dir, filtro) {
  if (!existsSync(dir)) return [];
  const salida = [];
  for (const nombre of readdirSync(dir)) {
    if (IGNORADAS.has(nombre)) continue;
    const ruta = join(dir, nombre);
    const st = statSync(ruta);
    if (st.isDirectory()) salida.push(...listar(ruta, filtro));
    else if (filtro(nombre)) salida.push(ruta);
  }
  return salida;
}

function comprobarDockerfile(raiz, ruta, infracciones) {
  const fichero = rel(raiz, ruta);
  const lineas = readFileSync(ruta, "utf8").split(/\r?\n/);
  const etapas = [];
  const nombresEtapa = new Set();

  for (let idx = 0; idx < lineas.length; idx++) {
    const cruda = lineas[idx].trim();
    if (!cruda || cruda.startsWith("#")) continue;

    const mFrom = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(cruda);
    if (mFrom) {
      const base = mFrom[1];
      const nombre = mFrom[2]?.toLowerCase();
      const esInterna = base.toLowerCase() === "scratch" || nombresEtapa.has(base.toLowerCase());
      if (!esInterna && !DIGEST_SHA256.test(base)) {
        infracciones.push({
          fichero,
          regla: "docker-digest",
          motivo: `línea ${idx + 1}: imagen base '${base}' sin digest @sha256`,
        });
      }
      const etapa = {
        linea: idx + 1,
        base,
        nombre,
        tieneCorepack: false,
        usuarios: [],
        tieneHealthcheck: false,
      };
      etapas.push(etapa);
      if (nombre) nombresEtapa.add(nombre);
      continue;
    }

    const actual = etapas.at(-1);
    if (!actual) continue;

    if (/\bcorepack\s+enable\b/i.test(cruda)) actual.tieneCorepack = true;
    const mUser = /^USER\s+(\S+)/i.exec(cruda);
    if (mUser) actual.usuarios.push(mUser[1]);
    if (/^HEALTHCHECK\s+/i.test(cruda) && !/^HEALTHCHECK\s+NONE\b/i.test(cruda)) {
      actual.tieneHealthcheck = true;
    }
  }

  const final = etapas.at(-1);
  if (!final) return;

  const etapasConCorepack = new Set(
    etapas.filter((e) => e.tieneCorepack && e.nombre).map((e) => e.nombre),
  );
  if (etapasConCorepack.has(final.base.toLowerCase())) {
    infracciones.push({
      fichero,
      regla: "docker-runtime-limpio",
      motivo: `la etapa final hereda de '${final.base}', que ejecuta 'corepack enable'`,
    });
  }

  const ultimoUsuario = final.usuarios.at(-1);
  const esRoot = ultimoUsuario !== undefined && /^(?:root|0)(?::.*)?$/i.test(ultimoUsuario);
  const baseNoRoot = IMAGEN_NO_ROOT.test(final.base);
  if (esRoot || (!ultimoUsuario && !baseNoRoot)) {
    infracciones.push({
      fichero,
      regla: "docker-user",
      motivo: "la etapa final debe ejecutarse con un USER no-root (o imagen base sin privilegios)",
    });
  }

  if (!final.tieneHealthcheck) {
    infracciones.push({
      fichero,
      regla: "docker-healthcheck",
      motivo: "falta HEALTHCHECK en la etapa final",
    });
  }
}

function comprobarCompose(raiz, ruta, infracciones) {
  const fichero = rel(raiz, ruta);
  const lineas = readFileSync(ruta, "utf8").split(/\r?\n/);
  for (let idx = 0; idx < lineas.length; idx++) {
    const m = /^\s*image:\s*["']?([^"'\s#]+)["']?/.exec(lineas[idx]);
    if (m && !DIGEST_SHA256.test(m[1])) {
      infracciones.push({
        fichero,
        regla: "compose-digest",
        motivo: `línea ${idx + 1}: imagen '${m[1]}' sin digest @sha256`,
      });
    }
  }
}

function comprobarServidor(raiz, appDir, infracciones) {
  const appTs = join(appDir, "src", "server", "app.ts");
  if (!existsSync(appTs)) return;
  const ficheros = listar(
    join(appDir, "src", "server"),
    (n) => /\.[cm]?[jt]sx?$/.test(n) && !TEST_RE.test(n),
  );
  const combinado = ficheros.map((f) => readFileSync(f, "utf8")).join("\n");
  const fichero = rel(raiz, appTs);
  const obligatorios = [
    ["exigirMismoOrigen", "falta 'exigirMismoOrigen' (@dys/identidad) en el servidor"],
    ["cuerpoErrorInterno", "falta 'cuerpoErrorInterno' (@dys/registro) en el manejador de errores"],
    ["sinDirecciones", "falta 'sinDirecciones' (@dys/registro) en LogController"],
  ];
  for (const [simbolo, motivo] of obligatorios) {
    if (!combinado.includes(simbolo)) {
      infracciones.push({ fichero, regla: `servidor-${simbolo}`, motivo });
    }
  }
}

function comprobarCliente(raiz, appDir, infracciones) {
  const webDir = join(appDir, "src", "web");
  const ficheros = listar(webDir, (n) => /\.[cm]?[jt]sx?$/.test(n) && !TEST_RE.test(n));
  const prohibidos = [
    ["cliente-html-crudo", /\bdangerouslySetInnerHTML\b/, "uso prohibido de dangerouslySetInnerHTML"],
    ["cliente-eval", /\beval\s*\(/, "uso prohibido de eval()"],
    ["cliente-new-function", /\bnew\s+Function\s*\(/, "uso prohibido de new Function()"],
    [
      "cliente-localstorage-nombre",
      /(?:localStorage\.(?:getItem|setItem|removeItem)|claveAlmacen|leerElegida|guardarElegida|hayElegidaGuardada)\s*\([^)\n]*\bme\.name\b/,
      "no use me.name como clave de localStorage; use un identificador opaco (me.id)",
    ],
  ];
  for (const f of ficheros) {
    const lineas = readFileSync(f, "utf8").split(/\r?\n/);
    const fichero = rel(raiz, f);
    for (let idx = 0; idx < lineas.length; idx++) {
      const linea = lineas[idx];
      for (const [regla, patron, motivo] of prohibidos) {
        if (patron.test(linea)) {
          infracciones.push({ fichero, regla, motivo: `línea ${idx + 1}: ${motivo}` });
        }
      }
    }
  }
}

export function comprobarSeguridad(raiz) {
  const appsDir = join(raiz, "apps");
  if (!existsSync(appsDir)) return [];
  const infracciones = [];

  for (const nombre of readdirSync(appsDir)) {
    const appDir = join(appsDir, nombre);
    if (!statSync(appDir).isDirectory()) continue;

    const df = join(appDir, "Dockerfile");
    if (existsSync(df)) comprobarDockerfile(raiz, df, infracciones);

    const comp = join(appDir, "compose.yml");
    if (existsSync(comp)) comprobarCompose(raiz, comp, infracciones);

    comprobarServidor(raiz, appDir, infracciones);
    comprobarCliente(raiz, appDir, infracciones);
  }

  return infracciones;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = process.argv[2]
    ? resolve(process.argv[2])
    : resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const infracciones = comprobarSeguridad(raiz);
  for (const i of infracciones) {
    console.error(`SEGURIDAD [${i.regla}] ${i.fichero}: ${i.motivo}`);
  }
  if (infracciones.length) {
    console.error(`${infracciones.length} infracción(es) de seguridad.`);
    process.exit(1);
  }
  console.log("Seguridad estructural: correcta.");
}
