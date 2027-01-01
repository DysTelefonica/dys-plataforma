import { afterEach, describe, expect, it, vi } from "vitest";
import { PLAZO_PETICION_MS, SUBIDA_AGOTADA } from "../shared/fase3";
import { ErrorApi, subirAdjunto } from "./api";

const SIN_CONFIRMAR =
  "No se ha recibido respuesta del servidor y no se sabe si el archivo se ha guardado. Recargue la ficha y, si no aparece, inténtelo de nuevo.";
const TARDE_SIN_CONFIRMAR =
  "La subida ha tardado demasiado y el servidor no ha confirmado que el archivo se haya guardado. Recargue la ficha y, si no aparece, inténtelo de nuevo con una conexión más rápida o con un archivo más pequeño.";

const html = (estado: number) => () => new Response("<h1>error</h1>", { status: estado });
const cortada = () => {
  throw new TypeError("Failed to fetch");
};

describe("what an upload that fails tells the person", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each<[string, () => Response, number, string]>([
    ["a 408 without JSON", html(408), 0, SUBIDA_AGOTADA],
    ["a 502 of the gateway", html(502), 0, SIN_CONFIRMAR],
    ["a 502 of the gateway after the deadline", html(502), PLAZO_PETICION_MS, TARDE_SIN_CONFIRMAR],
    ["a cut connection", cortada, PLAZO_PETICION_MS - 1, SIN_CONFIRMAR],
    ["a cut connection after the deadline", cortada, PLAZO_PETICION_MS, TARDE_SIN_CONFIRMAR],
    [
      "an answer of the server, however late",
      () => Response.json({ error: "Texto del servidor." }, { status: 502 }),
      PLAZO_PETICION_MS,
      "Texto del servidor.",
    ],
  ])("%s", async (_caso, responder, tarda, texto) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => {
      vi.advanceTimersByTime(tarda);
      return responder();
    });
    const error = await subirAdjunto(11, 2, new File(["x"], "prueba.pdf")).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorApi);
    expect(error.texto).toBe(texto);
  });
});
