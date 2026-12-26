import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { type Informe, informeSchema, VERSION_INFORME } from "../shared/informe.js";
import type { YoMaquina } from "../shared/maquinas.js";
import {
  type Cobertura,
  type Columna,
  codigoTarea,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  estaRetirado,
  PANTALLAZO_MAX_BYTES,
  PANTALLAZO_RETIRADO,
  PANTALLAZOS_MAX,
  type ResumenTarea,
  type Vinculo,
} from "../shared/tablero.js";
import { ErrorCli, type Peticion } from "./cliente.js";
import type { Contexto, Resultado } from "./entorno.js";
import { lineaTarea, textoDetalle, textoResumen, textoTraza } from "./formatos.js";
import { informeMarkdown } from "./informe-md.js";
import {
  generarPanel,
  SECCIONES_PANEL,
  SECCIONES_POR_DEFECTO,
  type SeccionPanel,
} from "./panel.js";
import { avisoDePaso } from "./pasos.js";
import {
  AVISO_DATOS_INTERNOS,
  dato,
  jsonImprimible,
  leerFecha,
  limpiar,
  parecidos,
} from "./texto.js";

/* Lo que hace cada orden. Las definiciones (qué acepta, ejemplos, errores) están en ordenes.ts. */

const cod = codigoTarea;
const LIMITE_LISTA = 40;
const PAR = "desarrollo";

type Cuerpo = Record<string, unknown>;
const ok = (estado: number) => estado >= 200 && estado < 300;

