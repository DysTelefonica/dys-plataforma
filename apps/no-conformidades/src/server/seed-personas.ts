import { readFileSync } from "node:fs";
import { z } from "zod";

/** El papel que tiene cada una en No Conformidades, por su columna de permisos. */
const PAPELES = {
  tecnico: "esusuariotecnico",
  calidad: "esusuariocalidad",
  administrador: "esusuarioadministrador",
} as const;
type Papel = keyof typeof PAPELES;

export type Persona = { id: number; usuariored: string; nombre: string; rol: string };
/** Entre quiénes se reparten las no conformidades inventadas. */
export type Reparto = {
  tecnico1: Persona;
  tecnico2: Persona;
  calidad1: Persona;
  calidad2: Persona;
  usuarios: Persona[];
};

const inventada = (id: number, papel: Papel): Persona => ({
  id,
  usuariored: `prueba0${id}`,
  nombre: `Persona Prueba0${id}`,
  rol: PAPELES[papel],
});

/** Las de siempre: sin lista, estas cinco. */
export const REPARTO_PROPIO: Reparto = (() => {
  const [tecnico1, tecnico2] = [inventada(1, "tecnico"), inventada(2, "tecnico")];
  const [calidad1, calidad2] = [inventada(3, "calidad"), inventada(4, "calidad")];
  const usuarios = [tecnico1, tecnico2, calidad1, calidad2, inventada(5, "administrador")];
  return { tecnico1, tecnico2, calidad1, calidad2, usuarios };
})();

/** La lista de la Lanzadera de pruebas: el identificador es el que lleva el pase. */
const listaSchema = z
  .array(
    z.strictObject({
      id: z.number().int().positive(),
      nombre: z.string().trim().min(1),
      papel: z.enum(["tecnico", "calidad", "administrador"]),
    }),
  )
  .min(1)
  .refine((xs) => new Set(xs.map((x) => x.id)).size === xs.length, "hay identificadores repetidos")
  // El Access guarda a las personas de Calidad por su nombre: con dos iguales no se sabría de quién es.
  .refine(
    (xs) => new Set(xs.map((x) => x.nombre.toLowerCase())).size === xs.length,
    "hay nombres repetidos",
  );

export class ListaNoValida extends Error {}

/** Los dos primeros de cada papel se reparten las no conformidades; los demás también existen, sin ninguna suya. */
export function repartir(lista: unknown): Reparto {
  const leida = listaSchema.safeParse(lista);
  if (!leida.success) {
    // Qué falla y en qué posición, nunca el nombre de nadie.
    const que = leida.error.issues.map((i) => `${i.path.join(".") || "lista"}: ${i.message}`);
    throw new ListaNoValida(`La lista de personas no es válida. ${[...new Set(que)].join("; ")}`);
  }
  const usuarios = leida.data.map(({ id, nombre, papel }) => ({
    id,
    // El usuario de red no lo tiene la lista, y basta con que sea de una sola persona.
    usuariored: `lanzadera${id}`,
    nombre,
    rol: PAPELES[papel] as string,
  }));
  const dos = (papel: Papel, sinNadie: Persona): [Persona, Persona] => {
    const suyos = usuarios.filter((u) => u.rol === PAPELES[papel]);
    const primera = suyos[0] ?? sinNadie;
    if (suyos.length === 0) usuarios.push(sinNadie);
    return [primera, suyos[1] ?? primera];
  };
  // Si no hay nadie de un papel, una inventada que no puede entrar.
  const [tecnico1, tecnico2] = dos("tecnico", {
    ...inventada(1, "tecnico"),
    id: 900_001,
    nombre: "Persona Sin Técnico",
  });
  const [calidad1, calidad2] = dos("calidad", {
    ...inventada(2, "calidad"),
    id: 900_002,
    nombre: "Persona Sin Calidad",
  });
  return { tecnico1, tecnico2, calidad1, calidad2, usuarios };
}

/** Del fichero que se indica con `--personas`; sin él, las de siempre. */
export function leerReparto(argumentos: string[]): Reparto {
  const i = argumentos.indexOf("--personas");
  if (i < 0) return REPARTO_PROPIO;
  let lista: unknown;
  try {
    lista = JSON.parse(readFileSync(argumentos[i + 1] ?? "", "utf8").replace(/^\uFEFF/, ""));
  } catch {
    throw new ListaNoValida("No se ha podido leer el fichero de --personas como JSON.");
  }
  return repartir(lista);
}
