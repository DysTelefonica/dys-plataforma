import type { YoMaquina } from "../shared/maquinas.js";
import type { ResumenTarea } from "../shared/tablero.js";
import { ACCIONES } from "./acciones.js";
import { analizar, buscarOrden } from "./analizar.js";
import { Cliente, ErrorCli } from "./cliente.js";
import {
  type Contexto,
  type Entorno,
  faltas,
  leerConfiguracion,
  leerSecreto,
  problemaDireccion,
  type Resultado,
  VARIABLES,
} from "./entorno.js";
import { lineaTarea, textoResumen } from "./formatos.js";
import {
  ayudaOrden,
  CONTEXTO_MAX_POR_DEFECTO,
  contextoMinimo,
  guiaCompleta,
  guiaCorta,
  guiaTema,
  listaDeOrdenes,
  proponerTema,
  textoContexto,
  uso,
} from "./guia.js";
import { ORDEN_POR_NOMBRE } from "./ordenes.js";
import { imprimible, jsonImprimible, limpiar, normalizar } from "./texto.js";

/*
 * Punto de entrada del CLI, sin tocar `process` (salvo para leer la versión de Node): recibe los argumentos y el entorno y devuelve el código de
 * salida. Reglas de salida: con `--json`, solo JSON limpio en la salida estándar y todo lo demás al error
 * estándar; códigos 0 (bien), 1 (error del servicio o del entorno) y 2 (uso incorrecto, nada ejecutado).
 */

const PAR = "desarrollo";

/** Opciones con las que alguien intentaría pasar el secreto o el token en la línea de órdenes. */
const OPCION_SECRETA =
  /^--?(?:client[-_]?)?(?:secre\w*|password|passwd|contrase\w*|clave|token|pwd)(?:=|$)/i;

/** Rechaza el secreto como argumento sin repetirlo: ni la opción con su valor, ni un argumento igual al secreto. */
function rechazoDeSecreto(argv: readonly string[], env: Entorno["env"]): ErrorCli | undefined {
  let secreto: string | undefined;
  try {
    secreto = faltas(env).length === 0 ? leerSecreto(env) : undefined;
  } catch {
    secreto = undefined;
  }
  const delSecreto = (a: string) =>
    OPCION_SECRETA.test(a) || (secreto !== undefined && secreto.length >= 6 && a.includes(secreto));
  if (!argv.some(delSecreto)) return undefined;
  return new ErrorCli(
    "No pongas el secreto ni el token en la orden: queda en el historial de la consola y en los registros.",
    2,
    [
      `Define ${VARIABLES.secreto} (o ${VARIABLES.fichero} con la ruta de un fichero que lo contenga) y repite la orden sin él.`,
      `Windows (PowerShell):  $env:${VARIABLES.fichero} = "C:\\ruta\\secreto.txt"`,
      "No se ha ejecutado nada.",
    ],
    undefined,
  );
}

function escribirError(entorno: Entorno, e: ErrorCli) {
  entorno.err(`${limpiar(e.message).replace(/\n/g, "\n")}\n`);
  if (e.sugerencias.length > 0) entorno.err(`\n${e.sugerencias.map((s) => `  ${s}`).join("\n")}\n`);
}

function imprimir(entorno: Entorno, json: boolean, r: Resultado) {
  const siguiente =
    r.siguiente.length > 0
      ? `\nSiguiente paso:\n${r.siguiente.map((s) => `  ${s}`).join("\n")}\n`
      : "";
  const avisos = (r.avisos ?? []).map((a) => `${a}\n`).join("");
  if (json) {
    entorno.out(`${jsonImprimible(r.json)}\n`);
    if (avisos) entorno.err(avisos);
    if (r.texto.length > 0 && !esDatos(r)) entorno.err(`${r.texto.join("\n")}\n`);
    if (siguiente) entorno.err(siguiente);
    return;
  }
  entorno.out(`${r.texto.join("\n")}\n`);
  if (avisos) entorno.out(`\n${avisos}`);
  if (siguiente) entorno.out(siguiente);
}

