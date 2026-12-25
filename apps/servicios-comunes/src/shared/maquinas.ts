import { z } from "zod";

/*
 * Contrato de la entrada de máquinas, compartido por el servidor y por la línea de órdenes de las IA.
 * Los alcances son tres y se conceden solo desde la línea de órdenes del operador del servidor.
 */

/** En el orden canónico: es el del campo `scope` del token y el que se guarda en la base. */
export const ALCANCES = ["leer", "actualizar", "administrar"] as const;
export const alcanceSchema = z.enum(ALCANCES);
export type Alcance = z.infer<typeof alcanceSchema>;

export const RUTA_TOKEN = "/api/token";
export const RUTA_YO_MAQUINA = "/api/yo-maquina";
export const TOKEN_SEGUNDOS = 900;
/** Cuerpo de `POST /api/token`. */
export const tokenPeticionSchema = z.object({
  client_id: z.string().min(1).max(100),
  client_secret: z.string().min(1).max(200),
});

export type TokenRespuesta = { access_token: string; token_type: "Bearer"; expires_in: number };

/** `GET /api/yo-maquina`: quién es el cliente y qué puede hacer. Nunca lleva el hash ni el secreto. */
export type YoMaquina = {
  clientId: string;
  nombre: string;
  alcances: Alcance[];
  /** Cuándo caduca su secreto (ISO 8601). */
  secretoCaducaEn: string;
  aplicaciones: { clave: string; nombre: string; repositorio: string }[];
};