/** El texto de un argumento para copiarlo en una orden: entre comillas dobles si hace falta. */
export function citar(a: string): string {
  return /^[\w.:/\\#@%+=,-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`;
}

/* ---- errores de la API explicados ---- */
function errorApi(ctx: Contexto, estado: number, datos: unknown): ErrorCli {
  const msg =
    typeof (datos as { error?: unknown })?.error === "string"
      ? limpiar((datos as { error: string }).error)
      : "";
  const o = ctx.orden;
  const sug: string[] = [];
  let cabecera = `El servidor respondió ${estado}${msg ? `: ${msg}` : "."}`;
  if (estado === 400) sug.push(`Revisa los datos de la orden: ${PAR} ayuda ${o.nombre}`);
  else if (estado === 403) {
    cabecera = `Tu cliente no puede hacer esto${o.alcance ? ` («${o.nombre}» necesita el alcance «${o.alcance}»)` : ""}.`;
    sug.push(
      `Mira los alcances de tu cliente: ${PAR} comprobar`,
      "Los alcances los concede quien opera el servidor; no se pueden cambiar desde aquí.",
    );
  } else if (estado === 404)
    sug.push(
      `Mira qué hay: ${PAR} listar`,
      `Si ves la tarea en la pantalla pero aquí no, tu cliente no tiene esa aplicación: ${PAR} aplicaciones`,
    );
  else if (estado === 409)
    sug.push(
      `Mira en qué columna está la tarea: ${PAR} ver <tarea>`,
      `Los pasos permitidos: ${PAR} guia columnas`,
    );
  else if (estado === 422) sug.push(`Qué falta, paso a paso: ${PAR} ayuda ${o.nombre}`);
  else if (estado === 413) sug.push("Cada pantallazo pesa 5 MB como mucho.");
  else if (estado === 415) sug.push("Solo se admiten imágenes PNG o JPEG.");
  else if (estado >= 500) {
    cabecera = `El servidor ha fallado (${estado}).`;
    sug.push("Repite la orden en un minuto. Si sigue igual, avisa a quien opera el servidor.");
  } else if (estado === 401) {
    cabecera = "El servidor rechaza el acceso (401).";
    sug.push(`Ejecuta ${PAR} comprobar`);
  }
  for (const e of o.errores) {
    if (msg && e.cuando.includes(msg.slice(0, 25))) sug.push(e.solucion);
  }
  return new ErrorCli(cabecera, 1, sug, estado);
}

async function api<T>(ctx: Contexto, p: Peticion): Promise<T> {
  const r = await ctx.cliente().pedir<T>(p);
  if (!ok(r.estado)) throw errorApi(ctx, r.estado, r.datos);
  return r.datos;
}

const detalle = (ctx: Contexto, id: number) =>
  api<DetalleTarea>(ctx, { metodo: "GET", ruta: `/api/tareas/${id}` });
const intentarDetalle = (ctx: Contexto, id: number) => detalle(ctx, id).catch(() => undefined);

const textoOpc = (ctx: Contexto, n: string) => ctx.valores.opciones[n] as string | undefined;
const listaOpc = (ctx: Contexto, n: string) =>
  (ctx.valores.opciones[n] as string[] | undefined) ?? [];
const numerosOpc = (ctx: Contexto, n: string) =>
  (ctx.valores.opciones[n] as number[] | undefined) ?? [];
const tareaId = (ctx: Contexto) => ctx.valores.posicionales.tarea as number;

/* ---- siguientes pasos ---- */
export function siguientesDeTarea(
  codigo: string,
  t?: { columna: Columna; numPrs?: number; numIssues?: number },
): string[] {
  const c = t?.columna;
  const comentar = `${PAR} comentar ${codigo} --texto "<qué has hecho>"`;
  switch (c) {
    case "backlog":
      return [
        `${PAR} planificar ${codigo} --fecha <AAAA-MM-DD> --motivo "<por qué>"`,
        `${PAR} descartar ${codigo} --motivo "<por qué>"`,
        comentar,
      ];
    case "planificada":
      return [
        `${PAR} vincular ${codigo} --issue <número de la issue>   (la primera issue la pasa a «En desarrollo»)`,
        `${PAR} fechas ${codigo} --prevista <AAAA-MM-DD> --motivo "<por qué>"`,
      ];
    case "desarrollo":
      return (t?.numPrs ?? 0) > 0
        ? [`${PAR} mover ${codigo} --a prueba   (ya tiene PR)`, comentar]
        : [
            `${PAR} vincular ${codigo} --pr <número de la PR>   (hace falta una PR para pasar a prueba)`,
            comentar,
          ];
    case "prueba":
      return [
        `${PAR} traza ${codigo}`,
        "Solo una persona aprueba o rechaza, desde la pantalla. Espera su ficha.",
      ];
    case "rechazada":
      return [
        `${PAR} vincular ${codigo} --issue <número de una issue NUEVA>   (empieza la ronda siguiente)`,
        `${PAR} traza ${codigo}`,
      ];
    case "aprobada":
    case "descartada":
      return [`${PAR} traza ${codigo}`, `${PAR} listar --columna desarrollo,prueba`];
    default:
      return [`${PAR} ver ${codigo}`, `${PAR} traza ${codigo}`];
  }
}

/* ---- escrituras: un plan que se enseña (--simular) o se ejecuta ---- */
type Binario = { nombre: string; tipo: string; bytes: Uint8Array };
type Escritura = {
  metodo: "POST" | "PUT";
  ruta: string;
  cuerpo?: Cuerpo;
  binario?: Binario;
  que: string;
};

const vistaPeticion = (e: Escritura) =>
  e.binario
    ? `${e.metodo} ${e.ruta}  (fichero ${e.binario.nombre}, ${e.binario.bytes.length} bytes, ${e.binario.tipo})`
    : `${e.metodo} ${e.ruta}${e.cuerpo ? `  ${JSON.stringify(e.cuerpo)}` : ""}`;

function simulacion(
  ctx: Contexto,
  plan: Escritura[],
  avisos: string[],
  estadoActual?: string,
): Resultado {
  const sin = ctx.argv.filter((a) => a !== "--simular");
  const orden = `${PAR} ${ctx.orden.nombre} ${sin.map(citar).join(" ")}`.trim();
  return {
    json: {
      simulado: true,
      peticiones: plan.map((e) => ({
        metodo: e.metodo,
        ruta: e.ruta,
        cuerpo: e.cuerpo ?? null,
        fichero: e.binario?.nombre ?? null,
      })),
    },
    texto: [
      "SIMULACIÓN: no se ha cambiado nada.",
      ...(estadoActual ? [estadoActual] : []),
      "Haría esto:",
      ...plan.map((e, i) => `  ${i + 1}. ${e.que}\n     ${vistaPeticion(e)}`),
    ],
    avisos,
    siguiente: [`${orden}   (lo mismo, de verdad)`],
  };
}

async function ejecutarPlan(
  ctx: Contexto,
  plan: Escritura[],
): Promise<{ datos: unknown[]; hechos: string[] }> {
  const datos: unknown[] = [];
  const hechos: string[] = [];
  for (const e of plan) {
    try {
      datos.push(
        await api(ctx, {
          metodo: e.metodo,
          ruta: e.ruta,
          ...(e.cuerpo && { cuerpo: e.cuerpo }),
          ...(e.binario && { binario: { tipo: e.binario.tipo, bytes: e.binario.bytes } }),
        }),
      );
      hechos.push(e.que);
    } catch (err) {
      if (err instanceof ErrorCli && hechos.length > 0) {
        throw new ErrorCli(
          `${err.message}\nFalló: ${e.que}`,
          err.codigo,
          [`Ya hecho antes del fallo: ${hechos.join("; ")}.`, ...err.sugerencias],
          err.estado,
        );
      }
      if (err instanceof ErrorCli)
        throw new ErrorCli(
          `${err.message}\nFalló: ${e.que}`,
          err.codigo,
          err.sugerencias,
          err.estado,
        );
      throw err;
    }
  }
  return { datos, hechos };
}

/** Escritura sobre una tarea: simula o ejecuta, y termina con el estado y el siguiente paso. */
async function escribirTarea(
  ctx: Contexto,
  id: number,
  orden: "planificar" | "descartar" | "vincular" | "mover" | undefined,
  plan: Escritura[],
): Promise<Resultado> {
  const codigo = cod(id);
  if (ctx.valores.simular) {
    const antes = await intentarDetalle(ctx, id);
    const avisos: string[] = [];
    if (antes && orden) {
      const aviso = avisoDePaso(orden, antes.columna);
      if (aviso) avisos.push(aviso);
    }
    return simulacion(ctx, plan, avisos, antes ? `Ahora: ${lineaTarea(antes)}` : undefined);
  }
  const { datos, hechos } = await ejecutarPlan(ctx, plan);
  const ultimo = datos[datos.length - 1] as Partial<DetalleTarea> | undefined;
  const resumen =
    ultimo && typeof ultimo.columna === "string" ? (ultimo as DetalleTarea) : undefined;
  return {
    json: datos.length === 1 ? datos[0] : datos,
    texto: [
      `Hecho en ${codigo}: ${hechos.join("; ")}.`,
      ...(resumen
        ? [lineaTarea(resumen)]
        : ["(Tu cliente no tiene «leer»: no se puede enseñar el estado nuevo.)"]),
    ],
    siguiente: siguientesDeTarea(codigo, resumen),
  };
}

/* ---- pantallazos ---- */
const MAGIA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAGIA_JPEG = [0xff, 0xd8, 0xff];

export function leerImagenes(rutas: readonly string[], ya = 0): Binario[] {
  if (ya + rutas.length > PANTALLAZOS_MAX) {
    throw new ErrorCli(
      `Como mucho ${PANTALLAZOS_MAX} pantallazos por tarea o ronda, y has pasado ${rutas.length}.`,
      2,
    );
  }
  return rutas.map((ruta) => {
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(resolve(ruta));
    } catch {
      throw new ErrorCli(`No se puede leer el pantallazo «${ruta}».`, 2, [
        "Comprueba la ruta (en Windows, entre comillas si tiene espacios) y que el fichero existe.",
      ]);
    }
    const nombre = ruta.split(/[\\/]/).pop() ?? ruta;
    const empieza = (m: number[]) => m.every((b, i) => bytes[i] === b);
    const tipo = empieza(MAGIA_PNG) ? "image/png" : empieza(MAGIA_JPEG) ? "image/jpeg" : undefined;
    if (!tipo)
      throw new ErrorCli(`«${nombre}» no es una imagen PNG ni JPEG.`, 2, [
        "Guarda el pantallazo como PNG o JPEG.",
      ]);
    if (bytes.length > PANTALLAZO_MAX_BYTES)
      throw new ErrorCli(`«${nombre}» pesa más de 5 MB.`, 2, ["Reduce la imagen o recórtala."]);
    return { nombre, tipo, bytes };
  });
}

