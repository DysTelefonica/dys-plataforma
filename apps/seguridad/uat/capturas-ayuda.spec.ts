import { join } from "node:path";
import { expect } from "@playwright/test";
import { EVIDENCIAS, test, testConBase, titulo } from "./ayudas.js";

test(titulo("CA01"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/`);
  await expect(p.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "inicio.webp"),
    animations: "disabled",
  });
});

testConBase(titulo("CA02"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(`${url}/seguridad/buscador`);
  await expect(p.getByRole("heading", { name: "Buscador unificado", level: 1 })).toBeVisible();
  await p.locator("#buscador-tipo").selectOption("13");
  await expect(p.getByText("Oficio de entrada prueba 01")).toBeVisible();
  await p
    .getByRole("button", { name: /Abrir vista rápida del registro 1 de Correspondencia/ })
    .click();
  const panel = p.locator("aside.vista-rapida");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("COR-PRUEBA-001");
  await expect(panel).toContainText("oficio-entrada-01.pdf");
  await p.screenshot({
    path: join(EVIDENCIAS, "buscador.webp"),
    animations: "disabled",
  });
});

test(titulo("CA03"), async ({ page: p, abrir }) => {
  const { url } = await abrir({});
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.route("**/api/registros/13/1", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: 1,
        idTipo: 13,
        tipoNombre: "Correspondencia",
        tipoAlias: "Correspondencia",
        asunto: "Oficio de entrada prueba 01",
        fecha: "2026-02-07",
        etiquetaFecha: "Fecha",
        fechaRegistro: "2026-02-07",
        usuarioRegistra: "Persona Prueba01",
        notas: "Correspondencia sintética de ejemplo para la guía de ayuda.",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
        camposEspecificos: [
          {
            columna: "tipocorrespondenciaacreditacionsistema",
            etiqueta: "Tipo de correspondencia",
            tipo: "lista",
            valor: "Entrada",
          },
          {
            columna: "referenciacorrespondencia",
            etiqueta: "Referencia",
            tipo: "texto",
            valor: "COR-PRUEBA-001",
          },
          {
            columna: "remitentecorrespondencia",
            etiqueta: "Remitente",
            tipo: "texto",
            valor: "Organismo Prueba A",
          },
          {
            columna: "destinatariocorrespondencia",
            etiqueta: "Destinatario",
            tipo: "texto",
            valor: "Seguridad Prueba",
          },
          {
            columna: "soportecorrespondencia",
            etiqueta: "Soporte",
            tipo: "lista",
            valor: "Digital",
          },
        ],
        adjuntos: [
          {
            id: 3,
            nombreLocal: "oficio-entrada-01.pdf",
            nombreAlmacen: "13_00003.pdf",
            fecha: "2026-02-07",
            encriptado: true,
          },
        ],
        relaciones: [
          {
            idTipo: 5,
            tipoAlias: "Buzón TE",
            idRegistro: 1,
            asunto: "Consulta buzón seguridad industrial prueba 01",
            fecha: "2026-01-28",
            direccion: "destino",
          },
        ],
        documentosAyuda: [
          { formulario: "FormCorrespondencia", archivo: "guia-correspondencia-prueba.pdf" },
        ],
        almacenDisponible: true,
      }),
    });
  });
  await p.goto(`${url}/seguridad/registros/13/1`);
  await expect(
    p.getByRole("heading", { name: "#1 · Oficio de entrada prueba 01", level: 1 }),
  ).toBeVisible();
  await p.screenshot({
    path: join(EVIDENCIAS, "ficha.webp"),
    animations: "disabled",
  });
});
