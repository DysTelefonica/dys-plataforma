import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ContadorPendientes } from "./ContadorPendientes";

const CLAVE = ["solicitudes", "/api/solicitudes?porPagina=1&soloPendientes=true"];

const con = (total?: number) => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (total !== undefined) cliente.setQueryData(CLAVE, { filas: [], total });
  return cliente;
};
const pintar = (client: QueryClient) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(ContadorPendientes)),
  );
const texto = (client: QueryClient) => pintar(client).replace(/<[^>]+>/g, "");

it.each([
  [1, " 1"],
  [4, " 4"],
  [12_345, " 12.345"],
])("con %i pendientes enseña solo el número, igual en singular y en plural", (total, esperado) => {
  expect(texto(con(total))).toBe(esperado);
});

it("con cero, como el Access, y mientras carga no enseña nada", () => {
  expect(pintar(con(0))).toBe("");
  expect(pintar(con())).toBe("");
});

it("si no se puede actualizar quita el número anterior", async () => {
  const cliente = con(4);
  await expect(
    cliente.fetchQuery({ queryKey: CLAVE, queryFn: () => Promise.reject(new Error("502")) }),
  ).rejects.toThrow("502");
  expect(pintar(cliente)).toBe("");
});