const escrituraImagen = (id: number, b: Binario): Escritura => ({
  metodo: "POST",
  ruta: `/api/tareas/${id}/pantallazos`,
  binario: b,
  que: `subir el pantallazo ${b.nombre}`,
});

/* ---- órdenes de consulta ---- */
async function aplicacionesOrden(ctx: Contexto): Promise<Resultado> {
  const yo = await api<YoMaquina>(ctx, { metodo: "GET", ruta: "/api/yo-maquina" });
  const texto = [
    "Aplicaciones (la clave va en --aplicacion):",
    ...yo.aplicaciones.map((a) => `  ${a.clave.padEnd(16)} ${limpiar(a.nombre)}`),
    `Tu cliente: ${limpiar(yo.clientId)} (${dato(yo.nombre)}) · alcances: ${yo.alcances.join(", ")}`,
    `Su secreto caduca el ${yo.secretoCaducaEn.slice(0, 10)}.`,
  ];
  const primera = yo.aplicaciones[0]?.clave ?? "<clave>";
  return {
    json: yo,
    texto,
    siguiente: [
      `${PAR} resumen`,
      `${PAR} listar --aplicacion ${primera} --columna desarrollo,prueba`,
    ],
  };
}

async function tareasDe(
  ctx: Contexto,
  extra: Record<string, string | undefined> = {},
): Promise<ResumenTarea[]> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const s = q.toString();
  return api<ResumenTarea[]>(ctx, { metodo: "GET", ruta: `/api/tareas${s ? `?${s}` : ""}` });
}

async function resumenOrden(ctx: Contexto): Promise<Resultado> {
  const tareas = await tareasDe(ctx, { aplicacion: textoOpc(ctx, "aplicacion") });
  const { texto, conteo } = textoResumen(tareas);
  const aplicaciones: Record<string, number> = {};
  for (const t of tareas) aplicaciones[t.aplicacion] = (aplicaciones[t.aplicacion] ?? 0) + 1;
  const siguiente: string[] = [];
  if (conteo.desarrollo + conteo.prueba + conteo.rechazada > 0)
    siguiente.push(`${PAR} listar --columna desarrollo,prueba,rechazada`);
  if (conteo.backlog > 0) siguiente.push(`${PAR} listar --columna backlog`);
  siguiente.push(`${PAR} informe`);
  return { json: { total: tareas.length, columnas: conteo, aplicaciones }, texto, siguiente };
}

async function listarOrden(ctx: Contexto): Promise<Resultado> {
  const columnas = (ctx.valores.opciones.columna as string[] | undefined) ?? [];
  const tareas = await tareasDe(ctx, {
    aplicacion: textoOpc(ctx, "aplicacion"),
    columna: columnas.join(",") || undefined,
    sinPr: ctx.valores.opciones["sin-pr"] ? "true" : undefined,
    solicitante: textoOpc(ctx, "solicitante"),
    resolutor: textoOpc(ctx, "resolutor"),
  });
  const limite = (ctx.valores.opciones.limite as number | undefined) ?? LIMITE_LISTA;
  const texto = [
    `${tareas.length} tarea${tareas.length === 1 ? "" : "s"}${tareas.length > limite ? ` (se enseñan ${limite}; más con --limite)` : ""}:`,
  ];
  texto.push(...tareas.slice(0, limite).map(lineaTarea));
  if (tareas.length === 0)
    texto.push("Ninguna con esos filtros. Quita algún filtro o mira `desarrollo resumen`.");
  const primera = tareas[0];
  return {
    json: tareas,
    texto,
    siguiente: primera
      ? [`${PAR} ver ${primera.codigo}`, `${PAR} traza ${primera.codigo}`]
      : [`${PAR} resumen`],
  };
}

async function verOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const t = await detalle(ctx, id);
  const texto = textoDetalle(t, ctx.valores.opciones.todo === true);
  const carpeta = textoOpc(ctx, "descargar");
  const guardados: string[] = [];
  if (carpeta !== undefined) {
    // Uno retirado ya no tiene fichero: se salta, no se pide.
    const bajables = t.pantallazos.filter((p) => !estaRetirado(p));
    let retirados = t.pantallazos.length - bajables.length;
    // El número acaba en el nombre del fichero: si no lo es, el servidor elegiría dónde se escribe.
    if (!bajables.every((p) => Number.isSafeInteger(p.id) && p.id > 0)) {
      throw new ErrorCli(
        "El servidor ha enviado un pantallazo con un identificador no válido. No se ha guardado nada.",
        1,
        [
          "Avisa a quien opera el servidor y comprueba que DESARROLLO_URL es la dirección correcta.",
        ],
      );
    }
    const destino = resolve(carpeta);
    mkdirSync(destino, { recursive: true });
    for (const p of bajables) {
      const r = await ctx.cliente().pedir({
        metodo: "GET",
        ruta: `/api/tareas/${id}/pantallazos/${p.id}`,
        esperaBinario: true,
      });
      // Se ha retirado después de leer la tarea.
      if ((r.datos as { error?: unknown } | undefined)?.error === PANTALLAZO_RETIRADO) {
        retirados++;
        continue;
      }
      if (!ok(r.estado) || !r.bytes) throw errorApi(ctx, r.estado, r.datos);
      const fichero = join(
        destino,
        `${cod(id)}-pantallazo-${p.id}.${p.tipo === "image/png" ? "png" : "jpg"}`,
      );
      writeFileSync(fichero, r.bytes);
      guardados.push(fichero);
    }
    texto.push(
      guardados.length > 0
        ? `Pantallazos guardados (${guardados.length}):`
        : retirados > 0
          ? "No queda ningún pantallazo que bajar."
          : "La tarea no tiene pantallazos.",
      ...guardados.map((g) => `  ${g}`),
    );
    if (retirados > 0) texto.push(`Omitidos por estar retirados: ${retirados}.`);
  }
  return {
    json: guardados.length > 0 ? { ...t, descargados: guardados } : t,
    texto,
    siguiente: siguientesDeTarea(cod(id), t),
  };
}

