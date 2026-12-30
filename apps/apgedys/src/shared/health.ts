import { z } from "zod";

export const healthSchema = z.object({
  status: z.literal("ok"),
  commit: z.string(),
  despliegue: z.string().optional(),
});

export type Health = z.infer<typeof healthSchema>;
