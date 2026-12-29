import { readFileSync } from "node:fs";
import { z } from "zod";

/** Role column in `lanzadera_legacy.tbusuariosaplicacionespermisos`. */
const PAPELES = {
  tecnico: "esusuariotecnico",
  calidad: "esusuariocalidad",
  administrador: "esusuarioadministrador",
} as const;
type Papel = keyof typeof PAPELES;

export type Persona = { id: number; usuariored: string; nombre: string; rol: string };

/** Assignment of synthetic domain records across seeded personas. */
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

/** Default synthetic roster when `--personas` is not supplied. */
export const REPARTO_PROPIO: Reparto = (() => {
  const [tecnico1, tecnico2] = [inventada(1, "tecnico"), inventada(2, "tecnico")];
  const [calidad1, calidad2] = [inventada(3, "calidad"), inventada(4, "calidad")];
  const usuarios = [tecnico1, tecnico2, calidad1, calidad2, inventada(5, "administrador")];
  return { tecnico1, tecnico2, calidad1, calidad2, usuarios };
})();

/** Schema for the optional `--personas` JSON file from the test Lanzadera. */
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
  .refine(
    (xs) => new Set(xs.map((x) => x.nombre.toLowerCase())).size === xs.length,
    "hay nombres repetidos",
  );

export class ListaNoValida extends Error {}

/** Assigns the first two personas of each role to seeded data; all others are still created. */
export function repartir(lista: unknown): Reparto {
  const leida = listaSchema.safeParse(lista);
  if (!leida.success) {
    const que = leida.error.issues.map((i) => `${i.path.join(".") || "lista"}: ${i.message}`);
    throw new ListaNoValida(`La lista de personas no es válida. ${[...new Set(que)].join("; ")}`);
  }
  const usuarios = leida.data.map(({ id, nombre, papel }) => ({
    id,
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
  const [tecnico1, tecnico2] = dos("tecnico", {
    ...inventada(1, "tecnico"),
    id: 30_001,
    nombre: "Persona Sin Técnico",
  });
  const [calidad1, calidad2] = dos("calidad", {
    ...inventada(2, "calidad"),
    id: 30_002,
    nombre: "Persona Sin Calidad",
  });
  return { tecnico1, tecnico2, calidad1, calidad2, usuarios };
}

/** Reads `--personas <file>` from CLI arguments, or returns the default synthetic roster. */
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
