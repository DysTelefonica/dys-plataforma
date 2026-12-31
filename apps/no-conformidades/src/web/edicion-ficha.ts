import type { EdicionAccion } from "../shared/acciones-proyecto";
import type { PersonaElegible } from "../shared/alta-proyecto";
import type { ValoresControl } from "../shared/control-eficacia";
import {
  EXTENSIONES_DOCUMENTO,
  MAX_BYTES_DOCUMENTO,
  MENSAJES_DOCUMENTO,
  type RechazoDocumento,
} from "../shared/documentos-proyecto";
import type { NcGuardada } from "../shared/edicion-proyecto";
import { type EstadoNc, TITULOS_ESTADO } from "../shared/estado";
import type { FichaNcAuditoria } from "../shared/ficha-auditoria";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import type { ValoresTarea } from "../shared/tareas-proyecto";
import { ErrorApi } from "./api";
import type { Base } from "./Detalle";
import { fecha } from "./definir-busqueda";

/* Las reglas de lo que se cambia en la ficha de una no conformidad, sin nada de React. */

/** Una no conformidad como la necesitan las pestañas que se cambian, sea de proyecto o de auditoría. */
export type NcAbierta = Pick<
  FichaNc,
  "id" | "codigo" | "estado" | "original" | "porCompletar" | "acciones" | "notas" | "documentos"
> & {
  base: Base;
  general: { requiereControl: string };
  /** Dice que no requiere acciones correctivas; una de proyecto siempre las requiere. */
  sinAccion: boolean;
  /** El nombre del que se propone en una acción nueva. */
  responsable: string;
};

export const abrirNc = (nc: FichaNc | FichaNcAuditoria): NcAbierta =>
  "codigo" in nc
    ? { ...nc, base: "nc-proyecto", sinAccion: false, responsable: nc.general.jefeProyecto }
    : {
        ...nc,
        base: "nc-auditoria",
        codigo: `${nc.auditoria} · ${nc.numero}`,
        original: null,
        sinAccion: nc.general.requiereAccion.toLowerCase() === "no",
        responsable: nc.general.responsable,
      };

type Parte = "acciones" | "eficacia" | "notas" | "documentos";

/** Por qué esa pestaña es solo para leer; `undefined` si se puede cambiar. */
export function impedimento(
  nc: Pick<NcAbierta, "original" | "estado" | "general"> & Partial<NcAbierta>,
  rol: Me["rol"],
  parte: Parte,
): string | undefined {
  const { original, estado, general, base, sinAccion } = nc;
  if (rol === "tecnico") {
    if (parte === "acciones") {
      return "Solo Calidad y los administradores cambian las acciones y las tareas.";
    }
    if (parte === "eficacia") {
      return "Solo Calidad y los administradores cambian el control de eficacia.";
    }
    return "Solo Calidad y los administradores pueden cambiarlo.";
  }
  if (sinAccion && parte === "acciones") {
    return "En «General» dice que no requiere acciones correctivas: no se pueden añadir ni cambiar.";
  }
  // Una de auditoría se puede cambiar, menos lo que dice cada pestaña: el servidor pide que se confirme.
  if (estado === "BORRADA" && base !== "nc-auditoria") {
    return parte === "acciones"
      ? "Está borrada. Para cambiar sus acciones, primero hay que habilitarla."
      : "Está borrada. Para cambiarla, primero hay que habilitarla.";
  }
  if (original) {
    const vinculada = `Está vinculada a ${original.codigo}`;
    if (parte === "acciones") {
      return `${vinculada}: las acciones y tareas son las de la original y se cambian allí.`;
    }
    return parte === "eficacia"
      ? `${vinculada}: el control de eficacia es el de la original y se cambia allí.`
      : `${vinculada}: es lo de la original y se cambia allí.`;
  }
  if (parte === "eficacia" && general.requiereControl === "") {
    return "No tiene indicado si requiere control de eficacia. Se cambia en «General».";
  }
  return undefined;
}

/**
 * La original de una vinculada, si desde esta se pueden añadir documentos a sus tareas, que es lo único que se cambia sin
 * ir a ella (Form_FormNCProyectoAcciones.cls:715 y Form_FormARProyectoDocumentos.cls:124-129 y 304). A diferencia del
 * Access, con la original borrada no: es como si se añadiera en ella.
 */
export const originalAbierta = (
  { original, estado }: Pick<NcAbierta, "original" | "estado">,
  rol: Me["rol"],
) =>
  original &&
  rol !== "tecnico" &&
  ![estado, original.estado].includes("BORRADA") &&
  !original.vinculada
    ? original
    : undefined;

