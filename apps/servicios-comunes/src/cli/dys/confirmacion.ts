import { z } from "zod";
import { construirUrl } from "./consulta.js";
import { ErrorDys } from "./errores.js";
import type { Conexion, Recibida } from "./red.js";
import { externo, linea } from "./salida.js";
import type { Aplicacion } from "./servidor.js";
import type { Resultado } from "./tipos.js";

/*
 * Confirmaciones pendientes en la Lanzadera: cuando una operación delicada responde `202` con
 * `confirmacion_pendiente`, no se ha ejecutado todavía; `dys confirmacion <aplicacion> <id>` consulta su estado.
 */

export const ESTADOS_CONFIRMACION = [
  "pendiente",
  "confirmada",
  "rechazada",
  "caducada",
  "obsoleta",
] as const;

const confirmacionPendienteSchema = z.object({
  codigo: z.literal("confirmacion_pendiente"),
  error: z.string().optional(),
  confirmacion: z.object({
    id: z.number().int().positive(),
    estado: z.string(),
    texto: z.string(),
    caducaEn: z.string(),
  }),
});

const confirmacionEstadoSchema = z.object({
  id: z.number().int().positive(),
  estado: z.enum(ESTADOS_CONFIRMACION),
  texto: z.string(),
  caducaEn: z.string(),
  resueltoEn: z.string().nullable().optional(),
});

const RUTA_CONFIRMACION = {
  ruta: "/api/confirmaciones/:id",
  datos: [
    {
      nombre: "id",
      tipo: "entero" as const,
      requerido: true,
      donde: "ruta" as const,
      ayuda: "Número de la confirmación.",
      limites: { minimo: 1 },
    },
  ],
};

/** Interpreta un `202` con `codigo: "confirmacion_pendiente"`, o devuelve `undefined` si la respuesta es otra cosa. */
export function leerConfirmacionPendiente(
  c: Conexion,
  r: Recibida,
  app: Aplicacion,
  avisos: string[],
): Resultado | undefined {
  let json: unknown;
  try {
    json = c.json(r);
  } catch {
    return undefined;
  }
  const p = confirmacionPendienteSchema.safeParse(json);
  if (!p.success) return undefined;
  const conf = p.data.confirmacion;
  const comprobar = `dys confirmacion ${app.clave} ${conf.id}`;
  return {
    datos: {
      codigo: "confirmacion_pendiente",
      pendiente: true,
      aplicacion: app.clave,
      confirmacion: {
        id: conf.id,
        estado: conf.estado,
        texto: conf.texto,
        caducaEn: conf.caducaEn,
      },
    },
    texto: [
      "Pendiente de confirmación en la Lanzadera.",
      "La operación todavía no se ha ejecutado: la persona debe confirmarla o rechazarla en la campana de la Lanzadera.",
      `Confirmación: ${conf.id}`,
      `Operación: ${externo(conf.texto, 300)}`,
      `Caduca: ${linea(conf.caducaEn, 40)}`,
    ],
    siguiente: [comprobar],
    avisos,
  };
}

/** `GET <base>api/confirmaciones/<id>`: consulta el estado actual de una confirmación. */
export async function consultarConfirmacion(
  c: Conexion,
  app: Aplicacion,
  id: string,
  avisos: string[],
): Promise<Resultado> {
  const url = construirUrl(c.direccion, app.base, RUTA_CONFIRMACION, { id });
  const r = await c.pedir(url, {
    sujeto: "la confirmación",
    siguiente: [`dys ${app.clave}`],
  });
  let json: unknown;
  try {
    json = c.json(r);
  } catch {
    throw new ErrorDys(
      "respuesta_no_valida",
      "La aplicación ha respondido un estado de confirmación que dys no entiende.",
      1,
      [],
      [`dys ${app.clave}`],
    );
  }
  const p = confirmacionEstadoSchema.safeParse(json);
  if (!p.success) {
    throw new ErrorDys(
      "respuesta_no_valida",
      "La aplicación ha respondido un estado de confirmación que dys no entiende.",
      1,
      [],
      [`dys ${app.clave}`],
    );
  }
  const conf = p.data;
  const textoOperacion = `Operación: ${externo(conf.texto, 300)}`;
  const lineas: string[] = [];
  let siguiente: string[] = [`dys ${app.clave}`];

  if (conf.estado === "pendiente") {
    lineas.push(
      `Confirmación ${conf.id}: pendiente.`,
      "Todavía no se ha ejecutado: la persona debe confirmarla o rechazarla en la campana de la Lanzadera.",
      textoOperacion,
      `Caduca: ${linea(conf.caducaEn, 40)}`,
    );
    siguiente = [`dys confirmacion ${app.clave} ${conf.id}`];
  } else if (conf.estado === "confirmada") {
    lineas.push(`Confirmación ${conf.id}: confirmada y ejecutada.`, textoOperacion);
    if (conf.resueltoEn) lineas.push(`Resuelta: ${linea(conf.resueltoEn, 40)}`);
  } else if (conf.estado === "rechazada") {
    lineas.push(`Confirmación ${conf.id}: rechazada por la persona.`, textoOperacion);
    if (conf.resueltoEn) lineas.push(`Resuelta: ${linea(conf.resueltoEn, 40)}`);
  } else if (conf.estado === "caducada") {
    lineas.push(
      `Confirmación ${conf.id}: caducada sin respuesta.`,
      textoOperacion,
      `Caducó: ${linea(conf.caducaEn, 40)}`,
    );
  } else {
    lineas.push(
      `Confirmación ${conf.id}: obsoleta (el estado cambió antes de confirmarse).`,
      textoOperacion,
    );
    if (conf.resueltoEn) lineas.push(`Resuelta: ${linea(conf.resueltoEn, 40)}`);
  }

  return {
    datos: {
      aplicacion: app.clave,
      id: conf.id,
      estado: conf.estado,
      texto: conf.texto,
      caducaEn: conf.caducaEn,
      resueltoEn: conf.resueltoEn ?? null,
    },
    texto: lineas,
    siguiente,
    avisos,
  };
}
