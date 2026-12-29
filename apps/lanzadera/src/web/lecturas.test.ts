import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../shared/auth";
import { alVolverAtras, consultaDeLectura } from "./lecturas";

/*
 * El número de No Conformidades es distinto para cada persona: ninguno de una debe verlo otra. Aquí se prueba con
 * dos personas con dos números, sobre las mismas consultas que usa la página.
 */
const NC = { clave: "nc", ruta: "/nc/api/resumen", etiqueta: "pendientes" };
const ANA = 1;
const BERTA = 2;
/** Lo que contesta la aplicación según la persona de la sesión del navegador en ese momento. */
const NUMEROS: Record<number, number> = { [ANA]: 5, [BERTA]: 9 };

let sesion = ANA;
const preguntas = vi.fn();
const fetchFalso = async (url: string) => {
  preguntas(url, sesion);
  return Response.json({
    pendientes: NUMEROS[sesion],
    urgentes: 1,
    detalle: `Detalle de ${sesion}`,
  });
};
vi.stubGlobal("fetch", fetchFalso);
afterEach(() => {
  sesion = ANA;
  preguntas.mockClear();
});

const observar = (cliente: QueryClient, persona: number) => {
  const o = new QueryObserver(cliente, consultaDeLectura(persona, NC));
  return { o, baja: o.subscribe(() => undefined) };
};
const leido = async (cliente: QueryClient, persona: number) => {
  const { o, baja } = observar(cliente, persona);
  await vi.waitFor(() => expect(o.getCurrentResult().isSuccess).toBe(true));
  return { numero: o.getCurrentResult().data?.pendientes, baja };
};
const tras = () => new Promise((r) => setTimeout(r, 5));

describe("el número de cada persona", () => {
  it("la clave lleva a la persona vista: dos personas, dos claves", () => {
    expect(consultaDeLectura(ANA, NC).queryKey).not.toEqual(consultaDeLectura(BERTA, NC).queryKey);
  });

  it("al pasar de una persona a otra, la segunda no ve ni un instante el número de la primera", async () => {
    const cliente = new QueryClient();
    const ana = await leido(cliente, ANA);
    expect(ana.numero).toBe(5);

    // «Ver como» Berta, o entra Berta: otra clave, sin dato hasta que contesta la aplicación.
    sesion = BERTA;
    const { o, baja } = observar(cliente, BERTA);
    expect(o.getCurrentResult().data).toBeUndefined();
    await vi.waitFor(() => expect(o.getCurrentResult().data?.pendientes).toBe(9));
    expect(cliente.getQueryData(consultaDeLectura(ANA, NC).queryKey)).toEqual(
      expect.objectContaining({ pendientes: 5 }),
    );
    baja();
    ana.baja();
  });

  it("al salir de «Ver como» y volver a la propia, vuelve a preguntar y no guarda lo de la otra", async () => {
    const cliente = new QueryClient();
    const ana = await leido(cliente, ANA);
    sesion = BERTA;
    ana.baja();
    const berta = await leido(cliente, BERTA);
    expect(berta.numero).toBe(9);
    berta.baja();
    await tras();
    // Nada de ninguna de las dos queda en la memoria al dejar de mirarlas.
    expect(cliente.getQueryCache().getAll()).toEqual([]);

    sesion = ANA;
    const { o } = observar(cliente, ANA);
    expect(o.getCurrentResult().data).toBeUndefined();
    await vi.waitFor(() => expect(o.getCurrentResult().data?.pendientes).toBe(5));
    expect(preguntas).toHaveBeenCalledTimes(3);
  });

  it("cada vez que se abre el inicio se pregunta de nuevo, aunque haya dato", async () => {
    const cliente = new QueryClient();
    const uno = await leido(cliente, ANA);
    // El marco (menú) sigue mirando la consulta mientras el inicio se monta de nuevo.
    const otro = await leido(cliente, ANA);
    await vi.waitFor(() => expect(preguntas.mock.calls.length).toBeGreaterThanOrEqual(2));
    uno.baja();
    otro.baja();
  });
});

describe("al volver con «Atrás» a una página guardada", () => {
  const persona = (id: number, suplantacion: Me["suplantacion"] = null) =>
    ({ usuario: { id }, suplantacion }) as Me;
  const ver = (sujeto: number, modo: "ver" | "actuar" = "ver") =>
    persona(sujeto, {
      actor: { id: 99, nombre: "Persona Prueba99" },
      sujeto: { id: sujeto, nombre: "x" },
      motivo: "m",
      finPrevisto: "2030-01-01T00:00:00.000Z",
      modo,
    });
  const volver = async (pagina: Me, ahora: Me | null) => {
    const releer = vi.fn();
    const recargar = vi.fn();
    await alVolverAtras(pagina, async () => ahora, releer, recargar);
    return { releer: releer.mock.calls.length, recargar: recargar.mock.calls.length };
  };

  it("la misma persona: se lee de nuevo y no se recarga", async () => {
    expect(await volver(persona(ANA), persona(ANA))).toEqual({ releer: 1, recargar: 0 });
  });

  it("la misma persona vista, aunque pase de «Ver como» a «Actuar como»: se lee de nuevo", async () => {
    expect(await volver(ver(BERTA, "ver"), ver(BERTA, "actuar"))).toEqual({
      releer: 1,
      recargar: 0,
    });
  });

  it.each([
    ["otra persona ha entrado", persona(ANA), persona(BERTA)],
    ["se empezó a ver a otra persona", persona(ANA), ver(BERTA)],
    ["se terminó de ver a otra persona", ver(BERTA), persona(ANA)],
    ["otra persona vista", ver(BERTA), ver(3)],
    ["la sesión ha caducado", persona(ANA), null],
  ])("%s: se recarga y no se lee con la identidad de la página", async (_caso, pagina, ahora) => {
    expect(await volver(pagina, ahora)).toEqual({ releer: 0, recargar: 1 });
  });

  it("si no se puede saber quién es, no se lee ni se recarga", async () => {
    const releer = vi.fn();
    const recargar = vi.fn();
    await alVolverAtras(
      persona(ANA),
      async () => {
        throw new Error("sin red");
      },
      releer,
      recargar,
    );
    expect([releer.mock.calls.length, recargar.mock.calls.length]).toEqual([0, 0]);
  });
});