const CERRADA: EstadoNc = "Cerrada";

/** Lo que dice el Access cuando un cambio cierra la no conformidad, la reabre o la deja a la espera de su control. */
export function fraseEstado(
  { estadoAntes, estado }: Omit<NcGuardada, "codigo">,
  base: Base = "nc-proyecto",
): string | undefined {
  const nc = base === "nc-proyecto" ? "La NC de proyecto" : "La no conformidad";
  if (estado === estadoAntes) return undefined;
  if (estado === CERRADA) return `${nc} pasa a estar cerrada`;
  if (estadoAntes === CERRADA) return `${nc} ha dejado de estar cerrada`;
  const estaba = estadoAntes?.toLowerCase().startsWith("cerrada");
  if (!estaba && estado?.startsWith("CERRADAPTECE")) {
    return `Esta tarea cierra las acciones de la No Conformidad. Su estado pasa a ser «${TITULOS_ESTADO[estado as EstadoNc]}»; pasará a «Cerrada» cuando se registre un control de eficacia conforme.`;
  }
  return undefined;
}

/** Al eliminar una acción o una tarea no la cierra «esta tarea»: solo se dice a qué estado pasa. */
export function fraseAlEliminar(guardada: Omit<NcGuardada, "codigo">, base?: Base) {
  const frase = fraseEstado(guardada, base);
  return frase?.startsWith("Esta tarea")
    ? `Su estado pasa a ser «${TITULOS_ESTADO[guardada.estado as EstadoNc]}».`
    : frase;
}

/** Una acción nueva no la reabre hasta que tiene una tarea. */
export const avisoSigueCerrada = ({ estado }: Pick<NcGuardada, "estado">): string | undefined =>
  estado === CERRADA
    ? "La no conformidad sigue cerrada. Añada una tarea a la acción para que vuelva a estar en ejecución."
    : undefined;

/** Al eliminar un documento. En auditoría, varios pueden usar el mismo fichero. */
export const preguntaDocumento = (base: Base | "auditorias"): string =>
  base === "nc-proyecto"
    ? "Se elimina también el fichero y no se puede recuperar."
    : "Se elimina también el fichero, salvo que lo use otro documento. No se puede deshacer.";

/** Por qué una de auditoría no tiene control de eficacia, si no es por otra cosa. */
export const sinControl = ({ sinAccion }: Pick<NcAbierta, "sinAccion">): string =>
  sinAccion
    ? "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General»."
    : "Tiene marcado que no requiere control de eficacia. Se cambia en «General».";

const varios = (n: number, uno: string, muchos: string) => (n === 1 ? uno : muchos);

type LoSuyo = Pick<EdicionAccion, "documentos" | "replanificaciones">;
const seVaYSeQueda = ({ documentos: d, replanificaciones: r }: LoSuyo) => [
  ...(r > 0
    ? [
        `Se ${varios(r, "elimina también 1 replanificación", `eliminan también ${r} replanificaciones`)}.`,
      ]
    : []),
  ...(d > 0
    ? [
        `${varios(d, "Su documento se conserva", `Sus ${d} documentos se conservan`)} en «Documentos».`,
      ]
    : []),
  "No se puede deshacer.",
];

export const preguntaTarea = (texto: string, suyo: LoSuyo): string =>
  [`«${texto}».`, ...seVaYSeQueda(suyo)].join(" ");

export const preguntaAccion = (texto: string, tareas: number, suyo: LoSuyo): string =>
  [
    `«${texto}».`,
    ...(tareas > 0
      ? [`Se elimina junto con ${varios(tareas, "su tarea", `sus ${tareas} tareas`)}.`]
      : []),
    ...seVaYSeQueda(suyo),
  ].join(" ");

/** Lo que se dice al borrar una con otras vinculadas a ella. */
export function avisoVinculadas(codigos: string[]): string | undefined {
  const [uno] = codigos;
  if (uno === undefined) return undefined;
  if (codigos.length === 1) {
    return `Tiene una vinculada, ${uno}. No se borra y seguirá enseñando los datos de esta.`;
  }
  const lista = `${codigos.slice(0, -1).join(", ")} y ${codigos.at(-1)}`;
  return `Tiene ${codigos.length} vinculadas: ${lista}. No se borran y seguirán enseñando los datos de esta.`;
}

/** Lo que pide además el formulario de una tarea. `base`, como está guardada; sin ella, es nueva. */
export function pideTarea(
  valores: ValoresTarea,
  base: ValoresTarea | undefined,
  documentos: number,
) {
  const { inicio, finPrevisto, finReal } = valores;
  return {
    motivo: !!base?.finPrevisto && finPrevisto !== "" && finPrevisto !== base.finPrevisto,
    evidencia: finReal !== "" && !base?.finReal && documentos === 0,
    finAntesDelInicio: finPrevisto !== "" && inicio !== "" && finPrevisto < inicio,
  };
}

