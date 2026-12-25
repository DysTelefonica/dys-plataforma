import type { AplicacionVisible } from "../shared/me";
import { REPOSITORIO, type ResumenTarea } from "../shared/tablero";
import { RETIRADAS, TODAS } from "./aplicacionElegida";

/** Lo que la persona ha escrito en el buscador, ya interpretado. */
export type Busqueda =
  | { tipo: "vacia" }
  /** `DES-12`, `des-0012`: la tarea con ese número. */
  | { tipo: "codigo"; id: number }
  /** `propietario/repo#12`: las tareas que cubre esa issue o PR (lo resuelve la API). */
  | { tipo: "vinculo"; repositorio: string; numero: number }
  /**
   * `#12` o `12` sin repositorio: la API necesita el repositorio, que sale de la aplicación elegida o del único
   * que hay (`resolverBusqueda`). `texto` es lo escrito, por si el número es una palabra más.
   */
  | { tipo: "numero"; numero: number; almohadilla: boolean; texto: string }
  | { tipo: "texto"; palabras: string[] };

const NUMERO_MAX = 2_147_483_647;

export const sinAcentos = (texto: string): string =>
  texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export function parsearBusqueda(entrada: string): Busqueda {
  const q = entrada.trim();
  if (!q) return { tipo: "vacia" };
  const codigo = /^des-?0*(\d{1,9})$/i.exec(q);
  if (codigo) return { tipo: "codigo", id: Number(codigo[1]) };
  const vinculo = /^(\S+)#(\d{1,10})$/.exec(q);
  if (vinculo) {
    const [, repositorio = "", numero = ""] = vinculo;
    if (REPOSITORIO.test(repositorio) && Number(numero) >= 1 && Number(numero) <= NUMERO_MAX) {
      return { tipo: "vinculo", repositorio: repositorio.toLowerCase(), numero: Number(numero) };
    }
  }
  const suelto = /^(#?)(\d{1,10})$/.exec(q);
  if (suelto && Number(suelto[2]) >= 1 && Number(suelto[2]) <= NUMERO_MAX) {
    return { tipo: "numero", numero: Number(suelto[2]), almohadilla: suelto[1] === "#", texto: q };
  }
  return { tipo: "texto", palabras: sinAcentos(q).split(/\s+/) };
}

/**
 * El repositorio de un número suelto: el de la aplicación elegida o, con todas, el que comparten todas las
 * aplicaciones. Con varios repositorios distintos (o ninguna aplicación) no hay forma de saberlo.
 */
export function repositorioDeBusqueda(
  aplicaciones: readonly AplicacionVisible[],
  elegida: string,
): string | undefined {
  if (elegida === RETIRADAS) return undefined;
  if (elegida !== TODAS) return aplicaciones.find((a) => a.clave === elegida)?.repositorio;
  const repositorios = new Set(aplicaciones.map((a) => a.repositorio));
  return repositorios.size === 1 ? [...repositorios][0] : undefined;
}

/**
 * Un número con repositorio conocido es una búsqueda por issue o PR. Sin él, `#12` pide el repositorio y
 * un `12` suelto se busca como una palabra más.
 */
export function resolverBusqueda(busqueda: Busqueda, repositorio: string | undefined): Busqueda {
  if (busqueda.tipo !== "numero") return busqueda;
  if (repositorio) return { tipo: "vinculo", repositorio, numero: busqueda.numero };
  if (busqueda.almohadilla) return busqueda;
  return { tipo: "texto", palabras: sinAcentos(busqueda.texto).split(/\s+/) };
}

/** Todas las palabras escritas aparecen en el título, las personas, la aplicación o el código de la tarea. */
export function coincideTexto(
  tarea: Pick<
    ResumenTarea,
    "titulo" | "autor" | "codigo" | "pantalla" | "solicitantes" | "resolutores"
  >,
  nombreAplicacion: string,
  palabras: readonly string[],
): boolean {
  const pajar = sinAcentos(
    [
      tarea.titulo,
      tarea.autor,
      ...tarea.solicitantes,
      ...tarea.resolutores,
      tarea.pantalla,
      nombreAplicacion,
      tarea.codigo,
    ].join(" "),
  );
  return palabras.every((p) => pajar.includes(p));
}

/** Aviso de por qué una búsqueda por número no da resultados sin un repositorio. */
export const AYUDA_NUMERO =
  "Para buscar una issue o una PR escriba también su repositorio, por ejemplo propietario/repo#123, o elija una aplicación.";