const vinculoJson = (v: Vinculo) => ({
  repositorio: v.repositorio,
  numero: v.numero,
  url: v.url,
  motivoTarde: v.motivoTarde,
});

async function trazaOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const t = await detalle(ctx, id);
  const rondas = t.rondas.map((r) => ({
    ronda: r.numero,
    issues: r.issues.map(vinculoJson),
    prs: r.prs.map(vinculoJson),
    version: r.version,
    resultado: r.ficha?.resultado ?? null,
    fichaEn: r.ficha?.enviadaEn ?? null,
  }));
  return {
    json: {
      id: t.id,
      codigo: t.codigo,
      titulo: t.titulo,
      aplicacion: t.aplicacion,
      columna: t.columna,
      creadaEn: t.creadaEn,
      solicitantes: t.solicitantes,
      resolutores: t.resolutores,
      rondas,
    },
    texto: textoTraza(t),
    siguiente: siguientesDeTarea(cod(id), t).concat(
      `Pon ${cod(id)} en el título de la issue y de la PR para que el código también la nombre.`,
    ),
  };
}

/**
 * El repositorio de un número suelto: el de la aplicación elegida (`--aplicacion`) o, sin ella, el que
 * comparten todas las aplicaciones del cliente. Con varios repositorios distintos, pide elegir.
 */
async function repositorioDeNumero(ctx: Contexto, numero: number): Promise<string> {
  const yo = await api<YoMaquina>(ctx, { metodo: "GET", ruta: "/api/yo-maquina" });
  const clave = textoOpc(ctx, "aplicacion");
  if (clave !== undefined) {
    const elegida = yo.aplicaciones.find((x) => x.clave === clave);
    if (!elegida) {
      throw new ErrorCli(`«${clave}» no es una de las aplicaciones de tu cliente.`, 2, [
        `Mira las claves con: ${PAR} aplicaciones`,
      ]);
    }
    return elegida.repositorio;
  }
  const repositorios = [...new Set(yo.aplicaciones.map((x) => x.repositorio))];
  if (repositorios.length === 1 && repositorios[0]) return repositorios[0];
  throw new ErrorCli("Falta el repositorio (propietario/repo).", 2, [
    `Dime la aplicación: ${PAR} buscar ${numero} --aplicacion <clave>   (claves: ${yo.aplicaciones.map((x) => x.clave).join(", ") || "ninguna"})`,
    `O el repositorio: ${PAR} buscar --issue ${numero} --repositorio org-ejemplo/repo-alfa`,
    `O el atajo: ${PAR} buscar org-ejemplo/repo-alfa#${numero}`,
    `Si no lo sabes, mira una tarea que ya tenga vínculos: ${PAR} ver <tarea>`,
  ]);
}