/** `exportar` sin fichero escribe el JSON como texto: no se repite en el error estándar. */
const esDatos = (r: Resultado) => r.texto.length === 1 && r.texto[0]?.startsWith("{");

/* ---- órdenes que no llaman a la API de tareas ---- */

async function comprobar(entorno: Entorno, json: boolean): Promise<number> {
  type Paso = { paso: string; ok: boolean | null; detalle: string; solucion?: string };
  const pasos: Paso[] = [];
  const add = (paso: string, ok: boolean | null, detalle: string, solucion?: string) =>
    pasos.push({ paso, ok, detalle, ...(solucion && { solucion }) });
  const env = entorno.env;
  const major = Number(process.versions.node.split(".")[0]);
  add(
    "Node 20 o posterior",
    major >= 20,
    `Node ${process.versions.node}`,
    major >= 20 ? undefined : "Instala Node 20 o posterior.",
  );
  const url = env[VARIABLES.url]?.trim();
  const problema = url ? problemaDireccion(url) : "sin definir";
  add(
    `${VARIABLES.url}`,
    problema === undefined,
    problema ?? url ?? "",
    "Defínela: la dirección del servicio, p. ej. https://servidor.example/desarrollo",
  );
  add(
    `${VARIABLES.id}`,
    Boolean(env[VARIABLES.id]?.trim()),
    env[VARIABLES.id]?.trim() ? "definido" : "sin definir",
    "Define el id del cliente que te dieron.",
  );
  const faltaSecreto = faltas(env).filter((f) => /secreto/i.test(f));
  let secreto: string | undefined;
  if (faltaSecreto.length === 0) {
    try {
      secreto = leerSecreto(env);
    } catch (e) {
      add(
        "Secreto del cliente",
        false,
        e instanceof ErrorCli ? e.message : "no se puede leer",
        "Revisa el fichero o la variable.",
      );
    }
    if (secreto !== undefined)
      add(
        "Secreto del cliente",
        true,
        env[VARIABLES.fichero]?.trim()
          ? "leído del fichero (no se muestra)"
          : "leído de la variable (no se muestra)",
      );
  } else
    add(
      "Secreto del cliente",
      false,
      "sin definir o repetido",
      `Define ${VARIABLES.secreto} o ${VARIABLES.fichero} (solo una).`,
    );

  const listo = pasos.every((p) => p.ok);
  if (listo && url && secreto !== undefined) {
    const cliente = new Cliente(
      { url, clientId: (env[VARIABLES.id] as string).trim(), secreto },
      entorno.fetch,
    );
    try {
      const h = await cliente.sinToken<{ status?: string; commit?: string }>("/api/healthz");
      add(
        "El servidor responde",
        h.estado === 200,
        h.estado === 200
          ? `versión ${String(h.datos?.commit ?? "?").slice(0, 40)}`
          : `respondió ${h.estado}`,
        "Revisa la dirección: debe acabar en la raíz del servicio, sin /api.",
      );
      const t = await cliente.probarToken();
      add(
        "El servidor acepta el id y el secreto",
        t === undefined,
        t ? t.message : "token concedido (no se muestra)",
        t?.sugerencias[0],
      );
      if (!t) {
        const r = await cliente.pedir<YoMaquina>({ metodo: "GET", ruta: "/api/yo-maquina" });
        if (r.estado === 200) {
          const dias = Math.floor(
            (Date.parse(r.datos.secretoCaducaEn) - entorno.ahora().getTime()) / 86_400_000,
          );
          add(
            "Tu cliente",
            true,
            `${limpiar(r.datos.clientId)} · alcances: ${r.datos.alcances.join(", ")} · ${r.datos.aplicaciones.length} aplicaciones`,
          );
          add(
            "El secreto no caduca pronto",
            dias > 14,
            `caduca el ${r.datos.secretoCaducaEn.slice(0, 10)} (dentro de ${dias} días)`,
            "Pide un secreto nuevo a quien opera el servidor antes de que caduque.",
          );
          const l = await cliente.pedir<unknown[]>({ metodo: "GET", ruta: "/api/tareas" });
          add(
            "Puede leer tareas",
            l.estado === 200,
            l.estado === 200
              ? `${(l.datos as unknown[]).length} tareas visibles`
              : l.estado === 403
                ? "no tiene el alcance «leer»"
                : `respondió ${l.estado}`,
            l.estado === 403
              ? "Con el alcance «leer» se pueden listar tareas; sin él, solo escribir."
              : undefined,
          );
        } else add("Tu cliente", false, `respondió ${r.estado}`);
      }
    } catch (e) {
      if (e instanceof ErrorCli) add("Conexión", false, e.message, e.sugerencias[0]);
      else throw e;
    }
  }
  const bien = pasos.every((p) => p.ok !== false);
  if (json) {
    entorno.out(`${jsonImprimible({ ok: bien, pasos })}\n`);
    return bien ? 0 : 1;
  }
  const salida = ["Comprobación, paso a paso:"];
  pasos.forEach((p, i) => {
    salida.push(`  ${i + 1}. ${p.ok ? "OK    " : "FALLA "} ${p.paso}: ${limpiar(p.detalle)}`);
    if (!p.ok && p.solucion) salida.push(`            → ${p.solucion}`);
  });
  if (!listo)
    salida.push(
      "  (Los pasos de conexión no se prueban hasta que la configuración esté completa.)",
    );
  salida.push(
    "",
    bien ? "Todo bien. Siguiente paso:" : "Corrige el primer FALLA y repite. Siguiente paso:",
    bien
      ? `  ${PAR} aplicaciones\n  ${PAR} guia --corta`
      : `  ${PAR} comprobar\n  ${PAR} guia entorno`,
  );
  entorno.out(`${salida.join("\n")}\n`);
  return bien ? 0 : 1;
}

