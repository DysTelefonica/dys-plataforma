import { type ExecException, execFile } from "node:child_process";
import { z } from "zod";
import {
  COMMIT_SHA,
  fechaUnionSchema,
  REPOSITORIO,
  versionAplicacionSchema,
} from "../../shared/tablero.js";
import { parecidos } from "../texto.js";
import type { ValorOpcion } from "./argumentos.js";
import { unir, type Valor, valor } from "./comando.js";
import { construirUrl } from "./consulta.js";
import { ErrorDys } from "./errores.js";
import { type Conexion, redactar } from "./red.js";
import { externo, linea } from "./salida.js";
import type { Aplicacion } from "./servidor.js";
import type { PrGitHub, Resultado, SincronizadorGit } from "./tipos.js";

/*
 * `dys sincronizar`: registra una PR (con su commit de unión y su fecha si constan) en una tarea del tablero de forma
 * idempotente y solo pasa la tarea a «Para prueba» cuando verifica que el commit de la PR ya está contenido en la
 * versión desplegada de la aplicación. Todo texto externo (como el título de la PR) se trata estrictamente como dato.
 */

const ESPERA_GIT_MS = 15_000;
const MAX_BUFFER_GIT = 1024 * 1024;
const ENTERO_POSITIVO = /^[1-9]\d{0,8}$/;
const REPO_GH = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const OPCIONES_PERMITIDAS = ["tarea", "pr", "repositorio", "commit", "fecha"] as const;

export const USO_SINCRONIZAR = "dys sincronizar --tarea <id> --pr <numero>";

const ghPrSchema = z.object({
  number: z.number().int().positive(),
  state: z.string(),
  mergedAt: z.string().nullable().optional(),
  mergeCommit: z.object({ oid: z.string().optional() }).nullable().optional(),
  title: z.string().optional(),
});

const tareaSincronizarSchema = z.object({
  id: z.number().int().positive(),
  codigo: z.string().optional(),
  aplicacion: z.string().min(1),
  columna: z.string(),
  rondas: z.array(
    z.object({
      numero: z.number().int().positive(),
      ficha: z.unknown().nullable().optional(),
      cerrada: z.unknown().nullable().optional(),
      prs: z.array(
        z.object({
          id: z.number().int().positive(),
          repositorio: z.string(),
          numero: z.number().int().positive(),
          commit: z.string().nullable().optional(),
          fechaUnion: z.string().nullable().optional(),
        }),
      ),
    }),
  ),
});

const meSincronizarSchema = z.object({
  aplicaciones: z.array(
    z.object({
      clave: z.string(),
      repositorio: z.string(),
    }),
  ),
});

const RUTA_TAREA = {
  ruta: "/api/tareas/:id",
  datos: [
    {
      nombre: "id",
      tipo: "entero" as const,
      requerido: true,
      donde: "ruta" as const,
      ayuda: "Número de la tarea.",
      limites: { minimo: 1 },
    },
  ],
};

const RUTA_ME = { ruta: "/api/me", datos: [] };

const RUTA_VINCULOS = {
  ruta: "/api/tareas/:id/vinculos",
  datos: RUTA_TAREA.datos,
};

const RUTA_COMPLETAR_VINCULO = {
  ruta: "/api/tareas/:id/vinculos/:vid",
  datos: [
    ...RUTA_TAREA.datos,
    {
      nombre: "vid",
      tipo: "entero" as const,
      requerido: true,
      donde: "ruta" as const,
      ayuda: "Número del vínculo.",
      limites: { minimo: 1 },
    },
  ],
};

const RUTA_VERSION = {
  ruta: "/api/aplicaciones/:clave/version",
  datos: [
    {
      nombre: "clave",
      tipo: "texto" as const,
      requerido: true,
      donde: "ruta" as const,
      ayuda: "Clave de la aplicación.",
      limites: {},
    },
  ],
};

const RUTA_MOVER = {
  ruta: "/api/tareas/:id/mover",
  datos: RUTA_TAREA.datos,
};

function ejecutarFichero(
  comando: string,
  args: readonly string[],
): Promise<{ stdout: string; error: ExecException | null }> {
  return new Promise((resolve) => {
    execFile(
      comando,
      [...args],
      { timeout: ESPERA_GIT_MS, maxBuffer: MAX_BUFFER_GIT, windowsHide: true },
      (error, stdout) => {
        resolve({ stdout: typeof stdout === "string" ? stdout : "", error });
      },
    );
  });
}

