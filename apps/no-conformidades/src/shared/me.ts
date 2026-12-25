import { z } from "zod";

/** `GET /api/me`: la persona que ha entrado. */
export const meSchema = z.object({ nombre: z.string() });

export type Me = z.infer<typeof meSchema>;
