import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import type { Orden } from "../../shared/ordenes.js";
import { problemaDireccion } from "../entorno.js";
import { imprimible, jsonImprimible, parecidos } from "../texto.js";
import { actualizar as actualizarDys, comprobarInstalado } from "./actualizar.js";
import { ErrorAlmacen } from "./almacen-windows.js";
import { leerArgumentos } from "./argumentos.js";
import { conJson, repetir, unir, valor } from "./comando.js";
import { consultarConfirmacion, leerConfirmacionPendiente } from "./confirmacion.js";
import {
  ayudaDeOrden,
  comandoDe,
  comprobar,
  construirUrl,
  devuelveJson,
  ejecutable,
  ejemploDe,
  nombreDeFichero,
  siguientesDe,
} from "./consulta.js";
import { ErrorDys } from "./errores.js";
import { desinstalar, instalar } from "./instalar.js";
import { Conexion, FORMA_TOKEN, redactar } from "./red.js";
import { externo, linea, plural, presentar } from "./salida.js";
import {
  type Aplicacion,
  avisoDeOrdenes,
  avisosDe,
  leerOrdenes,
  leerYo,
  PROPIAS,
  type Yo,
} from "./servidor.js";
import {
  crearSincronizadorGit,
  ejecutarSincronizar,
  USO_SINCRONIZAR,
  validarOpcionesSincronizar,
} from "./sincronizar.js";
import { type Credencial, type EntornoDys, type Resultado, VERSION_DYS } from "./tipos.js";

/*
 * Punto de entrada de `dys`, sin tocar `process`: recibe los argumentos y el entorno y devuelve el código de
 * salida (0 bien, 1 error del servicio o del entorno, 2 uso incorrecto con nada ejecutado). Cada respuesta es corta
 * y termina con la orden siguiente, escrita entera; cada error dice qué ha pasado y la orden corregida. Con
 * `--json`, lo mismo en datos: `{ ok, datos, siguiente, avisos }` o `{ ok: false, error, siguiente }`.
 */

type Contexto = {
  env: EntornoDys;
  secretos: string[];
  argv: readonly string[];
  a: ReturnType<typeof leerArgumentos>;
};

const AYUDA = [
  "dys: consulta y opera las aplicaciones de la Lanzadera desde la línea de órdenes.",
  "",
  "Uso:",
  "  dys                                          quién es usted, qué aplicaciones tiene y por dónde seguir",
  "  dys entrar <dirección>                       guarda su token (se pide sin mostrarlo, en una ventana suya)",
  "  dys salir                                    quita el token de este equipo",
  "  dys instalar                                 (Windows) lo instala: `node dys.cjs instalar` con el fichero descargado de la Lanzadera",
  "  dys actualizar                               lo cambia por la versión nueva de la Lanzadera, si la hay",
  "  dys desinstalar                              quita dys de este equipo y de su Path (el token se quita con `dys salir`)",
  "  dys confirmacion <aplicacion> <id>           consulta el estado de una confirmación pendiente en la Lanzadera",
  "  dys sincronizar --tarea <id> --pr <num> …    registra una PR en el tablero y pasa a prueba si ya está desplegada",
  "  dys <aplicacion>                             las órdenes de esa aplicación",
  "  dys <aplicacion> <orden> [--dato valor …]    ejecuta una orden (consulta o cambio)",
  "  dys <aplicacion> <orden> --ayuda             los datos que lleva esa orden",
  "",
  "Opciones, en cualquier sitio:",
  "  --json               la respuesta como datos: { ok, datos, siguiente, avisos }",
  "  --todo               todas las filas de una lista (sin ella, las 20 primeras)",
  "  --guardar <fichero>  guarda un fichero que devuelva la orden (nunca sobrescribe)",
  "  --ayuda, --version",
  "",
  "Las operaciones delicadas quedan pendientes de confirmación en la campana de la Lanzadera (`dys confirmacion <aplicacion> <id>`).",
  "Nunca escriba el token en una orden: solo en `dys entrar`.",
  "dys no se actualiza solo: avisa, y usted decide cuándo ejecutar `dys actualizar`.",
];