/** Implementación real con `gh` y `git` mediante `execFile` con argumentos fijos, sin intérprete de órdenes. */
export function crearSincronizadorGit(): SincronizadorGit {
  return {
    async leerPr(repositorio: string, numero: number): Promise<PrGitHub | null> {
      if (!REPO_GH.test(repositorio) || !Number.isInteger(numero) || numero < 1) return null;
      const { stdout, error } = await ejecutarFichero("gh", [
        "pr",
        "view",
        String(numero),
        "--repo",
        repositorio,
        "--json",
        "number,state,mergedAt,mergeCommit,title",
      ]);
      if (error) return null;
      let json: unknown;
      try {
        json = JSON.parse(stdout);
      } catch {
        return null;
      }
      const parsed = ghPrSchema.safeParse(json);
      if (!parsed.success) return null;
      const oid = parsed.data.mergeCommit?.oid?.trim() ?? null;
      const commit = oid !== null && COMMIT_SHA.test(oid) ? oid.toLowerCase() : null;
      const mergedAt = parsed.data.mergedAt?.trim() ?? null;
      const fechaUnion =
        mergedAt !== null && fechaUnionSchema.safeParse(mergedAt).success ? mergedAt : null;
      return {
        numero: parsed.data.number,
        estado: parsed.data.state,
        commit,
        fechaUnion,
        titulo: parsed.data.title ?? "",
      };
    },

    async contieneCommit(commitPr: string, commitDesplegado: string): Promise<boolean | null> {
      if (!COMMIT_SHA.test(commitPr) || !COMMIT_SHA.test(commitDesplegado)) return null;
      const { error } = await ejecutarFichero("git", [
        "merge-base",
        "--is-ancestor",
        "--",
        commitPr.toLowerCase(),
        commitDesplegado.toLowerCase(),
      ]);
      if (!error) return true;
      const codigo = (error as { code?: unknown }).code;
      if (codigo === 1) return false;
      return null;
    },
  };
}

export type ParametrosSincronizar = {
  tarea: number;
  pr: number;
  repositorio?: string;
  commit?: string;
  fechaUnion?: string;
};

function comandoSugerido(datos: {
  tarea?: string;
  pr?: string;
  repositorio?: string;
  commit?: string;
  fecha?: string;
}): string {
  const partes: (string | Valor)[] = [
    "sincronizar",
    "--tarea",
    valor(datos.tarea ?? "12"),
    "--pr",
    valor(datos.pr ?? "45"),
  ];
  if (datos.repositorio) partes.push("--repositorio", valor(datos.repositorio));
  if (datos.commit) partes.push("--commit", valor(datos.commit));
  if (datos.fecha) partes.push("--fecha", valor(datos.fecha));
  return unir(partes) ?? USO_SINCRONIZAR;
}