/** El nombre del fichero sin extensión, como lo pone el servidor si no llega ningún título. */
export const tituloDe = (nombre: string): string =>
  nombre
    .replace(/\.[^.]*$/, "")
    .normalize("NFC")
    .trim();

/** Por qué no se puede adjuntar, con los mensajes del servidor. */
export function comprobarFichero({ name, size }: Pick<File, "name" | "size">): string | undefined {
  if (!EXTENSIONES_DOCUMENTO.includes(/\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? "")) {
    return MENSAJES_DOCUMENTO.extension;
  }
  return size > MAX_BYTES_DOCUMENTO
    ? MENSAJES_DOCUMENTO.demasiadoGrande(MAX_BYTES_DOCUMENTO)
    : undefined;
}

/** Lo que falta para enviarlo; si el título se repite, lo dice el servidor. */
export function comprobarDocumento(
  titulo: string,
  fichero: Pick<File, "name" | "size"> | undefined,
): RechazoDocumento["campos"] {
  const campos: RechazoDocumento["campos"] = {};
  const malo = fichero ? comprobarFichero(fichero) : MENSAJES_DOCUMENTO.sinFichero;
  if (malo) campos.fichero = malo;
  if (titulo.trim() === "") campos.titulo = MENSAJES_DOCUMENTO.sinTitulo;
  else if (titulo.trim().length > 255) campos.titulo = MENSAJES_DOCUMENTO.largo;
  return campos;
}

/** De quién es un documento. Los de una vinculada son de la original. */
export function deQuien(
  { acciones, original }: Pick<FichaNc, "acciones" | "original">,
  { id, deTareaEliminada }: FichaNc["documentos"][number],
): string {
  if (deTareaEliminada) return "De una tarea eliminada";
  if (original) return `De ${original.codigo}`;
  for (const a of acciones) {
    const tarea = a.tareas.find((t) => t.documentos.some((d) => d.id === id));
    if (tarea) return `Tarea ${a.numero}.${tarea.numero}`;
  }
  return "No conformidad";
}

/** En auditoría se ofrece también el que se propone, aunque no esté en la lista: se puede haber escrito a mano. */
export const conPropuesto = (personas: PersonaElegible[], nombre: string): PersonaElegible[] =>
  nombre === "" || personas.some((p) => p.valor === nombre)
    ? personas
    : [...personas, { id: 0, valor: nombre, nombre }];

/** Lo que se elige al empezar: la única persona que se llama así. La ficha solo trae los nombres. */
export function valorDe(personas: PersonaElegible[], nombre: string): string {
  const suyas = personas.filter((p) => p.nombre === nombre);
  return suyas.length === 1 ? (suyas[0]?.valor ?? "") : "";
}

/** Las que se ofrecen y, si ya no está entre ellas, la guardada: vale mientras no se cambie. */
export function opcionesResponsable(
  personas: PersonaElegible[],
  guardado: string,
  nombre: string,
): { valor: string; texto: string }[] {
  const opciones = personas.map((p) => ({ valor: p.valor, texto: p.nombre }));
  return guardado === "" || opciones.some((o) => o.valor === guardado)
    ? opciones
    : [{ valor: guardado, texto: nombre || guardado }, ...opciones];
}

export const valoresControl = (e: FichaNc["eficacia"]): ValoresControl => ({
  fechaPrevista: e?.prevista ?? "",
  control: e?.control ?? "",
  fecha: e?.fecha ?? "",
  resultado: e?.resultado ?? "",
  conforme: e?.conforme ?? "",
});
const DEL_RESULTADO = ["fecha", "resultado", "conforme"] as const;
export const conResultado = (v: ValoresControl): boolean => DEL_RESULTADO.some((c) => v[c] !== "");
/** El Access pregunta por nuevas acciones al registrar un resultado no conforme. */
export const recienNoConforme = (base: ValoresControl, valores: ValoresControl): boolean =>
  valores.conforme === "No" && DEL_RESULTADO.some((c) => valores[c] !== base[c]);

/* Un formulario: lo que se escribe, lo guardado con lo que se compara y lo que ha pasado al grabar. */