const ENTRAR = "dys entrar <dirección>";
const CONFIRMACION = "dys confirmacion <aplicacion> <id>";
const COMO_ENTRAR = [
  "Cree un token en la Lanzadera (o pídalo a su administración) y ejecute, en una ventana suya (PowerShell o cmd):",
  `  ${ENTRAR}`,
  "y escriba allí el token cuando se lo pida: nunca en una orden ni en esta conversación.",
];

/* ---- errores de uso y del equipo ---- */

/** Un token escrito en la orden queda en el historial: se rechaza sin repetirlo ni usarlo. */
const OPCION_DE_TOKEN = /^--?(?:token|secreto|password|passwd|contrase\w*)(?:=|$)/i;
const PARECE_TOKEN = /dys_[A-Za-z0-9_-]{8,}/;

function rechazarTokenEnLaOrden(argv: readonly string[]): void {
  if (!argv.some((a) => OPCION_DE_TOKEN.test(a) || PARECE_TOKEN.test(a))) return;
  throw new ErrorDys(
    "token_en_la_orden",
    "No ponga el token en la orden: queda en el historial de la consola y en los registros.",
    2,
    [
      "Ejecute `dys entrar <dirección>` en una ventana suya (PowerShell o cmd) y escriba allí el token cuando se lo pida.",
      "Si es una IA, pídaselo a la persona: usted no necesita verlo.",
      "No se ha ejecutado nada.",
    ],
    [ENTRAR],
  );
}

/** La dirección de la Lanzadera: solo el servidor, por https (http solo en este mismo equipo), sin usuario. */
export function validarDireccion(texto: string): string {
  const mala = (mensaje: string) =>
    new ErrorDys("direccion_no_valida", mensaje, 2, ["No se ha guardado nada."], [ENTRAR]);
  const problema = problemaDireccion(texto);
  if (problema) throw mala(`La dirección ${problema.replace("el secreto", "el token")}`);
  const u = new URL(texto);
  if (u.username !== "" || u.password !== "")
    throw mala("La dirección debe ir sin usuario ni contraseña.");
  if (u.pathname !== "/" || u.search !== "" || u.hash !== "")
    throw mala(
      "La dirección debe ser solo el servidor, sin camino ni parámetros: https://servidor.example",
    );
  return u.origin;
}

async function enAlmacen<T>(accion: () => Promise<T>): Promise<T> {
  try {
    return await accion();
  } catch (e) {
    if (e instanceof ErrorAlmacen) throw new ErrorDys("almacen", e.message, 1);
    throw e;
  }
}

/** La conexión con lo que hay guardado: nunca llama a nadie, solo prepara. */
async function conectar(ctx: Contexto): Promise<Conexion> {
  const guardada = await enAlmacen(() => ctx.env.almacen.leer());
  if (!guardada)
    throw new ErrorDys("sin_entrar", "Todavía no ha entrado.", 1, COMO_ENTRAR, [ENTRAR]);
  ctx.secretos.push(guardada.token);
  let direccion: string;
  try {
    direccion = validarDireccion(guardada.direccion);
  } catch {
    throw new ErrorDys(
      "credencial_no_valida",
      "La dirección guardada no es válida.",
      1,
      ["Vuelva a entrar con la dirección de la Lanzadera."],
      [ENTRAR],
    );
  }
  return new Conexion({ direccion, token: guardada.token }, ctx.env.fetch);
}

/* ---- salida ---- */

function imprimir(ctx: Contexto, r: Resultado): void {
  const siguiente = r.siguiente.map((s) => conJson(s, ctx.a.json));
  if (ctx.a.json) {
    ctx.env.out(`${jsonImprimible({ ok: true, datos: r.datos, siguiente, avisos: r.avisos })}\n`);
    return;
  }
  let t = `${r.texto.join("\n")}\n`;
  if (r.avisos.length > 0) t += `\n${r.avisos.join("\n")}\n`;
  if (siguiente.length > 0)
    t += `\nSiguiente paso:\n${siguiente.map((s) => `  ${s}`).join("\n")}\n`;
  ctx.env.out(t);
}

