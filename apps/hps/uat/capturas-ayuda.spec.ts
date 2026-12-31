import { join } from "node:path";
import { expect } from "@playwright/test";
import { EVIDENCIAS, test, titulo } from "./ayudas.js";

test(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/hps/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    animations: "disabled",
  });
});

test(titulo("CA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({ permisos: { EsUsuarioAdministrador: true } });
  await p.route("**/hps/api/consultas/indicadores*", (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        titulo: "Indicadores agregados",
        columnas: [
          { id: "indicador", etiqueta: "Indicador" },
          { id: "valor", etiqueta: "Total" },
        ],
        filas: [
          { indicador: "Usuarios HPS activos", valor: 3 },
          { indicador: "Históricos", valor: 2 },
          { indicador: "Habilitaciones vigentes", valor: 4 },
          { indicador: "Personas con HPS a punto de caducar (9 meses)", valor: 1 },
        ],
      }),
    }),
  );
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/hps/consultas`);
  await expect(p.getByRole("heading", { name: "Consultas", level: 1 })).toBeVisible();
  await expect(p.getByText("Usuarios HPS activos")).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "consultas.webp"),
    animations: "disabled",
  });
});