async function buscarOrden(ctx: Contexto): Promise<Resultado> {
  const ref = ctx.valores.posicionales.referencia as string | undefined;
  const m = ref ? /^([^#\s]+)#(\d{1,10})$/.exec(ref) : undefined;
  const suelto = ref && !m ? /^#?(\d{1,10})$/.exec(ref) : undefined;
  if (ref && !m && !suelto)
    throw new ErrorCli(
      `«${ref}» no tiene la forma propietario/repo#número ni es un número (20 o #20).`,
      2,
      [
        "Ejemplo: org-ejemplo/repo-alfa#20",
        `O un número y la aplicación: ${PAR} buscar 20 --aplicacion alfa`,
      ],
    );
  const issue = ctx.valores.opciones.issue as number | undefined;
  const pr = ctx.valores.opciones.pr as number | undefined;
  if (issue !== undefined && pr !== undefined)
    throw new ErrorCli("Pon --issue o --pr, no las dos.", 2);
  const numero = issue ?? pr ?? (m ? Number(m[2]) : suelto ? Number(suelto[1]) : undefined);
  if (numero === undefined)
    throw new ErrorCli("Falta el número: --issue <n> o --pr <n>.", 2, [
      `Ejemplo: ${PAR} buscar --issue 20 --repositorio org-ejemplo/repo-alfa`,
    ]);
  const repositorio =
    textoOpc(ctx, "repositorio") ?? m?.[1] ?? (await repositorioDeNumero(ctx, numero));
  const tipo = pr !== undefined ? "pr" : "issue";
  const q = new URLSearchParams({ repositorio, numero: String(numero), tipo });
  const r = await api<Cobertura[]>(ctx, { metodo: "GET", ruta: `/api/vinculos?${q}` });
  const texto =
    r.length === 0
      ? [`Ninguna tarea cubre ${tipo === "pr" ? "la PR" : "la issue"} ${repositorio}#${numero}.`]
      : [
          `${tipo === "pr" ? "La PR" : "La issue"} ${repositorio}#${numero} cubre ${r.length} ${r.length === 1 ? "ronda" : "rondas"}:`,
          ...r.map((c) => `  ${lineaTarea(c.tarea)}  (ronda ${c.ronda})`),
        ];
  return {
    json: r,
    texto,
    siguiente: r[0]
      ? [`${PAR} traza ${r[0].tarea.codigo}`]
      : [`${PAR} listar --columna desarrollo,prueba`],
  };
}

/* ---- órdenes de escritura ---- */
async function crearOrden(ctx: Contexto): Promise<Resultado> {
  const o = ctx.valores.opciones;
  const imagenes = leerImagenes(listaOpc(ctx, "pantallazo"));
  const cuerpo: Cuerpo = {
    aplicacion: o.aplicacion,
    titulo: o.titulo,
    descripcion: o.descripcion,
    solicitantes: listaOpc(ctx, "solicitante"),
    ...(o.pantalla !== undefined && { pantalla: o.pantalla }),
  };
  if (ctx.valores.simular) {
    const plan: Escritura[] = [
      { metodo: "POST", ruta: "/api/tareas", cuerpo, que: `crear la tarea «${o.titulo}»` },
    ];
    for (const b of imagenes)
      plan.push({ ...escrituraImagen(0, b), ruta: "/api/tareas/<nueva>/pantallazos" });
    return simulacion(ctx, plan, []);
  }
  const creada = await api<{ id: number; codigo?: string } & Partial<DetalleTarea>>(ctx, {
    metodo: "POST",
    ruta: "/api/tareas",
    cuerpo,
  });
  const codigo = creada.codigo ?? cod(creada.id);
  const fallos: string[] = [];
  let subidos = 0;
  for (const b of imagenes) {
    try {
      await api(ctx, {
        metodo: "POST",
        ruta: `/api/tareas/${creada.id}/pantallazos`,
        binario: { tipo: b.tipo, bytes: b.bytes },
      });
      subidos++;
    } catch (e) {
      fallos.push(`${b.nombre} (${e instanceof ErrorCli ? e.message.split("\n")[0] : "error"})`);
    }
  }
  const texto = [
    `Tarea creada: ${codigo} en «Propuestas».`,
    ...(creada.columna ? [lineaTarea(creada as ResumenTarea)] : []),
  ];
  if (imagenes.length > 0) texto.push(`Pantallazos subidos: ${subidos} de ${imagenes.length}.`);
  const reintento = imagenes
    .filter((b) => fallos.some((f) => f.startsWith(b.nombre)))
    .map(
      (b) =>
        `${PAR} adjuntar ${codigo} --pantallazo ${citar(listaOpc(ctx, "pantallazo").find((r) => r.split(/[\\/]/).pop() === b.nombre) ?? b.nombre)}`,
    );
  if (fallos.length > 0) {
    texto.push(
      `NO se subieron: ${fallos.join("; ")}. La tarea y los demás pantallazos se conservan: no la crees otra vez.`,
    );
  }
  return {
    json: { ...creada, pantallazosSubidos: subidos, pantallazosFallidos: fallos },
    texto,
    siguiente:
      fallos.length > 0
        ? reintento
        : siguientesDeTarea(
            codigo,
            creada.columna ? { columna: creada.columna } : { columna: "backlog" },
          ),
    codigo: fallos.length > 0 ? 1 : 0,
  };
}

const comentarOrden = (ctx: Contexto) =>
  escribirTarea(ctx, tareaId(ctx), undefined, [
    {
      metodo: "POST",
      ruta: `/api/tareas/${tareaId(ctx)}/comentarios`,
      cuerpo: { texto: ctx.valores.opciones.texto },
      que: "añadir el comentario",
    },
  ]);

async function adjuntarOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const imagenes = leerImagenes(listaOpc(ctx, "pantallazo"));
  return escribirTarea(
    ctx,
    id,
    undefined,
    imagenes.map((b) => escrituraImagen(id, b)),
  );
}

const planificarOrden = (ctx: Contexto) =>
  escribirTarea(ctx, tareaId(ctx), "planificar", [
    {
      metodo: "POST",
      ruta: `/api/tareas/${tareaId(ctx)}/planificar`,
      cuerpo: { fechaPrevista: ctx.valores.opciones.fecha, motivo: ctx.valores.opciones.motivo },
      que: `planificar para el ${ctx.valores.opciones.fecha}`,
    },
  ]);

const descartarOrden = (ctx: Contexto) =>
  escribirTarea(ctx, tareaId(ctx), "descartar", [
    {
      metodo: "POST",
      ruta: `/api/tareas/${tareaId(ctx)}/descartar`,
      cuerpo: { motivo: ctx.valores.opciones.motivo },
      que: "descartar la tarea",
    },
  ]);

function fechaOpcional(ctx: Contexto, nombre: string): string | null | undefined {
  const v = textoOpc(ctx, nombre);
  if (v === undefined) return undefined;
  if (["ninguna", "ninguno", "sin", "borrar", "nada", "null"].includes(v.trim().toLowerCase()))
    return null;
  const f = leerFecha(v);
  if (!f)
    throw new ErrorCli(`--${nombre}: «${v}» no es una fecha.`, 2, [
      "Escríbela como 2027-01-15 o 15/01/2027, o `ninguna` para borrarla.",
    ]);
  return f;
}

function fechasOrden(ctx: Contexto): Promise<Resultado> {
  const prevista = fechaOpcional(ctx, "prevista");
  const realizacion = fechaOpcional(ctx, "realizacion");
  if (prevista === undefined && realizacion === undefined) {
    throw new ErrorCli("Pon al menos --prevista o --realizacion.", 2, [
      `Ejemplo: ${PAR} fechas ${cod(tareaId(ctx))} --prevista 2027-02-01 --motivo "Se retrasa la entrega"`,
    ]);
  }
  const cuerpo: Cuerpo = {
    ...(prevista !== undefined && { fechaPrevista: prevista }),
    ...(realizacion !== undefined && { fechaRealizacion: realizacion }),
    motivo: ctx.valores.opciones.motivo,
  };
  return escribirTarea(ctx, tareaId(ctx), undefined, [
    {
      metodo: "PUT",
      ruta: `/api/tareas/${tareaId(ctx)}/fechas`,
      cuerpo,
      que: "cambiar las fechas",
    },
  ]);
}

function vincularOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const issues = numerosOpc(ctx, "issue");
  const prs = numerosOpc(ctx, "pr");
  if (issues.length + prs.length === 0)
    throw new ErrorCli("Pon --issue <número> o --pr <número>.", 2, [
      `Ejemplo: ${PAR} vincular ${cod(id)} --issue 31`,
      "Si la tarea no tiene issue todavía, la primera issue es la que la pone «En desarrollo».",
    ]);
  const repositorio = textoOpc(ctx, "repositorio");
  const plan: Escritura[] = [
    ...issues.map(
      (n): Escritura => ({
        metodo: "POST",
        ruta: `/api/tareas/${id}/vinculos`,
        cuerpo: { tipo: "issue", numero: n, ...(repositorio && { repositorio }) },
        que: `vincular la issue #${n}`,
      }),
    ),
    ...prs.map(
      (n): Escritura => ({
        metodo: "POST",
        ruta: `/api/tareas/${id}/vinculos`,
        cuerpo: { tipo: "pr", numero: n, ...(repositorio && { repositorio }) },
        que: `vincular la PR #${n}`,
      }),
    ),
  ];
  return escribirTarea(ctx, id, "vincular", plan);
}

