import { z } from "zod";

export const healthSchema = z.object({
  status: z.literal("ok"),
  commit: z.string(),
});

export type Health = z.infer<typeof healthSchema>;
