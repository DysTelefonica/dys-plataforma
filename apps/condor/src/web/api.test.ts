import { afterEach, expect, it, vi } from "vitest";
import { ErrorApi, fetchDocumento } from "./api";

afterEach(() => vi.unstubAllGlobals());
const contestar = (cuerpo: string, init: ResponseInit) =>
  vi.stubGlobal("fetch", async () => new Response(cuerpo, init));

it("un documento llega con el nombre que le da el servidor", async () => {
  const disposicion =
    "attachment; filename*=UTF-8''Informe%20a%C3%B1o%3B%20%27v1%27%20%281%29%2050%25.pdf";
  contestar("datos", { headers: { "Content-Disposition": disposicion } });
  const { blob, nombre } = await fetchDocumento("/api/peticiones/1/documento");
  expect([await blob.text(), nombre]).toEqual(["datos", "Informe año; 'v1' (1) 50%.pdf"]);
});

it("un Excel llega con el nombre que le da el servidor, que va entre comillas", async () => {
  const disposicion = 'attachment; filename="solicitudes-condor-20270101.xlsx"';
  contestar("datos", { headers: { "Content-Disposition": disposicion } });
  const { blob, nombre } = await fetchDocumento("/api/solicitudes/exportar.xlsx");
  expect([await blob.text(), nombre]).toEqual(["datos", "solicitudes-condor-20270101.xlsx"]);
});

it("un error, o una página que no es un documento, no da ningún fichero", async () => {
  contestar('{"error":"No está."}', { status: 404 });
  const error = await fetchDocumento("/x").catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ErrorApi);
  expect(error).toMatchObject({ estado: 404, texto: "No está." });
  contestar("<h1>Lanzadera</h1>", { status: 200 });
  await expect(fetchDocumento("/x")).rejects.toThrow();
});