async function desvincularOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const issue = ctx.valores.opciones.issue as number | undefined;
  const pr = ctx.valores.opciones.pr as number | undefined;
  if ((issue === undefined) === (pr === undefined))
    throw new ErrorCli("Pon --issue o --pr (una de las dos).", 2, [
      `Ejemplo: ${PAR} desvincular ${cod(id)} --pr 99 --motivo "Era de otra tarea"`,
    ]);
  const tipo = issue !== undefined ? "issue" : "pr";
  const numero = (issue ?? pr) as number;
  const t = await detalle(ctx, id);
  const ronda = t.rondas[t.rondas.length - 1];
  const repositorio = textoOpc(ctx, "repositorio")?.toLowerCase();
  const candidatos =
    (tipo === "issue" ? ronda?.issues : ronda?.prs)?.filter(
      (v) => v.numero === numero && (!repositorio || v.repositorio === repositorio),
    ) ?? [];
  if (candidatos.length === 0)
    throw new ErrorCli(
      `${tipo === "issue" ? "La issue" : "La PR"} #${numero} no está vinculada a la ronda en curso de ${cod(id)}.`,
      1,
      [`Mira lo que tiene: ${PAR} ver ${cod(id)}`],
    );
  if (candidatos.length > 1)
    throw new ErrorCli(`El número ${numero} está en varios repositorios.`, 2, [
      `Elige uno con --repositorio: ${candidatos.map((c) => c.repositorio).join(" o ")}`,
    ]);
  const v = candidatos[0] as (typeof candidatos)[number];
  return escribirTarea(ctx, id, undefined, [
    {
      metodo: "POST",
      ruta: `/api/tareas/${id}/vinculos/${v.id}/quitar`,
      cuerpo: { motivo: ctx.valores.opciones.motivo },
      que: `quitar ${tipo === "issue" ? "la issue" : "la PR"} ${v.repositorio}#${numero}`,
    },
  ]);
}

function moverOrden(ctx: Contexto): Promise<Resultado> {
  const id = tareaId(ctx);
  const a = (ctx.valores.opciones.a as Columna | undefined) ?? "prueba";
  if (a !== "prueba") {
    throw new ErrorCli(
      `El CLI solo pasa tareas a «Para prueba»; no a «${ETIQUETA_COLUMNA[a]}».`,
      2,
      [
        "Aprobar y rechazar lo hacen solo las personas, al enviar la ficha de prueba en la pantalla.",
        "Para empezar una tarea planificada, vincula su primera issue: `desarrollo vincular <tarea> --issue <n>`.",
      ],
    );
  }
  return escribirTarea(ctx, id, "mover", [
    {
      metodo: "POST",
      ruta: `/api/tareas/${id}/mover`,
      cuerpo: { a: "prueba" },
      que: "pasar a «Para prueba»",
    },
  ]);
}

type Nombres = Map<string, { nombre: string; n: number }>;
function contarNombres(m: Nombres, lista: readonly string[]) {
  for (const nombre of lista) {
    const k = nombre.toLocaleLowerCase("es");
    const e = m.get(k) ?? { nombre, n: 0 };
    e.n += 1;
    m.set(k, e);
  }
}