function imprimirError(ctx: Contexto, e: ErrorDys, siguienteExtra: string[]): void {
  const siguiente = (e.siguiente.length > 0 ? e.siguiente : siguienteExtra).map((s) =>
    conJson(s, ctx.a.json),
  );
  if (ctx.a.json) {
    ctx.env.out(
      `${jsonImprimible({
        ok: false,
        error: { codigo: e.clave, mensaje: [e.message, ...e.sugerencias].join(" ") },
        siguiente,
      })}\n`,
    );
    return;
  }
  let t = `${e.message}\n`;
  if (e.sugerencias.length > 0) t += `\n${e.sugerencias.map((s) => `  ${s}`).join("\n")}\n`;
  if (siguiente.length > 0)
    t += `\nSiguiente paso:\n${siguiente.map((s) => `  ${s}`).join("\n")}\n`;
  ctx.env.err(t);
}

/* ---- las órdenes de `dys` ---- */

const quienEres = (yo: Yo, direccion: string): string[] => [
  `Ha entrado como ${externo(yo.persona)} en ${linea(direccion, 100)}.`,
  `Token ${externo(yo.token.nombre)}: caduca el ${linea(yo.token.caduca.slice(0, 10), 20)}; ámbitos: ${yo.token.ambitos.length > 0 ? yo.token.ambitos.map((x) => linea(x, 60)).join(", ") : "ninguno"}.`,
];

type Estado = { app: Aplicacion; ordenes: Orden[] } | { app: Aplicacion; motivo: string };

/** Fallos de una aplicación que no dicen nada del token ni de las demás. */
const SOLO_DE_ELLA: readonly string[] = ["respuesta_no_valida", "sin_respuesta", "sin_conexion"];

async function inicio(ctx: Contexto): Promise<Resultado> {
  const guardada = await enAlmacen(() => ctx.env.almacen.leer());
  if (!guardada) {
    return {
      datos: { entrado: false },
      texto: ["Todavía no ha entrado.", ...COMO_ENTRAR],
      siguiente: [ENTRAR],
      avisos: [],
    };
  }
  const c = await conectar(ctx);
  const yo = await leerYo(c);
  const avisos = avisosDe(yo, ctx.env.ahora());
  // A la vez: una aplicación lenta no retrasa a las demás.
  const estados = await Promise.all(
    yo.aplicaciones.map(async (app): Promise<Estado> => {
      try {
        const { ordenes, descartadas } = await leerOrdenes(c, app);
        avisos.push(...avisoDeOrdenes(descartadas));
        return { app, ordenes };
      } catch (e) {
        // Que una aplicación no admita tokens o no responda no tapa a las demás; un token que no sirve, sí.
        if (
          e instanceof ErrorDys &&
          (SOLO_DE_ELLA.includes(e.clave) ||
            (e.estado !== undefined && ![401, 429].includes(e.estado)))
        )
          return { app, motivo: e.message };
        throw e;
      }
    }),
  );
  const filas = estados.map((s) => {
    const nombre = `${s.app.clave} — ${externo(s.app.nombre)}`;
    if ("motivo" in s) return `  ${nombre}: no disponible (${linea(s.motivo, 160)})`;
    const consultar = s.ordenes.filter((o) => ejecutable(o) && o.nivel === "leer").length;
    const cambiar = s.ordenes.filter((o) => ejecutable(o) && o.nivel === "cambiar").length;
    const noAun = s.ordenes.length - consultar - cambiar;
    const partes = [`${consultar} para consultar`, `${cambiar} para cambiar`];
    if (noAun > 0) partes.push(`${noAun} todavía no desde dys`);
    return `  ${nombre}: ${partes.join(", ")}`;
  });
  const primera = estados.find((s) => "ordenes" in s && s.ordenes.length > 0);
  return {
    datos: {
      entrado: true,
      direccion: c.direccion,
      persona: yo.persona,
      token: yo.token,
      aplicaciones: estados.map((s) =>
        "motivo" in s
          ? { ...s.app, disponible: false, motivo: s.motivo }
          : {
              ...s.app,
              disponible: true,
              consultar: s.ordenes
                .filter((o) => ejecutable(o) && o.nivel === "leer")
                .map((o) => o.nombre),
              cambiar: s.ordenes
                .filter((o) => ejecutable(o) && o.nivel === "cambiar")
                .map((o) => o.nombre),
              todaviaNo: s.ordenes.filter((o) => !ejecutable(o)).map((o) => o.nombre),
            },
      ),
    },
    texto: [
      ...quienEres(yo, c.direccion),
      "",
      yo.aplicaciones.length > 0 ? "Aplicaciones:" : "No tiene ninguna aplicación.",
      ...filas,
      "",
      `Para comprobar una operación pendiente de confirmación: ${CONFIRMACION}.`,
    ],
    siguiente: primera ? [`dys ${primera.app.clave}`] : [],
    avisos,
  };
}

