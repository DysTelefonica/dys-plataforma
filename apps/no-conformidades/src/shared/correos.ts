import { z } from "zod";

/*
 * Los correos de una no conformidad. La web solo los pone en la cola común (`tbcorreosenviados`): los envía el programa
 * de siempre. Las rutas cuelgan de `/api/nc-proyecto/:id` y de `/api/nc-auditoria/:id`.
 */

/** Varias direcciones, separadas por punto y coma, como en el Access. */
const direcciones = z
  .string()
  .trim()
  .max(4000)
  .refine((valor) => separar(valor).every((d) => z.email().safeParse(d).success));
export const separar = (valor: string): string[] =>
  valor
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean);

export const MENSAJES_CORREO = {
  asunto: "El asunto está vacío",
  asuntoLargo: "No puede pasar de 255 caracteres",
  sinDestinatarios: "No hay destinatarios",
  direccion: "Escriba direcciones de correo válidas, separadas por punto y coma",
};

/** `POST .../correo`: hace falta al menos un destinatario, en `para` o en `copia` (Form_FormCorreo.cls:33-41). */
export const correoSchema = z.object({
  para: direcciones,
  copia: direcciones,
  asunto: z.string().trim().min(1).max(255),
});
export type Correo = z.infer<typeof correoSchema>;
/** Lo que se manda: `intento` es el mismo al repetirlo, y entonces no se pone en la cola otra vez, salvo que cambie algo. */
export const envioSchema = correoSchema.extend({ intento: z.string().min(8).max(64) });

/** `GET .../correo`: con lo que se abre la ventana. */
export const propuestaCorreoSchema = z.object({
  para: z.string(),
  copia: z.string(),
  asunto: z.string(),
  /** En una instalación de pruebas, a quién va de verdad. */
  aviso: z.string().nullable(),
});
export type PropuestaCorreo = z.infer<typeof propuestaCorreoSchema>;

export type RechazoCorreo = { error: string; campos: Partial<Record<keyof Correo, string>> };

/** `POST .../aviso-alta`: si se ha puesto en la cola; si no, por qué. */
export const avisoAltaSchema = z.object({ enCola: z.boolean(), aviso: z.string().nullable() });
export type AvisoAlta = z.infer<typeof avisoAltaSchema>;
export const SIN_ACCIONES_NO_HAY_CORREO =
  "No se va a mandar el correo a Calidad al no haber acciones registradas.";
