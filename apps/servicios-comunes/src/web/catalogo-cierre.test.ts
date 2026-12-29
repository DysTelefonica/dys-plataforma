import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { inventado } from "../../tests/catalogo-inventado";
import { Catalogo } from "./catalogo";

const dobles = vi.hoisted(() => ({
  escribir: vi.fn(),
  terminar: vi.fn(),
  cancelada: Symbol("cancelada"),
  mutacion: undefined as undefined | ((valor: boolean) => Promise<unknown>),
  datos: {} as object,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: dobles.datos }),
  useMutation: (opciones: { mutationFn: (valor: boolean) => Promise<unknown> }) => {
    dobles.mutacion = opciones.mutationFn;
    return { mutate: vi.fn(), isPending: false };
  },
}));
vi.mock("./cliente", () => ({ api: { terminarCatalogo: dobles.terminar } }));
vi.mock("./contexto", () => ({
  CANCELADA: dobles.cancelada,
  Proveedor: ({ children }: { children: ReactNode }) => children,
  useContexto: () => ({ escribir: dobles.escribir }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  dobles.mutacion = undefined;
  dobles.datos = { ...inventado("alfa"), respuestas: {}, terminado: false };
});

function pintar() {
  renderToString(
    createElement(Catalogo, {
      clave: "alfa",
      me: {
        id: "101",
        name: "Persona Prueba01",
        adminGeneral: false,
        permisosPorAplicacion: {},
        datosReales: false,
        aplicaciones: [],
        impersonation: { actor: "Persona Prueba09", mode: "actuar" },
      },
    }),
  );
}

it("terminar espera la confirmación de la escritura", async () => {
  let confirmar: ((valor: unknown) => void) | undefined;
  dobles.escribir.mockImplementation(
    (_descripcion, accion) =>
      new Promise((resolver) => {
        confirmar = async () => resolver(await accion({ confirmarActuar: true }));
      }),
  );
  dobles.terminar.mockResolvedValue({ terminado: true });
  pintar();
  const pendiente = dobles.mutacion?.(true);
  expect(dobles.escribir).toHaveBeenCalledWith(
    "Marcar el cuestionario como terminado",
    expect.any(Function),
  );
  expect(dobles.terminar).not.toHaveBeenCalled();
  confirmar?.(true);
  await pendiente;
  expect(dobles.terminar).toHaveBeenCalledWith("alfa", true, { confirmarActuar: true });
});

it("cancelar no envía el cambio del cuestionario", async () => {
  dobles.escribir.mockResolvedValue(dobles.cancelada);
  pintar();
  expect(await dobles.mutacion?.(false)).toBe(dobles.cancelada);
  expect(dobles.terminar).not.toHaveBeenCalled();
});