async function entrar(ctx: Contexto, destino: string | undefined): Promise<Resultado> {
  if (destino === undefined) {
    throw new ErrorDys(
      "falta_direccion",
      "Falta la dirección de la Lanzadera.",
      2,
      [
        "Escríbala entera, por ejemplo: dys entrar https://servidor.example",
        "No se ha guardado nada.",
      ],
      [ENTRAR],
    );
  }
  const direccion = validarDireccion(destino);
  const paraEntrar = unir(["entrar", valor(direccion)]) ?? ENTRAR;
  if (!ctx.env.terminal) {
    throw new ErrorDys(
      "sin_terminal",
      "dys entrar necesita una terminal de verdad para pedir el token sin enseñarlo, y aquí no la hay.",
      1,
      [
        "Pida a la persona que ejecute esta orden en una ventana suya (PowerShell o cmd) y escriba allí el token.",
        "Usted no necesita ver el token: cuando la persona haya entrado, `dys` ya funciona desde aquí.",
        "No se ha guardado nada.",
      ],
      [paraEntrar],
    );
  }
  let token: string;
  try {
    token = await ctx.env.pedirToken();
  } catch {
    throw new ErrorDys(
      "cancelado",
      "Se ha cancelado: no se ha guardado nada.",
      1,
      [],
      [paraEntrar],
    );
  }
  token = token.trim();
  ctx.secretos.push(token);
  if (!FORMA_TOKEN.test(token)) {
    throw new ErrorDys(
      "token_mal_formado",
      "Lo que ha escrito no tiene la forma de un token de dys.",
      2,
      [
        "Un token empieza por dys_ y se copia entero desde la Lanzadera.",
        "No se ha guardado nada.",
      ],
      [paraEntrar],
    );
  }
  const credencial: Credencial = { direccion, token };
  const c = new Conexion(credencial, ctx.env.fetch);
  // Se prueba antes de guardar: un token que la Lanzadera no acepta no queda en el equipo.
  const yo = await leerYo(c);
  try {
    await enAlmacen(() => ctx.env.almacen.guardar(credencial));
  } catch (e) {
    if (e instanceof ErrorDys)
      throw new ErrorDys(e.clave, e.message, e.codigo, [
        "No se ha guardado nada. dys no guarda el token en ningún otro sitio.",
      ]);
    throw e;
  }
  return {
    datos: { entrado: true, direccion, persona: yo.persona, token: yo.token },
    texto: quienEres(yo, direccion),
    siguiente: ["dys"],
    avisos: avisosDe(yo, ctx.env.ahora()),
  };
}

async function salir(ctx: Contexto): Promise<Resultado> {
  const antes = await ctx.env.almacen.leer().catch(() => undefined);
  const habia = await enAlmacen(() => ctx.env.almacen.quitar());
  const volver = antes ? (unir(["entrar", valor(antes.direccion)]) ?? ENTRAR) : ENTRAR;
  return {
    datos: { quitado: habia },
    texto: habia
      ? [
          "He quitado el token de este equipo.",
          "El token sigue siendo válido en la Lanzadera hasta que se retire allí.",
        ]
      : ["No había ningún token guardado en este equipo."],
    siguiente: [volver],
    avisos: [],
  };
}

/** `instalar`: lo que sigue depende de si ya entró, que se mira sin llamar a nadie. */
async function instalarDys(ctx: Contexto): Promise<Resultado> {
  const entrado = ctx.env.instalador
    ? (await ctx.env.almacen.leer().catch(() => undefined)) !== undefined
    : false;
  return instalar(ctx.env, entrado);
}

/** `actualizar`: usa solo la dirección guardada al entrar; el token no llega a la descarga. */
async function actualizarPrograma(ctx: Contexto): Promise<Resultado> {
  comprobarInstalado(ctx.env);
  const c = await conectar(ctx);
  return actualizarDys(ctx.env, c.direccion);
}

