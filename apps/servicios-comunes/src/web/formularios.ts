import {
  MOTIVO_MAX,
  PANTALLA_MAX,
  REPOSITORIO,
  type ResultadoFicha,
  sinInvisibles,
  TEXTO_MAX,
  TITULO_MAX,
} from "../shared/tablero";

/** El resultado de validar un formulario: o el valor limpio, o un mensaje por campo (en orden de aparición). */
export type Validacion<V, K extends string> =
  | { ok: true; valor: V }
  | { ok: false; errores: Partial<Record<K, string>>; primero: K };

function resultado<V, K extends string>(
  valor: V,
  errores: Partial<Record<K, string>>,
  orden: readonly K[],
): Validacion<V, K> {
  const primero = orden.find((k) => errores[k]);
  return primero ? { ok: false, errores, primero } : { ok: true, valor };
}

const largo = (texto: string, max: number, nombre: string) =>
  texto.length > max ? `${nombre} admite como máximo ${max} caracteres.` : undefined;
// Mismo criterio que el servidor: ni NUL ni otros caracteres de control, salvo tabulador y saltos de línea, ni
// caracteres invisibles que cambian lo que se lee (control de dirección, ancho cero).
const conControl = (texto: string) => /[^\P{Cc}\t\n\r]/u.test(texto) || !sinInvisibles(texto);
const SIN_CONTROL = "Hay un carácter que no se puede guardar. Quítelo e inténtelo de nuevo.";

function textoObligatorio(
  texto: string,
  max: number,
  vacio: string,
  nombre: string,
): string | undefined {
  if (!texto) return vacio;
  if (conControl(texto)) return SIN_CONTROL;
  return largo(texto, max, nombre);
}

export const ERROR_SIN_SOLICITANTE = "Indique al menos una persona que lo solicita.";

export type NuevaTareaEntrada = {
  aplicacion: string;
  titulo: string;
  descripcion: string;
  solicitantes: readonly string[];
};
export function validarNuevaTarea(e: NuevaTareaEntrada) {
  const v = {
    aplicacion: e.aplicacion,
    titulo: e.titulo.trim(),
    descripcion: e.descripcion.trim(),
    solicitantes: [...e.solicitantes],
  };
  const errores: Partial<Record<"aplicacion" | "solicitantes" | "titulo" | "descripcion", string>> =
    {};
  if (!v.aplicacion) errores.aplicacion = "Elija la aplicación a la que pertenece la tarea.";
  errores.titulo = textoObligatorio(v.titulo, TITULO_MAX, "Escriba un título.", "El título");
  errores.descripcion = textoObligatorio(
    v.descripcion,
    TEXTO_MAX,
    "Escriba la descripción.",
    "La descripción",
  );
  if (v.solicitantes.length === 0) errores.solicitantes = ERROR_SIN_SOLICITANTE;
  return resultado(v, errores, ["aplicacion", "solicitantes", "titulo", "descripcion"] as const);
}

export type EdicionEntrada = { titulo: string; descripcion: string; pantalla: string };
/** Los mismos límites que al crear la tarea; la pantalla puede quedar vacía. */
export function validarEdicion(e: EdicionEntrada) {
  const v = {
    titulo: e.titulo.trim(),
    descripcion: e.descripcion.trim(),
    pantalla: e.pantalla.trim(),
  };
  const errores: Partial<Record<"titulo" | "descripcion" | "pantalla", string>> = {};
  errores.titulo = textoObligatorio(v.titulo, TITULO_MAX, "Escriba un título.", "El título");
  errores.descripcion = textoObligatorio(
    v.descripcion,
    TEXTO_MAX,
    "Escriba la descripción.",
    "La descripción",
  );
  errores.pantalla = conControl(v.pantalla)
    ? SIN_CONTROL
    : largo(v.pantalla, PANTALLA_MAX, "La pantalla");
  return resultado(v, errores, ["titulo", "descripcion", "pantalla"] as const);
}

export type FichaEntrada = { resultado: ResultadoFicha | ""; probado: string; mal: string };
export function validarFicha(e: FichaEntrada) {
  const v = { resultado: e.resultado, probado: e.probado.trim(), mal: e.mal.trim() };
  const errores: Partial<Record<"resultado" | "probado" | "mal", string>> = {};
  if (!v.resultado) errores.resultado = "Elija si aprueba o rechaza la tarea.";
  errores.probado = textoObligatorio(v.probado, TEXTO_MAX, "Cuente qué ha probado.", "Lo probado");
  if (v.resultado === "rechazada") {
    errores.mal = textoObligatorio(
      v.mal,
      TEXTO_MAX,
      "Al rechazar hay que explicar qué está mal.",
      "Lo que está mal",
    );
  } else if (v.mal) {
    errores.mal = conControl(v.mal) ? SIN_CONTROL : largo(v.mal, TEXTO_MAX, "Lo que está mal");
  }
  return resultado(
    { resultado: v.resultado as ResultadoFicha, probado: v.probado, mal: v.mal },
    errores,
    ["resultado", "probado", "mal"] as const,
  );
}

