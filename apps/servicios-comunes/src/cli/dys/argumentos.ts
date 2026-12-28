/*
 * Lo que se escribe tras `dys`: palabras sueltas (la aplicación y la orden) y opciones `--dato valor` o
 * `--dato=valor`. Qué opciones existen lo dice cada orden; aquí solo se separan.
 */

/** Las opciones de `dys` mismo, que valen en cualquier orden y no llevan valor. */
const BANDERAS = new Set(["json", "ayuda", "help", "version", "todo"]);

/** Una opción sin valor (`--revisar` solo) se guarda como `true`. */
export type ValorOpcion = string | true;

export type Argumentos = {
  posicionales: string[];
  /** Por nombre, en el orden en que llegaron; una repetida guarda cada valor. */
  opciones: Map<string, ValorOpcion[]>;
  json: boolean;
  ayuda: boolean;
  version: boolean;
  todo: boolean;
};

export function leerArgumentos(argv: readonly string[]): Argumentos {
  const r: Argumentos = {
    posicionales: [],
    opciones: new Map(),
    json: false,
    ayuda: false,
    version: false,
    todo: false,
  };
  const poner = (nombre: string, valor: ValorOpcion) =>
    r.opciones.set(nombre, [...(r.opciones.get(nombre) ?? []), valor]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "-h") {
      r.ayuda = true;
      continue;
    }
    if (!a.startsWith("--") || a === "--") {
      r.posicionales.push(a);
      continue;
    }
    const igual = a.indexOf("=");
    const nombre = igual === -1 ? a.slice(2) : a.slice(2, igual);
    if (BANDERAS.has(nombre) && igual === -1) {
      if (nombre === "json") r.json = true;
      else if (nombre === "version") r.version = true;
      else if (nombre === "todo") r.todo = true;
      else r.ayuda = true;
      continue;
    }
    if (igual !== -1) {
      poner(nombre, a.slice(igual + 1));
      continue;
    }
    const siguiente = argv[i + 1];
    if (siguiente !== undefined && !siguiente.startsWith("--")) {
      poner(nombre, siguiente);
      i++;
    } else poner(nombre, true);
  }
  return r;
}

/** Las opciones propias de `dys` que no son de ninguna orden. */
export const OPCIONES_DE_DYS = ["json", "ayuda", "help", "version", "todo", "guardar"] as const;