async function contexto(ctx: Contexto): Promise<Resultado> {
  const max = (ctx.valores.opciones.max as number | undefined) ?? CONTEXTO_MAX_POR_DEFECTO;
  const minimo = contextoMinimo();
  if (max < minimo)
    throw new ErrorCli(`--max ${max} es demasiado pequeño: la guía corta ya ocupa casi todo.`, 2, [
      `El mínimo es ${minimo}. Ejemplo: ${PAR} contexto --max ${Math.max(minimo, 8000)}`,
    ]);
  const foto = ctx.entorno.ahora().toISOString().slice(0, 16).replace("T", " ");
  let texto: string;
  try {
    const app = ctx.valores.opciones.aplicacion as string | undefined;
    const r = await ctx.cliente().pedir<ResumenTarea[]>({
      metodo: "GET",
      ruta: `/api/tareas${app ? `?aplicacion=${encodeURIComponent(app)}` : ""}`,
    });
    if (r.estado !== 200) throw new ErrorCli(`El servidor respondió ${r.estado}.`, 1);
    const tareas = r.datos;
    const abiertas = tareas.filter((t) => t.columna !== "aprobada" && t.columna !== "descartada");
    const cerradas = tareas.length - abiertas.length;
    const estado = [
      ...textoResumen(tareas).texto,
      "",
      `Tareas abiertas (${abiertas.length}; las ${cerradas} cerradas no se listan):`,
      ...abiertas.map(lineaTarea),
    ];
    texto = textoContexto(estado, max, `foto del ${foto} UTC`);
  } catch (e) {
    if (!(e instanceof ErrorCli)) throw e;
    texto = textoContexto(
      [],
      max,
      `foto del ${foto} UTC`,
      `(No se pudo leer el estado: ${limpiar(e.message.split("\n")[0] ?? "")}. Ejecuta \`${PAR} comprobar\`.)`,
    );
  }
  return { json: { texto, caracteres: texto.length }, texto: [texto], siguiente: [] };
}