export type Valores = Record<string, string>;
export type Conflicto = {
  frase: string;
  /** Lo guardado ahora, solo los campos que da el servidor. */
  ahora: Valores;
};
export type Formulario<V extends Valores> = {
  /** Lo último que ha dado la ficha. */
  guardado: V;
  /** Lo guardado cuando se empezó a escribir: es lo que se manda como `base`. */
  base: V;
  valores: V;
  errores: Record<string, string | undefined>;
  /** Un rechazo que no es de ningún campo. */
  fallo?: unknown;
  conflicto?: Conflicto | undefined;
};

const iguales = (a: Valores, b: Valores) => Object.keys(a).every((c) => a[c] === b[c]);
export const empezar = <V extends Valores>(guardado: V): Formulario<V> => ({
  guardado,
  base: guardado,
  valores: guardado,
  errores: {},
});
export const estaSucio = <V extends Valores>({ base, valores }: Formulario<V>) =>
  !iguales(base, valores);

/** Llega otra vez la ficha. Con algo escrito no se toca: si ha cambiado, lo dirá el servidor al grabar. */
export function alLlegar<V extends Valores>(f: Formulario<V>, guardado: V): Formulario<V> {
  if (iguales(guardado, f.guardado)) return f;
  return estaSucio(f) || f.conflicto ? { ...f, guardado } : empezar(guardado);
}

/** Cambia esos campos y quita sus errores: los demás siguen. */
export const cambiar = <V extends Valores>(
  f: Formulario<V>,
  cambios: Partial<V>,
): Formulario<V> => ({
  ...f,
  valores: { ...f.valores, ...cambios },
  errores: Object.fromEntries(Object.entries(f.errores).filter(([c]) => !(c in cambios))),
});

/** Lo guardado pasa a ser `enviado`. `valores`, lo que queda en los controles. */
export const alGrabar = <V extends Valores>(
  f: Formulario<V>,
  enviado: V,
  valores = f.valores,
): Formulario<V> => ({ guardado: f.guardado, base: enviado, valores, errores: {} });

const HOY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** El 409 de lo que ha cambiado otra persona. */
export function conflictoDe(error: unknown, hoy = HOY.format(new Date())): Conflicto | undefined {
  if (!(error instanceof ErrorApi) || error.codigo !== "cambiada") return undefined;
  const { cuando, valores, nota, titulo, nombre } = error.cuerpo;
  const [dia = "", hora = ""] = typeof cuando === "string" ? cuando.split("T") : [];
  const momento = dia && ` ${dia === hoy ? "" : `el ${fecha(dia)} `}a las ${hora.slice(0, 5)}`;
  const texto = (error.texto ?? "No se ha grabado: otra persona lo ha cambiado.").replace(
    /\.$/,
    "",
  );
  const suelto: Valores = {};
  if (typeof nota === "string") suelto.nota = nota;
  if (typeof titulo === "string") suelto.titulo = titulo;
  if (typeof nombre === "string") suelto.nombre = nombre;
  return {
    frase: `${texto}${momento}.`,
    ahora: valores && typeof valores === "object" ? (valores as Valores) : suelto,
  };
}

/** Un rechazo: el conflicto, los campos que no valen o, si no es de ninguno, el error. Lo escrito sigue. */
export function alRechazar<V extends Valores>(f: Formulario<V>, error: unknown): Formulario<V> {
  const limpio = { ...f, errores: {}, fallo: undefined, conflicto: undefined };
  const conflicto = conflictoDe(error);
  if (conflicto) return { ...limpio, conflicto };
  const campos = (error instanceof ErrorApi && error.campos) || {};
  return Object.keys(campos).length > 0
    ? { ...limpio, errores: campos }
    : { ...limpio, fallo: error };
}

/** Los campos en los que lo guardado ahora no es lo que hay en la pantalla. */
export const diferencias = <V extends Valores>({ base, valores, conflicto }: Formulario<V>) =>
  Object.entries(conflicto?.ahora ?? {}).flatMap(([campo, ahora]) =>
    ahora === valores[campo]
      ? []
      : [{ campo, ahora, suyo: valores[campo] ?? "", tocado: valores[campo] !== base[campo] }],
  );

/** Se queda con lo guardado ahora. */
export function cargarAhora<V extends Valores>(f: Formulario<V>): Formulario<V> {
  const ahora: V = { ...f.base, ...f.conflicto?.ahora };
  return alGrabar(f, ahora, ahora);
}

/** Conserva lo escrito para volver a grabar; lo que no se había tocado pasa a ser lo de ahora. */
export function conservarLoMio<V extends Valores>(f: Formulario<V>): Formulario<V> {
  const ahora: V = { ...f.base, ...f.conflicto?.ahora };
  const escritos = Object.entries(f.valores).filter(([c, v]) => v !== f.base[c]);
  return alGrabar(f, ahora, { ...ahora, ...Object.fromEntries(escritos) });
}