/** `confirmacion`: consulta el estado de una confirmación pendiente en una aplicación. */
async function confirmacion(
  ctx: Contexto,
  clave: string | undefined,
  idCrudo: string | undefined,
): Promise<Resultado> {
  if (clave === undefined) {
    throw new ErrorDys(
      "falta_aplicacion",
      "Falta la aplicación y el número de la confirmación.",
      2,
      ["Escriba la aplicación y el número, por ejemplo: dys confirmacion tablero 42."],
      [CONFIRMACION],
    );
  }
  if (idCrudo === undefined) {
    throw new ErrorDys(
      "falta_confirmacion",
      "Falta el número de la confirmación.",
      2,
      ["Escriba el número entero que le devolvió la orden."],
      [unir(["confirmacion", valor(clave), "<id>"]) ?? CONFIRMACION],
    );
  }
  const id = idCrudo.trim();
  if (!/^[1-9]\d{0,9}$/.test(id)) {
    throw new ErrorDys(
      "id_no_valido",
      `${externo(idCrudo, 40)} no es un número de confirmación válido.`,
      2,
      ["El número de confirmación es un entero positivo, por ejemplo 42."],
      [unir(["confirmacion", valor(clave), "42"]) ?? CONFIRMACION],
    );
  }
  const sobraOpcion = [...ctx.a.opciones.keys()][0];
  if (sobraOpcion !== undefined) {
    throw new ErrorDys(
      "uso",
      `La opción --${linea(sobraOpcion, 40)} no existe en confirmacion.`,
      2,
      ["No se ha ejecutado nada."],
      [unir(["confirmacion", valor(clave), id]) ?? CONFIRMACION],
    );
  }
  const c = await conectar(ctx);
  const yo = await leerYo(c);
  const app = yo.aplicaciones.find((a) => a.clave === clave);
  if (!app) {
    const parecido = parecidos(
      clave,
      yo.aplicaciones.map((a) => a.clave),
    )[0];
    throw new ErrorDys(
      "aplicacion_desconocida",
      `No conozco ${externo(clave, 40)}.${parecido ? ` ¿Quería decir ${externo(parecido)}?` : ""}`,
      2,
      parecido
        ? []
        : [`Sus aplicaciones: ${yo.aplicaciones.map((a) => a.clave).join(", ") || "ninguna"}.`],
      parecido ? [`dys confirmacion ${parecido} ${id}`] : ["dys"],
    );
  }
  const avisos = avisosDe(yo, ctx.env.ahora());
  return consultarConfirmacion(c, app, id, avisos);
}

/** `sincronizar`: registra una PR en el tablero y pasa a prueba solo si su commit ya está desplegado. */
async function sincronizar(ctx: Contexto): Promise<Resultado> {
  const params = validarOpcionesSincronizar(ctx.a.opciones);
  const c = await conectar(ctx);
  const yo = await leerYo(c);
  const app = yo.aplicaciones.find((a) => a.clave === "tablero");
  if (!app) {
    throw new ErrorDys(
      "aplicacion_desconocida",
      "No tiene acceso a la aplicación «tablero».",
      1,
      [`Sus aplicaciones: ${yo.aplicaciones.map((a) => a.clave).join(", ") || "ninguna"}.`],
      ["dys"],
    );
  }
  const avisos = avisosDe(yo, ctx.env.ahora());
  const sincronizador = ctx.env.sincronizador ?? crearSincronizadorGit();
  return ejecutarSincronizar(c, app, params, sincronizador, avisos);
}

/* ---- una aplicación y sus órdenes ---- */

function desconocida(clave: string, apps: readonly Aplicacion[]): ErrorDys {
  const candidatas = [...apps.map((a) => a.clave), ...PROPIAS];
  const parecido = parecidos(clave, candidatas)[0];
  const siguiente =
    parecido === undefined
      ? ["dys"]
      : parecido === "entrar"
        ? [ENTRAR]
        : parecido === "confirmacion"
          ? [CONFIRMACION]
          : parecido === "sincronizar"
            ? [USO_SINCRONIZAR]
            : [`dys ${parecido}`];
  return new ErrorDys(
    "aplicacion_desconocida",
    `No conozco ${externo(clave, 40)}.${parecido ? ` ¿Quería decir ${externo(parecido)}?` : ""}`,
    2,
    parecido ? [] : [`Sus aplicaciones: ${apps.map((a) => a.clave).join(", ") || "ninguna"}.`],
    siguiente,
  );
}

