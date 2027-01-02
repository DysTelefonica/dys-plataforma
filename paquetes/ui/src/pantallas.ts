/** La descripción de una pantalla que tiene el Access y la web todavía no: solo textos fijos, sin ningún dato. */

/** El perfil, o los perfiles, que ven algo. */
type Solo = string | readonly string[];

type Comun = {
  /** Capacidades del catálogo a las que pertenece. */
  caps?: string[];
  /** Si falta, lo ven todos. */
  solo?: Solo;
};

export type Campo = Comun & {
  campo: string;
  tipo: "texto" | "fecha" | "lista" | "casilla" | "nota";
  /** Ocupa toda la fila. */
  ancho?: boolean;
};
export type Tabla = Comun & { tabla: string; columnas: string[] };
/** `abre`: la pantalla a la que lleva, también pendiente. */
export type Boton = Comun & { boton: string; abre?: string };
export type Frase = Comun & { texto: string };
export type Elemento = Campo | Tabla | Boton | Frase;

export type Seccion = { titulo?: string; elementos: Elemento[] };
export type Pestana = { titulo: string; secciones: Seccion[] };

export type Pantalla = {
  titulo: string;
  /** Se abre como ventana encima de la pantalla de la que sale. */
  dialogo?: boolean;
  /** De dónde sale: otra pantalla, o una dirección de la web si empieza por «/». */
  de?: string;
  solo?: Solo;
  caps?: string[];
  pestanas?: Pestana[];
  /** Con pestañas, lo que va debajo de todas ellas. */
  secciones?: Seccion[];
};
export type Pantallas = Record<string, Pantalla>;

/** Dónde está una capacidad: la pantalla, su pestaña y el texto de lo que hay que señalar. */
export type Destino = { pantalla: string; pestana?: string; marca?: readonly string[] };

export const nombreDe = (e: Elemento): string =>
  "campo" in e ? e.campo : "tabla" in e ? e.tabla : "boton" in e ? e.boton : e.texto;

export const loVe = (rol: string, { solo }: { solo?: Solo }): boolean =>
  solo === undefined || [solo].flat().includes(rol);

/** Las secciones con lo que ve un perfil; sin las que se quedan vacías. */
export const seccionesPara = (rol: string, secciones: readonly Seccion[] = []): Seccion[] =>
  secciones
    .map((s) => ({ ...s, elementos: s.elementos.filter((e) => loVe(rol, e)) }))
    .filter((s) => s.elementos.length > 0);

/** Los elementos de una pantalla, o solo los de una de sus pestañas. */
export const elementosDe = (pantalla: Pantalla, pestana?: string): Elemento[] =>
  [
    ...(pantalla.pestanas ?? [])
      .filter((p) => pestana === undefined || p.titulo === pestana)
      .flatMap((p) => p.secciones),
    ...(pantalla.secciones ?? []),
  ].flatMap((s) => s.elementos);

/** La pantalla que se ve debajo de una ventana: la primera, hacia atrás, que no es otra ventana. */
export function fondoDe(pantallas: Pantallas, desde: string | undefined): string | undefined {
  let clave = desde;
  const vistas = new Set<string>();
  while (clave !== undefined && !vistas.has(clave)) {
    const pantalla = pantallas[clave];
    if (!pantalla?.dialogo) return pantalla ? clave : undefined;
    vistas.add(clave);
    clave = pantalla.de;
  }
  return undefined;
}
