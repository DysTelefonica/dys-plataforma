import { z } from "zod";

export const perfilSchema = z.enum(["Consulta", "Tramitación", "Responsable"]);

export type Perfil = z.infer<typeof perfilSchema>;