function listado(app: Aplicacion, ordenes: Orden[], avisos: string[]): Resultado {
  const consultar = ordenes.filter((o) => ejecutable(o) && o.nivel === "leer");
  const cambiar = ordenes.filter((o) => ejecutable(o) && o.nivel === "cambiar");
  const otras = ordenes.filter((o) => !ejecutable(o));
  const primera = [...consultar, ...cambiar]
    .map((o) => comandoDe(app.clave, o, ejemploDe(o)))
    .find((c) => c !== undefined);
  const formato = (o: Orden) =>
    `  ${o.nombre} — ${linea(o.explicacion, 110)}${o.confirmacionFuerte ? " (pide confirmación)" : ""}`;
  return {
    datos: {
      aplicacion: app,
      consultar: consultar.map((o) => ({ nombre: o.nombre, explicacion: o.explicacion })),
      cambiar: cambiar.map((o) => ({
        nombre: o.nombre,
        explicacion: o.explicacion,
        confirmacionFuerte: o.confirmacionFuerte,
      })),
      todaviaNo: otras.map((o) => o.nombre),
    },
    texto: [
      `${externo(app.nombre)} (${app.clave}): ${plural(consultar.length, "orden", "órdenes")} para consultar, ${plural(cambiar.length, "orden", "órdenes")} para cambiar.`,
      "",
      ...(consultar.length > 0
        ? ["Para consultar:", ...consultar.map(formato)]
        : ["No hay ninguna orden de consulta."]),
      ...(cambiar.length > 0 ? ["", "Para cambiar:", ...cambiar.map(formato)] : []),
      ...(otras.length > 0
        ? ["", `Todavía no desde dys: ${otras.map((o) => o.nombre).join(", ")}.`]
        : []),
    ],
    siguiente: [primera ?? "dys"],
    avisos,
  };
}