/** Valida las opciones de `dys sincronizar` antes de hacer ninguna petición. */
export function validarOpcionesSincronizar(
  opciones: ReadonlyMap<string, ValorOpcion[]>,
): ParametrosSincronizar {
  const fallos: string[] = [];
  for (const k of opciones.keys()) {
    if ((OPCIONES_PERMITIDAS as readonly string[]).includes(k)) continue;
    const parecido = parecidos(k, OPCIONES_PERMITIDAS)[0];
    fallos.push(
      `La opción --${linea(k, 40)} no existe en sincronizar.${parecido ? ` ¿Quería decir --${parecido}?` : ""}`,
    );
  }

  const leerTexto = (nombre: string): string | undefined => {
    const crudos = opciones.get(nombre);
    if (!crudos || crudos.length === 0) return undefined;
    if (crudos.length > 1) {
      fallos.push(`--${nombre} solo se puede indicar una vez.`);
      return undefined;
    }
    const primero = crudos[0];
    if (primero === undefined || primero === true) {
      fallos.push(`--${nombre} necesita un valor.`);
      return undefined;
    }
    const v = primero.trim();
    if (v === "") {
      fallos.push(`--${nombre} necesita un valor.`);
      return undefined;
    }
    return v;
  };

  const tareaCruda = leerTexto("tarea");
  const prCruda = leerTexto("pr");
  const repoCrudo = leerTexto("repositorio");
  const commitCrudo = leerTexto("commit");
  const fechaCruda = leerTexto("fecha");

  let tarea: number | undefined;
  let tareaSugerida: string | undefined;
  if (tareaCruda === undefined) {
    if (!opciones.has("tarea")) fallos.push("Falta --tarea (número entero positivo de la tarea).");
  } else if (!ENTERO_POSITIVO.test(tareaCruda)) {
    fallos.push(`${externo(tareaCruda, 40)} no es un número de tarea válido.`);
  } else {
    tarea = Number(tareaCruda);
    tareaSugerida = tareaCruda;
  }

  let pr: number | undefined;
  let prSugerida: string | undefined;
  if (prCruda === undefined) {
    if (!opciones.has("pr")) fallos.push("Falta --pr (número entero positivo de la PR).");
  } else if (!ENTERO_POSITIVO.test(prCruda)) {
    fallos.push(`${externo(prCruda, 40)} no es un número de PR válido.`);
  } else {
    pr = Number(prCruda);
    prSugerida = prCruda;
  }

  let repositorio: string | undefined;
  if (repoCrudo !== undefined) {
    if (!REPOSITORIO.test(repoCrudo)) {
      fallos.push(`${externo(repoCrudo, 60)} no tiene la forma propietario/repo en --repositorio.`);
    } else {
      repositorio = repoCrudo.toLowerCase();
    }
  }

  let commit: string | undefined;
  if (commitCrudo !== undefined) {
    if (!COMMIT_SHA.test(commitCrudo)) {
      fallos.push(
        `${externo(commitCrudo, 50)} no es un commit válido: debe tener de 7 a 40 caracteres hexadecimales.`,
      );
    } else {
      commit = commitCrudo.toLowerCase();
    }
  }

  let fechaUnion: string | undefined;
  if (fechaCruda !== undefined) {
    if (!fechaUnionSchema.safeParse(fechaCruda).success) {
      fallos.push(
        `${externo(fechaCruda, 50)} no es una fecha ISO 8601 válida con zona horaria (por ejemplo, 2026-12-28T10:00:00Z).`,
      );
    } else {
      fechaUnion = fechaCruda;
    }
  }

  if (fallos.length > 0 || tarea === undefined || pr === undefined) {
    throw new ErrorDys(
      "uso",
      "La orden sincronizar no está bien escrita. No se ha ejecutado nada.",
      2,
      fallos,
      [
        comandoSugerido({
          tarea: tareaSugerida,
          pr: prSugerida,
          repositorio,
          commit,
          fecha: fechaUnion,
        }),
      ],
    );
  }

  return {
    tarea,
    pr,
    ...(repositorio !== undefined && { repositorio }),
    ...(commit !== undefined && { commit }),
    ...(fechaUnion !== undefined && { fechaUnion }),
  };
}

function leerJsonValidado<T>(
  c: Conexion,
  r: Awaited<ReturnType<Conexion["pedir"]>>,
  esquema: z.ZodType<T>,
  sujeto: string,
  siguiente: string[],
): T {
  let json: unknown;
  try {
    json = c.json(r);
  } catch {
    throw new ErrorDys(
      "respuesta_no_valida",
      `El tablero ha respondido algo que dys no entiende al leer ${sujeto}.`,
      1,
      [],
      siguiente,
    );
  }
  const parsed = esquema.safeParse(json);
  if (!parsed.success) {
    throw new ErrorDys(
      "respuesta_no_valida",
      `El tablero ha respondido datos incompletos al leer ${sujeto}.`,
      1,
      [],
      siguiente,
    );
  }
  return parsed.data;
}

const mismaFecha = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) ? ta === tb : a === b;
};

