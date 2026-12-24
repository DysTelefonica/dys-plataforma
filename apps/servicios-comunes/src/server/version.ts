import { z } from "zod";

export const LIMITE_HEALTHZ_MS = 3000;
export const MAX_BYTES_HEALTHZ = 16 * 1024;

const respuestaSchema = z.object({
  commit: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((c) => !/\p{Cc}/u.test(c)),
});

/** La versión desplegada: devuelve el commit que declara el healthz, o `null` si no hay ninguno fiable. */
export type LeerVersion = (urlHealthz: string) => Promise<string | null>;

/**
 * Lee la versión de un healthz con 3 s de límite en total (conexión y cuerpo), sin seguir redirecciones y
 * leyendo como mucho `MAX_BYTES_HEALTHZ`. Cualquier fallo, estado distinto de 200 o respuesta sin commit
 * da `null`. La dirección sale siempre de la configuración, nunca de una petición.
 */
export const leerVersionHealthz: LeerVersion = async (urlHealthz) => {
  try {
    const res = await fetch(urlHealthz, {
      redirect: "manual",
      signal: AbortSignal.timeout(LIMITE_HEALTHZ_MS),
      headers: { accept: "application/json" },
    });
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel();
      return null;
    }
    const trozos: Uint8Array[] = [];
    let total = 0;
    for await (const trozo of res.body) {
      total += trozo.length;
      if (total > MAX_BYTES_HEALTHZ) {
        await res.body.cancel();
        return null;
      }
      trozos.push(trozo);
    }
    const texto = new TextDecoder().decode(Buffer.concat(trozos));
    const resultado = respuestaSchema.safeParse(JSON.parse(texto));
    return resultado.success ? resultado.data.commit : null;
  } catch {
    return null;
  }
};
