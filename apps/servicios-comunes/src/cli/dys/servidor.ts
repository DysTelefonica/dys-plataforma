import { z } from "zod";
import { type Orden, ordenesSchema } from "../../shared/ordenes.js";
import { BASE, ordenUsable } from "./consulta.js";
import { ErrorDys } from "./errores.js";
import type { Conexion } from "./red.js";
import { plural } from "./salida.js";
import { VERSION_DYS } from "./tipos.js";

/*
 * Lo que `dys` lee de la Lanzadera (`GET /api/token/yo`) y de cada aplicación (`GET <base>api/ordenes`). Lo que
 * viene de fuera se comprueba aquí: una aplicación o una orden con una dirección o una declaración que no se puede
 * fiar se descarta, no se arregla.
 */

/** Lo que se escribe tras `dys`: no puede coincidir con una orden del propio programa. */
const CLAVE_APLICACION = /^[a-z][a-z0-9-]*$/;
export const PROPIAS = [
  "entrar",
  "salir",
  "instalar",
  "actualizar",
  "desinstalar",
  "confirmacion",
  "sincronizar",
  "ayuda",
];

const aplicacionSchema = z.object({
  clave: z.string().regex(CLAVE_APLICACION),
  nombre: z.string(),
  base: z.string().regex(BASE),
});
export type Aplicacion = z.infer<typeof aplicacionSchema>;

const yoSchema = z.object({
  version: z.literal(1),
  persona: z.object({ nombre: z.string() }),
  token: z.object({ nombre: z.string(), caduca: z.string(), ambitos: z.array(z.string()) }),
  versionMinima: z.string(),
  aplicaciones: z.array(z.unknown()),
});

export type Yo = {
  persona: string;
  token: { nombre: string; caduca: string; ambitos: string[] };
  versionMinima: string;
  aplicaciones: Aplicacion[];
  /** Cuántas aplicaciones se han descartado por una dirección que no vale. */
  descartadas: number;
};

const noEntiende = (detalle: string) =>
  new ErrorDys(
    "respuesta_no_valida",
    `La Lanzadera ha respondido algo que dys no entiende (${detalle}).`,
    1,
    ["Avise a quien opera la Lanzadera: puede que dys esté desactualizado."],
  );

/** `GET /api/token/yo`: quién es, qué token es y qué aplicaciones tiene. */
export async function leerYo(c: Conexion): Promise<Yo> {
  const r = await c.pedir(new URL(`${c.direccion}/api/token/yo`), {
    sujeto: "la petición de identidad",
  });
  let json: unknown;
  try {
    json = c.json(r);
  } catch {
    throw noEntiende("no es JSON");
  }
  if (typeof json === "object" && json !== null && (json as { version?: unknown }).version !== 1)
    throw noEntiende("una versión que no conozco");
  const p = yoSchema.safeParse(json);
  if (!p.success) throw noEntiende("faltan datos");
  const buenas = p.data.aplicaciones.flatMap((a) => {
    const x = aplicacionSchema.safeParse(a);
    return x.success && !PROPIAS.includes(x.data.clave) ? [x.data] : [];
  });
  return {
    persona: p.data.persona.nombre,
    token: p.data.token,
    versionMinima: p.data.versionMinima,
    aplicaciones: buenas.filter((a, i) => buenas.findIndex((b) => b.clave === a.clave) === i),
    descartadas: p.data.aplicaciones.length - buenas.length,
  };
}

/** `GET <base>api/ordenes`: las órdenes de una aplicación, sin las que no se pueden fiar. */
export async function leerOrdenes(
  c: Conexion,
  app: Aplicacion,
): Promise<{ ordenes: Orden[]; descartadas: number }> {
  const r = await c.pedir(new URL(`${c.direccion}${app.base}api/ordenes`), {
    sujeto: "la petición de las órdenes",
  });
  let json: unknown;
  try {
    json = c.json(r);
  } catch {
    throw noEntiende("las órdenes no son JSON");
  }
  const p = ordenesSchema.safeParse(json);
  if (!p.success) throw noEntiende("las órdenes no tienen el formato 1");
  const buenas = p.data.ordenes.filter(
    (o, i, todas) => ordenUsable(o) && todas.findIndex((x) => x.nombre === o.nombre) === i,
  );
  return { ordenes: buenas, descartadas: p.data.ordenes.length - buenas.length };
}

export const partes = (v: string): [number, number, number] | undefined => {
  const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
};

/** Los avisos que no impiden consultar: el token caduca pronto, o esta versión es anterior a la mínima. */
export function avisosDe(yo: Yo, ahora: Date): string[] {
  const avisos: string[] = [];
  const dias = (Date.parse(yo.token.caduca) - ahora.getTime()) / 86_400_000;
  if (Number.isFinite(dias) && dias <= 30) {
    const n = Math.max(0, Math.ceil(dias));
    avisos.push(
      `Aviso: este token caduca ${n === 0 ? "hoy" : `dentro de ${plural(n, "día", "días")}`}. Cree uno nuevo en la Lanzadera antes y entre con él.`,
    );
  }
  const minima = partes(yo.versionMinima);
  const mia = partes(VERSION_DYS) as [number, number, number];
  if (minima && compararVersion(mia, minima) < 0) {
    avisos.push(
      `Aviso: esta versión de dys (${VERSION_DYS}) es anterior a la mínima (${yo.versionMinima}). Sigue funcionando, pero dys no se actualiza solo: para actualizarlo ejecute \`dys actualizar\`.`,
    );
  }
  if (yo.descartadas > 0) {
    avisos.push(
      yo.descartadas === 1
        ? "Aviso: se ha ignorado 1 aplicación con una dirección no válida."
        : `Aviso: se han ignorado ${yo.descartadas} aplicaciones con una dirección no válida.`,
    );
  }
  return avisos;
}

export function compararVersion(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number);
  return 0;
}

export const avisoDeOrdenes = (descartadas: number): string[] =>
  descartadas === 0
    ? []
    : [
        descartadas === 1
          ? "Aviso: se ha ignorado 1 orden con una declaración no válida."
          : `Aviso: se han ignorado ${descartadas} órdenes con una declaración no válida.`,
      ];