/** Ejecuta `dys sincronizar` contra el tablero y el sincronizador de git/GitHub. */
export async function ejecutarSincronizar(
  c: Conexion,
  app: Aplicacion,
  params: ParametrosSincronizar,
  sincronizador: SincronizadorGit,
  avisos: string[],
): Promise<Resultado> {
  const idStr = String(params.tarea);
  const verTarea = `dys ${app.clave} ver-tarea --id ${params.tarea}`;

  const rTarea = await c.pedir(construirUrl(c.direccion, app.base, RUTA_TAREA, { id: idStr }), {
    sujeto: "la tarea",
    siguiente: [`dys ${app.clave}`],
  });
  const tarea = leerJsonValidado(c, rTarea, tareaSincronizarSchema, "la tarea", [verTarea]);

  let repositorio = params.repositorio;
  if (repositorio === undefined) {
    const rMe = await c.pedir(construirUrl(c.direccion, app.base, RUTA_ME, {}), {
      sujeto: "las aplicaciones del tablero",
      siguiente: [verTarea],
    });
    const me = leerJsonValidado(c, rMe, meSincronizarSchema, "las aplicaciones del tablero", [
      verTarea,
    ]);
    const encontrada = me.aplicaciones.find((a) => a.clave === tarea.aplicacion);
    if (!encontrada || !REPOSITORIO.test(encontrada.repositorio)) {
      throw new ErrorDys(
        "sin_repositorio",
        `No se ha podido resolver el repositorio por defecto de la aplicación ${externo(tarea.aplicacion, 40)}.`,
        1,
        ["Indique el repositorio con --repositorio propietario/repo."],
        [
          comandoSugerido({
            tarea: idStr,
            pr: String(params.pr),
            repositorio: "org-ejemplo/repo",
            commit: params.commit,
            fecha: params.fechaUnion,
          }),
        ],
      );
    }
    repositorio = encontrada.repositorio.toLowerCase();
  }

  let commit: string | null = params.commit ?? null;
  let fechaUnion: string | null = params.fechaUnion ?? null;
  let tituloPr: string | null = null;

  if (commit === null || fechaUnion === null) {
    const infoPr = await sincronizador.leerPr(repositorio, params.pr);
    if (infoPr !== null) {
      if (infoPr.titulo.trim() !== "") tituloPr = infoPr.titulo;
      if (infoPr.estado.toUpperCase() === "MERGED") {
        if (commit === null && infoPr.commit !== null && COMMIT_SHA.test(infoPr.commit)) {
          commit = infoPr.commit.toLowerCase();
        }
        if (
          fechaUnion === null &&
          infoPr.fechaUnion !== null &&
          fechaUnionSchema.safeParse(infoPr.fechaUnion).success
        ) {
          fechaUnion = infoPr.fechaUnion;
        }
      }
    }
  }

  // Vinculación idempotente en la ronda abierta (o la última si no hay abierta).
  const ronda =
    tarea.rondas.find((r) => r.ficha === null && r.cerrada === null) ?? tarea.rondas.at(-1);
  const existente = ronda?.prs.find(
    (p) => p.repositorio.toLowerCase() === repositorio && p.numero === params.pr,
  );

  let vinculo: "creado" | "actualizado" | "sin_cambios";
  if (!existente) {
    await c.pedir(construirUrl(c.direccion, app.base, RUTA_VINCULOS, { id: idStr }), {
      metodo: "POST",
      cuerpo: {
        tipo: "pr",
        numero: params.pr,
        repositorio,
        ...(commit !== null && { commit }),
        ...(fechaUnion !== null && { fechaUnion }),
      },
      sujeto: "la vinculación de la PR",
      siguiente: [verTarea],
    });
    vinculo = "creado";
  } else {
    const actualCommit = existente.commit?.toLowerCase() ?? null;
    const faltaCommit = commit !== null && commit !== actualCommit;
    const faltaFecha = fechaUnion !== null && !mismaFecha(fechaUnion, existente.fechaUnion);
    if (faltaCommit || faltaFecha) {
      await c.pedir(
        construirUrl(c.direccion, app.base, RUTA_COMPLETAR_VINCULO, {
          id: idStr,
          vid: String(existente.id),
        }),
        {
          metodo: "PATCH",
          cuerpo: {
            ...(faltaCommit && { commit }),
            ...(faltaFecha && { fechaUnion }),
          },
          sujeto: "la actualización del vínculo",
          siguiente: [verTarea],
        },
      );
      vinculo = "actualizado";
    } else {
      vinculo = "sin_cambios";
    }
  }

  // Paso seguro a «Para prueba»: solo si está en desarrollo, la PR tiene commit y está desplegado.
  let movidaAPrueba = false;
  let versionDesplegada: string | null = null;
  let motivoSinMover:
    | "pendiente_despliegue"
    | "version_no_verificable"
    | "pr_sin_unir"
    | "ya_en_prueba"
    | "columna_distinta"
    | undefined;

  if (tarea.columna === "prueba") {
    motivoSinMover = "ya_en_prueba";
  } else if (tarea.columna !== "desarrollo") {
    motivoSinMover = "columna_distinta";
  } else if (commit === null) {
    motivoSinMover = "pr_sin_unir";
  } else {
    const rVersion = await c.pedir(
      construirUrl(c.direccion, app.base, RUTA_VERSION, { clave: tarea.aplicacion }),
      {
        sujeto: "la versión desplegada",
        siguiente: [verTarea],
      },
    );
    const version = leerJsonValidado(
      c,
      rVersion,
      versionAplicacionSchema,
      "la versión desplegada",
      [verTarea],
    );
    versionDesplegada = version.commit;
    if (versionDesplegada !== null && COMMIT_SHA.test(versionDesplegada)) {
      const desplegado = await sincronizador.contieneCommit(commit, versionDesplegada);
      if (desplegado === true) {
        await c.pedir(construirUrl(c.direccion, app.base, RUTA_MOVER, { id: idStr }), {
          metodo: "POST",
          cuerpo: { a: "prueba" },
          sujeto: "el paso a «Para prueba»",
          siguiente: [verTarea],
        });
        movidaAPrueba = true;
      } else if (desplegado === false) {
        motivoSinMover = "pendiente_despliegue";
      } else {
        motivoSinMover = "version_no_verificable";
      }
    } else {
      motivoSinMover = "version_no_verificable";
    }
  }

  const etiquetaVinculo =
    vinculo === "creado"
      ? "PR vinculada en la ronda abierta."
      : vinculo === "actualizado"
        ? "Vínculo de la PR actualizado con commit/fecha de unión."
        : "La PR ya constaba con los mismos datos (sin cambios).";

  const lineas: string[] = [
    `Tarea ${tarea.codigo ? linea(tarea.codigo, 20) : `#${tarea.id}`} (${linea(tarea.aplicacion, 40)}): PR ${linea(repositorio, 120)}#${params.pr}.`,
    ...(tituloPr !== null ? [`PR: ${externo(redactar(tituloPr, []), 160)}`] : []),
    etiquetaVinculo,
    ...(commit !== null
      ? [`Commit: ${commit}`]
      : ["Commit: no disponible (PR pendiente de unión)."]),
    ...(fechaUnion !== null ? [`Fecha de unión: ${linea(fechaUnion, 40)}`] : []),
  ];

  if (movidaAPrueba) {
    lineas.push(
      `Despliegue verificado (${linea(versionDesplegada ?? "", 40)}): la tarea pasa a «Para prueba».`,
    );
  } else if (motivoSinMover === "pendiente_despliegue") {
    lineas.push(
      `No se ha movido a «Para prueba»: el commit aún no está en la versión desplegada (${linea(versionDesplegada ?? "", 40)}).`,
    );
  } else if (motivoSinMover === "version_no_verificable") {
    lineas.push(
      `No se ha movido a «Para prueba»: no se ha podido verificar la versión desplegada (${versionDesplegada ? externo(versionDesplegada, 40) : "sin commit"}).`,
    );
  } else if (motivoSinMover === "pr_sin_unir") {
    lineas.push("No se ha movido a «Para prueba»: la PR todavía no tiene commit de unión.");
  } else if (motivoSinMover === "ya_en_prueba") {
    lineas.push("La tarea ya estaba en «Para prueba» (sin movimiento adicional).");
  } else if (motivoSinMover === "columna_distinta") {
    lineas.push(`No se ha movido a «Para prueba»: la tarea está en ${externo(tarea.columna, 30)}.`);
  }

  return {
    datos: {
      tarea: tarea.id,
      pr: params.pr,
      repositorio,
      commit,
      fechaUnion,
      vinculo,
      movidaAPrueba,
      versionDesplegada,
      ...(motivoSinMover !== undefined && { motivoSinMover }),
    },
    texto: lineas,
    siguiente: [verTarea],
    avisos,
  };
}