async function personasOrden(ctx: Contexto): Promise<Resultado> {
  const posId = ctx.valores.posicionales.tarea as number | undefined;
  const sol = listaOpc(ctx, "solicitantes");
  const res = listaOpc(ctx, "resolutores");
  if (posId === undefined) {
    if (sol.length + res.length > 0)
      throw new ErrorCli("Para cambiar personas hace falta decir la tarea.", 2, [
        `Ejemplo: ${PAR} personas DES-0004 --resolutores "Persona Prueba02"`,
      ]);
    const tareas = await tareasDe(ctx, { aplicacion: textoOpc(ctx, "aplicacion") });
    const s: Nombres = new Map();
    const r: Nombres = new Map();
    for (const t of tareas) {
      contarNombres(s, t.solicitantes);
      contarNombres(r, t.resolutores);
    }
    const orden = (m: Nombres) =>
      [...m.values()].sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, "es"));
    const linea = (m: Nombres) =>
      m.size === 0 ? ["  (nadie)"] : orden(m).map((e) => `  ${limpiar(e.nombre)}  (${e.n})`);
    return {
      json: { solicitantes: orden(s), resolutores: orden(r) },
      texto: [
        "Nombres ya usados (escríbelos igual para no duplicarlos):",
        "Solicitantes:",
        ...linea(s),
        "Resolutores:",
        ...linea(r),
      ],
      siguiente: [
        `${PAR} listar --solicitante "${orden(s)[0]?.nombre ?? "<nombre>"}"`,
        `${PAR} personas DES-0004 --resolutores "<nombre>"`,
      ],
    };
  }
  if (sol.length + res.length === 0) {
    const t = await detalle(ctx, posId);
    return {
      json: { solicitantes: t.solicitantes, resolutores: t.resolutores },
      texto: [
        `${t.codigo}: pide ${t.solicitantes.map(limpiar).join(", ")} · resuelve ${t.resolutores.length > 0 ? t.resolutores.map(limpiar).join(", ") : "Sin asignar"}`,
      ],
      siguiente: [`${PAR} personas ${t.codigo} --resolutores "<nombre>"`],
    };
  }
  const quitar =
    res.length === 1 &&
    ["ninguno", "ninguna", "nadie", "-"].includes((res[0] as string).toLowerCase());
  const cuerpo: Cuerpo = {
    ...(sol.length > 0 && { solicitantes: sol }),
    ...(res.length > 0 && { resolutores: quitar ? [] : res }),
  };
  return escribirTarea(ctx, posId, undefined, [
    { metodo: "PUT", ruta: `/api/tareas/${posId}/personas`, cuerpo, que: "cambiar las personas" },
  ]);
}

/* ---- informe, panel, exportar ---- */
function consultaInforme(
  ctx: Contexto,
  extra: {
    nombres?: boolean;
    trazabilidad?: boolean;
    desde?: string;
    hasta?: string;
    aplicacion?: string[];
  },
): string {
  const q = new URLSearchParams();
  const desde = extra.desde ?? (ctx.valores.opciones.desde as string | undefined);
  const hasta = extra.hasta ?? (ctx.valores.opciones.hasta as string | undefined);
  const apps = extra.aplicacion ?? listaOpc(ctx, "aplicacion");
  if (desde) q.set("desde", desde);
  if (hasta) q.set("hasta", hasta);
  if (apps.length > 0) q.set("aplicacion", apps.join(","));
  if (extra.nombres) q.set("nombres", "true");
  if (extra.trazabilidad) q.set("trazabilidad", "true");
  const s = q.toString();
  return `/api/informe${s ? `?${s}` : ""}`;
}

async function leerInforme(ctx: Contexto, ruta: string): Promise<Informe> {
  const datos = await api<unknown>(ctx, { metodo: "GET", ruta });
  const version = (datos as { version?: unknown } | null)?.version;
  if (version !== VERSION_INFORME) {
    throw new ErrorCli(
      `El servidor entrega el informe en la versión ${String(version)} y este CLI entiende la ${VERSION_INFORME}.`,
      1,
      ["Actualiza el CLI a la versión que acompaña al servidor."],
    );
  }
  const r = informeSchema.safeParse(datos);
  if (!r.success)
    throw new ErrorCli("El informe del servidor no tiene el formato esperado.", 1, [
      "Actualiza el CLI a la versión que acompaña al servidor.",
    ]);
  return r.data;
}

async function informeOrden(ctx: Contexto): Promise<Resultado> {
  const informe = await leerInforme(
    ctx,
    consultaInforme(ctx, { nombres: ctx.valores.opciones.nombres === true }),
  );
  return {
    json: informe,
    texto: informeMarkdown(informe).split("\n"),
    siguiente: [
      `${PAR} panel --salida reunion.html --titulo "Reunión de seguimiento"`,
      `${PAR} informe --json`,
    ],
  };
}

const configPanelSchema = z.strictObject({
  titulo: z.string().min(1).max(200).optional(),
  desde: z.string().optional(),
  hasta: z.string().optional(),
  aplicacion: z.union([z.string(), z.array(z.string())]).optional(),
  secciones: z.union([z.string(), z.array(z.string())]).optional(),
  trazabilidad: z.boolean().optional(),
  nombres: z.boolean().optional(),
});

function listaDe(v: string | string[] | undefined): string[] {
  return (Array.isArray(v) ? v : (v ?? "").split(",")).map((s) => s.trim()).filter(Boolean);
}

function seccionesDe(texto: string[], nombres: boolean): SeccionPanel[] {
  if (texto.length === 0)
    return [...SECCIONES_POR_DEFECTO, ...(nombres ? (["personas"] as const) : [])];
  const nombresValidos = SECCIONES_PANEL as readonly string[];
  return texto.map((s) => {
    const n = s
      .toLowerCase()
      .replace(/[\s_-]/g, "")
      .replace(/^en?curso$/, "encurso")
      .replace(/^loquefalta$/, "falta")
      .replace(/^evolución$/, "evolucion");
    if (!nombresValidos.includes(n)) {
      const cerca = parecidos(n, nombresValidos)[0];
      throw new ErrorCli(`La sección «${s}» no existe.`, 2, [
        ...(cerca ? [`¿Querías decir «${cerca}»?`] : []),
        `Las secciones son: ${SECCIONES_PANEL.join(", ")}.`,
      ]);
    }
    return n as SeccionPanel;
  });
}