export const validarComentario = (texto: string) => {
  const v = texto.trim();
  const errores: Partial<Record<"texto", string>> = {
    texto: textoObligatorio(
      v,
      TEXTO_MAX,
      "Escriba el comentario antes de publicarlo.",
      "El comentario",
    ),
  };
  return resultado(v, errores, ["texto"] as const);
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fechaReal = (f: string) => {
  const d = new Date(`${f}T00:00:00Z`);
  return FECHA.test(f) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
};
const motivoDe = (texto: string, vacio: string) =>
  textoObligatorio(texto, MOTIVO_MAX, vacio, "El motivo");

export function validarPlanificar(e: { fecha: string; motivo: string }) {
  const v = { fecha: e.fecha.trim(), motivo: e.motivo.trim() };
  const errores: Partial<Record<"fecha" | "motivo", string>> = {};
  if (!v.fecha) errores.fecha = "Indique la fecha prevista.";
  else if (!fechaReal(v.fecha)) errores.fecha = "La fecha no es válida.";
  errores.motivo = motivoDe(v.motivo, "Indique el motivo.");
  return resultado(v, errores, ["fecha", "motivo"] as const);
}

export function validarCambioFecha(e: { fecha: string; motivo: string }) {
  const v = { fecha: e.fecha.trim(), motivo: e.motivo.trim() };
  const errores: Partial<Record<"fecha" | "motivo", string>> = {};
  if (!v.fecha) errores.fecha = "Indique la nueva fecha.";
  else if (!fechaReal(v.fecha)) errores.fecha = "La fecha no es válida.";
  errores.motivo = motivoDe(v.motivo, "Todo cambio de fecha necesita un motivo.");
  return resultado(v, errores, ["fecha", "motivo"] as const);
}

export const validarMotivo = (texto: string, vacio: string) => {
  const v = texto.trim();
  return resultado(v, { motivo: motivoDe(v, vacio) }, ["motivo"] as const);
};

/** Un motivo que se puede dejar vacío (el movimiento libre); si se escribe, con los mismos límites. */
export const validarMotivoOpcional = (texto: string) => {
  const v = texto.trim();
  return resultado(v, { motivo: v ? motivoDe(v, "") : undefined }, ["motivo"] as const);
};

const NUMERO_GITHUB_MAX = 2_147_483_647;
function numeroGitHub(texto: string, tipo: "issue" | "pr"): string | undefined {
  const nombre = tipo === "pr" ? "la PR" : "la issue";
  if (!texto) return `Escriba el número de ${nombre}.`;
  if (!/^\d{1,10}$/.test(texto) || Number(texto) < 1 || Number(texto) > NUMERO_GITHUB_MAX) {
    return `El número de ${nombre} debe ser un entero positivo.`;
  }
  return undefined;
}

/** Una issue o PR olvidada en una ronda ya cerrada: lo mismo, más la ronda y un motivo obligatorio. */
export function validarEnlaceOlvidado(
  e: { tipo: "issue" | "pr"; repositorio: string; numero: string; motivo: string },
  ronda: number,
) {
  const base = validarEnlace(e);
  const motivo = e.motivo.trim();
  const errores = {
    ...(base.ok ? {} : base.errores),
    motivo: motivoDe(motivo, "Explique por qué faltaba este enlace."),
  };
  return resultado(
    { ...(base.ok ? base.valor : { tipo: e.tipo, numero: 0 }), ronda, motivo },
    errores,
    ["repositorio", "numero", "motivo"] as const,
  );
}

/** Issue o PR: el repositorio es opcional (si falta, el de la aplicación) y se guarda en minúsculas. */
export function validarEnlace(e: { tipo: "issue" | "pr"; repositorio: string; numero: string }) {
  const v = { tipo: e.tipo, repositorio: e.repositorio.trim(), numero: e.numero.trim() };
  const errores: Partial<Record<"repositorio" | "numero", string>> = {};
  if (v.repositorio && !REPOSITORIO.test(v.repositorio)) {
    errores.repositorio = "Escriba el repositorio con el formato propietario/repositorio.";
  }
  errores.numero = numeroGitHub(v.numero, v.tipo);
  return resultado(
    {
      tipo: v.tipo,
      numero: Number(v.numero),
      ...(v.repositorio && { repositorio: v.repositorio.toLowerCase() }),
    },
    errores,
    ["repositorio", "numero"] as const,
  );
}