function sinConexion(nombre: string, ctx: Contexto): Resultado | undefined {
  const o = ctx.valores;
  switch (nombre) {
    case "guia": {
      const tema = o.posicionales.tema as string | undefined;
      if (tema !== undefined) {
        const t = guiaTema(tema);
        if (t === undefined)
          throw new ErrorCli(proponerTema(tema)[0] as string, 2, proponerTema(tema).slice(1));
        return { json: { texto: t }, texto: [t], siguiente: [] };
      }
      const t = o.opciones.corta ? guiaCorta() : guiaCompleta();
      return {
        json: { texto: t },
        texto: [t],
        siguiente: o.opciones.corta
          ? [`${PAR} guia   (la completa)`, `${PAR} comprobar`]
          : [`${PAR} guia --corta   (una página para un chat)`, `${PAR} comprobar`],
      };
    }
    case "ayuda": {
      const n = o.posicionales.orden as string | undefined;
      if (n === undefined)
        return { json: { texto: listaDeOrdenes() }, texto: [listaDeOrdenes()], siguiente: [] };
      const orden = ORDEN_POR_NOMBRE.get(normalizar(n));
      if (!orden) {
        const b = buscarOrden(n);
        throw new ErrorCli(b.mensaje ?? `No existe la orden «${n}».`, 2, b.sugerencias);
      }
      const t = ayudaOrden(orden);
      return { json: { texto: t }, texto: [t], siguiente: [] };
    }
    default:
      return undefined;
  }
}

/** Ejecuta una orden del CLI. Devuelve el código de salida; no usa `process`. */
export async function ejecutar(argv: readonly string[], exterior: Entorno): Promise<number> {
  // Todo lo que se imprime pasa por aquí: ninguna orden puede olvidarse de limpiarlo.
  const entorno: Entorno = {
    ...exterior,
    out: (t) => exterior.out(imprimible(t)),
    err: (t) => exterior.err(imprimible(t)),
  };
  const secreto = rechazoDeSecreto(argv, entorno.env);
  if (secreto) {
    escribirError(entorno, secreto);
    return 2;
  }
  const [nombre, ...resto] = argv;
  if (nombre === undefined || ["--ayuda", "-h", "--help", "help"].includes(nombre)) {
    entorno.out(`${listaDeOrdenes()}\n`);
    return 0;
  }
  if (nombre === "--version" || nombre === "version") {
    entorno.out("desarrollo (CLI), informe de formato 1\n");
    return 0;
  }
  const b = buscarOrden(nombre);
  if (!b.orden) {
    escribirError(entorno, new ErrorCli(`${b.mensaje} No se ha ejecutado nada.`, 2, b.sugerencias));
    return 2;
  }
  const orden = b.orden;
  const { valores, errores } = analizar(orden, resto);
  if (errores.length > 0 || !valores) {
    entorno.err(`Uso incorrecto de «${orden.nombre}». No se ha ejecutado nada.\n`);
    for (const e of errores) {
      entorno.err(`  - ${limpiar(e.mensaje)}\n`);
      for (const s of e.sugerencias) entorno.err(`      ${limpiar(s)}\n`);
    }
    entorno.err(
      `\nCómo se usa:\n  ${uso(orden)}\n\nSiguiente paso:\n  ${PAR} ayuda ${orden.nombre}\n`,
    );
    return 2;
  }
  if (valores.ayuda) {
    entorno.out(`${ayudaOrden(orden)}\n`);
    return 0;
  }

  let cliente: Cliente | undefined;
  const ctx: Contexto = {
    entorno,
    orden,
    valores,
    argv: resto,
    cliente() {
      if (!cliente) cliente = new Cliente(leerConfiguracion(entorno.env), entorno.fetch);
      return cliente;
    },
  };
  try {
    if (orden.nombre === "comprobar") return await comprobar(entorno, valores.json);
    const local = sinConexion(orden.nombre, ctx);
    const resultado =
      local ??
      (orden.nombre === "contexto"
        ? await contexto(ctx)
        : await (ACCIONES[orden.nombre] as (c: Contexto) => Promise<Resultado>)(ctx));
    imprimir(entorno, valores.json, resultado);
    return resultado.codigo ?? 0;
  } catch (e) {
    if (e instanceof ErrorCli) {
      escribirError(entorno, e);
      return e.codigo;
    }
    entorno.err(
      `Error inesperado del CLI: ${limpiar(e instanceof Error ? e.message : String(e))}\nSi se repite, ejecuta \`${PAR} comprobar\`.\n`,
    );
    return 1;
  }
}
