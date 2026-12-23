import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anadirHito, eliminarHitos } from "./api";

/* «Actuar como» exige X-Confirmar-Actuar: 1 en cada escritura; sin suplantación no se envía. */

type Llamada = { url: string; init: RequestInit };
let llamadas: Llamada[];

beforeEach(() => {
  llamadas = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    llamadas.push({ url, init });
    return new Response(null, { status: 204 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const cabeceras = (l: Llamada | undefined) => (l?.init.headers ?? {}) as Record<string, string>;
const CUERPO = { descripcion: "Entrega", fecha: "2026-05-04", finGarantia: "", importe: null };

describe("anadirHito", () => {
  it("envía el cuerpo por POST y la confirmación solo al actuar como otra persona", async () => {
    await anadirHito(7, CUERPO, true);
    await anadirHito(7, CUERPO, false);
    expect(llamadas.map((l) => [l.url, l.init.method, l.init.body])).toEqual([
      ["/api/expedientes/7/hitos", "POST", JSON.stringify(CUERPO)],
      ["/api/expedientes/7/hitos", "POST", JSON.stringify(CUERPO)],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });
});

describe("eliminarHitos", () => {
  it("borra por el valor exacto (con hora, codificado) y envía la confirmación solo al actuar", async () => {
    await eliminarHitos(7, "2026-09-09T10:30:00", true);
    await eliminarHitos(7, "2026-09-09", false);
    expect(llamadas.map((l) => [l.url, l.init.method])).toEqual([
      ["/api/expedientes/7/hitos/2026-09-09T10%3A30%3A00", "DELETE"],
      ["/api/expedientes/7/hitos/2026-09-09", "DELETE"],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });
});