/** Una orden: la comprueba, la hace y cuenta qué ha pasado. */
async function hacer(
  ctx: Contexto,
  c: Conexion,
  app: Aplicacion,
  orden: Orden,
  ordenes: Orden[],
  avisos: string[],
): Promise<Resultado> {
  const { valores, cuerpo, sugeridos, fallos } = comprobar(orden, ctx.a.opciones);
  const guardar = ctx.a.opciones.get("guardar");
  let fichero: string | undefined;
  if (guardar !== undefined) {
    if (guardar.length === 1 && typeof guardar[0] === "string" && guardar[0] !== "")
      fichero = guardar[0];
    else fallos.push({ mensaje: "--guardar necesita el nombre de un fichero." });
  }
  const ayuda = unir([app.clave, orden.nombre, "--ayuda"]) as string;
  if (fallos.length > 0) {
    throw new ErrorDys(
      "uso",
      `La orden ${orden.nombre} no está bien escrita. No se ha ejecutado nada.`,
      2,
      fallos.map((f) => f.mensaje),
      [comandoDe(app.clave, orden, { ...ejemploDe(orden), ...valores, ...sugeridos }) ?? ayuda],
    );
  }
  const conFichero = (nombre: string) =>
    comandoDe(app.clave, orden, valores, ["--guardar", valor(nombre)]) ?? ayuda;
  if (!devuelveJson(orden) && fichero === undefined) {
    throw new ErrorDys(
      "necesita_guardar",
      `${orden.nombre} devuelve un fichero (${orden.devuelve.map((t) => linea(t, 80)).join(", ")}), no texto.`,
      2,
      [
        "Diga dónde guardarlo con --guardar <fichero>: dys no sobrescribe ningún fichero que ya exista.",
        "No se ha ejecutado nada.",
      ],
      [conFichero(nombreDeFichero(orden))],
    );
  }
  const existe = (nombre: string) =>
    new ErrorDys(
      "fichero_existe",
      `El fichero ${externo(nombre, 100)} ya existe: no se sobrescribe.`,
      2,
      ["Use otro nombre con --guardar. No se ha ejecutado nada."],
      [conFichero(nombre.replace(/(\.[^./\\]+)?$/, "-2$1"))],
    );
  if (fichero !== undefined && existsSync(fichero)) throw existe(fichero);

  const url = construirUrl(c.direccion, app.base, orden, valores);
  const r = await c.pedir(url, {
    metodo: orden.metodo,
    cuerpo,
    sujeto: "la orden",
    siguiente: [ayuda],
  });

  if (r.estado === 202 && r.bytes.length > 0) {
    const pendiente = leerConfirmacionPendiente(c, r, app, avisos);
    if (pendiente) return pendiente;
  }

  if (fichero !== undefined) {
    try {
      await writeFile(fichero, r.bytes, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") throw existe(fichero);
      throw new ErrorDys(
        "no_se_pudo_guardar",
        `No se ha podido guardar el fichero ${externo(fichero, 100)}.`,
        1,
        ["Compruebe que la carpeta existe y que puede escribir en ella."],
        [ayuda],
      );
    }
    const tipo = r.tipo === "" ? "tipo desconocido" : r.tipo;
    return {
      datos: { guardado: fichero, bytes: r.bytes.length, tipo },
      texto: [`Guardado en ${linea(fichero, 200)} (${r.bytes.length} bytes, ${linea(tipo, 80)}).`],
      siguiente: siguientesOVolver(app, orden, ordenes, valores),
      avisos,
    };
  }
  let datos: unknown = null;
  if (r.bytes.length > 0) {
    try {
      if (r.tipo !== "" && !/^application\/(?:[\w.+-]*\+)?json$/.test(r.tipo)) throw new Error();
      datos = c.json(r);
    } catch {
      throw new ErrorDys(
        "respuesta_no_json",
        "La aplicación ha respondido algo que no es JSON.",
        1,
        ["Si la orden devuelve un fichero, use --guardar <fichero>."],
        [ayuda],
      );
    }
  }
  return {
    datos,
    texto:
      r.bytes.length === 0 && orden.nivel === "cambiar" ? ["Hecho."] : presentar(datos, ctx.a.todo),
    siguiente: siguientesOVolver(app, orden, ordenes, valores, datos),
    avisos,
  };
}

const siguientesOVolver = (
  app: Aplicacion,
  orden: Orden,
  ordenes: Orden[],
  escritos: Record<string, string>,
  datos?: unknown,
): string[] => {
  const s = siguientesDe(app.clave, orden, ordenes, escritos, datos);
  return s.length > 0 ? s : [`dys ${app.clave}`];
};

async function aplicacion(
  ctx: Contexto,
  clave: string,
  nombre: string | undefined,
): Promise<Resultado> {
  const c = await conectar(ctx);
  const yo = await leerYo(c);
  const app = yo.aplicaciones.find((a) => a.clave === clave);
  if (!app) throw desconocida(clave, yo.aplicaciones);
  const { ordenes, descartadas } = await leerOrdenes(c, app);
  const avisos = [...avisosDe(yo, ctx.env.ahora()), ...avisoDeOrdenes(descartadas)];
  if (nombre === undefined) return listado(app, ordenes, avisos);

  const orden = ordenes.find((o) => o.nombre === nombre);
  if (!orden) {
    const parecido = parecidos(
      nombre,
      ordenes.map((o) => o.nombre),
    )[0];
    const similar = ordenes.find((o) => o.nombre === parecido);
    throw new ErrorDys(
      "orden_desconocida",
      `No hay ninguna orden ${externo(nombre, 40)} en ${externo(app.clave)}.${parecido ? ` ¿Quería decir ${externo(parecido)}?` : ""}`,
      2,
      parecido ? [] : [`Las órdenes de ${app.clave} están en: dys ${app.clave}`],
      [
        (similar && ejecutable(similar) && comandoDe(app.clave, similar, ejemploDe(similar))) ||
          `dys ${app.clave}`,
      ],
    );
  }
  if (ctx.a.ayuda) {
    return {
      datos: { orden },
      texto: ayudaDeOrden(orden),
      siguiente: [
        (ejecutable(orden) && comandoDe(app.clave, orden, ejemploDe(orden))) || `dys ${app.clave}`,
      ],
      avisos,
    };
  }
  if (!ejecutable(orden)) {
    const esArchivo = orden.datos.some((d) => d.donde === "archivo" || d.tipo === "archivo");
    throw new ErrorDys(
      "todavia_no",
      esArchivo
        ? `${orden.nombre} sube un fichero y todavía no se puede hacer desde dys.`
        : `${orden.nombre} no es una orden que dys sepa ejecutar todavía.`,
      2,
      [
        esArchivo
          ? "Por ahora dys no sube ficheros: hágalo desde la aplicación, en el navegador."
          : "Hágalo desde la aplicación, en el navegador.",
        "No se ha ejecutado nada.",
      ],
      [`dys ${app.clave}`],
    );
  }
  return hacer(ctx, c, app, orden, ordenes, avisos);
}

/** Ejecuta `dys`. Devuelve el código de salida; no usa `process`. */
export async function ejecutar(argv: readonly string[], exterior: EntornoDys): Promise<number> {
  const secretos: string[] = [];
  // Todo lo que sale pasa por aquí: limpio de caracteres de terminal y sin el token, venga de donde venga.
  const env: EntornoDys = {
    ...exterior,
    out: (t) => exterior.out(redactar(imprimible(t), secretos)),
    err: (t) => exterior.err(redactar(imprimible(t), secretos)),
  };
  const ctx: Contexto = { env, secretos, argv, a: leerArgumentos(argv) };
  try {
    rechazarTokenEnLaOrden(argv);
    const [primera, segunda, tercera, ...sobran] = ctx.a.posicionales;
    if (ctx.a.version) {
      imprimir(ctx, {
        datos: { version: VERSION_DYS },
        texto: [`dys ${VERSION_DYS}`],
        siguiente: [],
        avisos: [],
      });
      return 0;
    }
    const global = primera === undefined || PROPIAS.includes(primera);
    if ((ctx.a.ayuda && global) || primera === "ayuda") {
      if (primera === "ayuda" && segunda !== undefined) throw sobraAlgo(segunda);
      imprimir(ctx, {
        datos: { ayuda: AYUDA.join("\n") },
        texto: AYUDA,
        siguiente: [],
        avisos: [],
      });
      return 0;
    }
    if (primera === undefined) imprimir(ctx, await inicio(ctx));
    else if (primera === "entrar") {
      if (tercera !== undefined) throw sobraAlgo(tercera);
      imprimir(ctx, await entrar(ctx, segunda));
    } else if (primera === "salir") {
      if (segunda !== undefined) throw sobraAlgo(segunda);
      imprimir(ctx, await salir(ctx));
    } else if (primera === "instalar" || primera === "actualizar" || primera === "desinstalar") {
      if (segunda !== undefined) throw sobraAlgo(segunda);
      imprimir(
        ctx,
        primera === "instalar"
          ? await instalarDys(ctx)
          : primera === "actualizar"
            ? await actualizarPrograma(ctx)
            : await desinstalar(ctx.env),
      );
    } else if (primera === "confirmacion") {
      if (sobran.length > 0) throw sobraAlgo(sobran[0] ?? "");
      imprimir(ctx, await confirmacion(ctx, segunda, tercera));
    } else if (primera === "sincronizar") {
      if (segunda !== undefined) throw sobraAlgo(segunda);
      imprimir(ctx, await sincronizar(ctx));
    } else {
      if (tercera !== undefined || sobran.length > 0) throw sobraAlgo(tercera ?? "");
      imprimir(ctx, await aplicacion(ctx, primera, segunda));
    }
    return 0;
  } catch (e) {
    const error =
      e instanceof ErrorDys
        ? e
        : new ErrorDys(
            "inesperado",
            `Error inesperado de dys: ${linea(e instanceof Error ? e.message : String(e), 200)}`,
            1,
            ["Si se repite, avise a quien le dio dys."],
          );
    // Un límite de intentos se arregla esperando y repitiendo exactamente lo mismo.
    const repetida = error.clave === "demasiados_intentos" ? repetir(argv) : undefined;
    imprimirError(ctx, error, repetida ? [repetida] : []);
    return error.codigo;
  }
}

function sobraAlgo(texto: string): ErrorDys {
  return new ErrorDys(
    "sobra_algo",
    `Sobra ${externo(texto, 40)}: tras la orden solo van opciones --dato valor.`,
    2,
    ["Compruebe cómo se escribe: dys --ayuda", "No se ha ejecutado nada."],
    ["dys --ayuda"],
  );
}