async function panelOrden(ctx: Contexto): Promise<Resultado> {
  const o = ctx.valores.opciones;
  let config: z.infer<typeof configPanelSchema> = {};
  const rutaConfig = textoOpc(ctx, "config");
  if (rutaConfig) {
    let crudo: unknown;
    try {
      crudo = JSON.parse(readFileSync(resolve(rutaConfig), "utf8").replace(/^\uFEFF/, ""));
    } catch {
      throw new ErrorCli(
        `No se puede leer el fichero de configuración «${rutaConfig}» (o no es JSON).`,
        2,
        [
          'Es un JSON como {"titulo":"Seguimiento","aplicacion":["alfa"],"secciones":["resumen","hecho"]}',
        ],
      );
    }
    const r = configPanelSchema.safeParse(crudo);
    if (!r.success) {
      throw new ErrorCli(
        `El fichero de configuración no es válido: ${r.error.issues.map((i) => i.path.join(".") || "(raíz)").join(", ")}.`,
        2,
        ["Campos admitidos: titulo, desde, hasta, aplicacion, secciones, trazabilidad, nombres."],
      );
    }
    config = r.data;
  }
  const fechaDe = (nombre: "desde" | "hasta") => {
    const v = (o[nombre] as string | undefined) ?? config[nombre];
    if (v === undefined) return undefined;
    const f = leerFecha(v);
    if (!f) throw new ErrorCli(`${nombre}: «${v}» no es una fecha.`, 2);
    return f;
  };
  const nombres = o.nombres === true || config.nombres === true;
  const trazabilidad = o.trazabilidad === true || config.trazabilidad === true;
  const apps =
    listaOpc(ctx, "aplicacion").length > 0
      ? listaOpc(ctx, "aplicacion")
      : listaDe(config.aplicacion);
  const secciones = seccionesDe(
    o.secciones !== undefined ? listaDe(o.secciones as string) : listaDe(config.secciones),
    nombres,
  );
  const titulo = limpiar(
    (o.titulo as string | undefined) ?? config.titulo ?? "Panel de desarrollo",
  );
  const salida = o.salida as string;
  const informe = await leerInforme(
    ctx,
    consultaInforme(ctx, {
      nombres,
      trazabilidad,
      desde: fechaDe("desde"),
      hasta: fechaDe("hasta"),
      aplicacion: apps,
    }),
  );
  const html = generarPanel(informe, { titulo, secciones, variablesCss: ctx.entorno.variablesCss });
  const destino = resolve(salida);
  try {
    mkdirSync(dirname(destino), { recursive: false });
  } catch {
    /* la carpeta ya existe, que es lo normal */
  }
  try {
    writeFileSync(destino, html, "utf8");
  } catch {
    throw new ErrorCli(`No se puede escribir «${salida}».`, 1, [
      "Comprueba que la carpeta existe y que el fichero no está abierto en otro programa.",
    ]);
  }
  return {
    json: {
      salida: destino,
      bytes: Buffer.byteLength(html),
      generadoEn: informe.generadoEn,
      secciones,
    },
    texto: [
      `Panel escrito en ${salida} (${Math.ceil(Buffer.byteLength(html) / 1024)} KB, datos de ${informe.generadoEn.slice(0, 16).replace("T", " ")} UTC).`,
      `Secciones: ${secciones.join(", ")}.`,
      "Se abre con doble clic en el navegador, sin conexión.",
    ],
    avisos: [`AVISO: ${AVISO_DATOS_INTERNOS}`],
    siguiente: [
      `Abre ${salida} en el navegador (Edge o Chrome): doble clic sobre el fichero.`,
      `${PAR} panel --salida otro.html --secciones resumen,retrasadas   (otro panel, con otras secciones)`,
    ],
  };
}

async function exportarOrden(ctx: Contexto): Promise<Resultado> {
  const apps = listaOpc(ctx, "aplicacion");
  const [yo, informe, resumenes] = await Promise.all([
    api<YoMaquina>(ctx, { metodo: "GET", ruta: "/api/yo-maquina" }),
    leerInforme(ctx, consultaInforme(ctx, { nombres: true, trazabilidad: true })),
    tareasDe(ctx, { aplicacion: apps.length === 1 ? apps[0] : undefined }),
  ]);
  const elegidas = resumenes.filter((t) => apps.length === 0 || apps.includes(t.aplicacion));
  const tareas: DetalleTarea[] = [];
  for (let i = 0; i < elegidas.length; i += 5) {
    tareas.push(...(await Promise.all(elegidas.slice(i, i + 5).map((t) => detalle(ctx, t.id)))));
  }
  const datos = {
    version: VERSION_INFORME,
    generadoEn: ctx.entorno.ahora().toISOString(),
    aplicaciones: yo.aplicaciones,
    informe,
    tareas,
  };
  const salida = textoOpc(ctx, "salida");
  if (!salida) return { json: datos, texto: [jsonImprimible(datos)], siguiente: [] };
  const destino = resolve(salida);
  try {
    writeFileSync(destino, JSON.stringify(datos, null, 2), "utf8");
  } catch {
    throw new ErrorCli(`No se puede escribir «${salida}».`, 1, [
      "Comprueba que la carpeta existe y que el fichero no está abierto en otro programa.",
    ]);
  }
  return {
    json: { salida: destino, tareas: tareas.length },
    texto: [`Datos escritos en ${salida}: ${tareas.length} tareas con detalle y el informe.`],
    avisos: [`AVISO: ${AVISO_DATOS_INTERNOS}`],
    siguiente: [`${PAR} guia exportar   (qué lleva cada campo)`],
  };
}

export const ACCIONES: Record<string, (ctx: Contexto) => Promise<Resultado>> = {
  aplicaciones: aplicacionesOrden,
  resumen: resumenOrden,
  listar: listarOrden,
  ver: verOrden,
  traza: trazaOrden,
  buscar: buscarOrden,
  crear: crearOrden,
  comentar: comentarOrden,
  adjuntar: adjuntarOrden,
  planificar: planificarOrden,
  fechas: async (ctx) => fechasOrden(ctx),
  descartar: descartarOrden,
  vincular: async (ctx) => vincularOrden(ctx),
  desvincular: desvincularOrden,
  mover: async (ctx) => moverOrden(ctx),
  personas: personasOrden,
  informe: informeOrden,
  panel: panelOrden,
  exportar: exportarOrden,
};
