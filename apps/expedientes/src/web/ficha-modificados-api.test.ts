import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anadirModificado, editarModificado, eliminarModificado } from "./api";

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
const CUERPO = { numero: "3", descripcion: "Plazo", firma: "2026-05-04", fin: "" };

describe("anadirModificado y editarModificado", () => {
  it("envían el cuerpo por POST y PUT, y la confirmación solo al actuar como otra persona", async () => {
    await anadirModificado(7, CUERPO, true);
    await editarModificado(7, 12, CUERPO, false);
    expect(llamadas.map((l) => [l.url, l.init.method, l.init.body])).toEqual([
      ["/api/expedientes/7/modificados", "POST", JSON.stringify(CUERPO)],
      ["/api/expedientes/7/modificados/12", "PUT", JSON.stringify(CUERPO)],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });
});

describe("eliminarModificado", () => {
  it("borra por id y envía la confirmación solo al actuar", async () => {
    await eliminarModificado(7, 12, true);
    await eliminarModificado(7, 13, false);
    expect(llamadas.map((l) => [l.url, l.init.method])).toEqual([
      ["/api/expedientes/7/modificados/12", "DELETE"],
      ["/api/expedientes/7/modificados/13", "DELETE"],
    ]);
    expect(cabeceras(llamadas[0])["X-Confirmar-Actuar"]).toBe("1");
    expect(cabeceras(llamadas[1])["X-Confirmar-Actuar"]).toBeUndefined();
  });
});
