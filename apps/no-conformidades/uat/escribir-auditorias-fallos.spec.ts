import { expect } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import { boton, CALIDAD, campo, hecho, pestana, sinDesplazamiento } from "./edicion.js";
import { abrirNc, fila, nuevaAuditoria, nuevaNcDe, respuesta } from "./escribir-auditorias.js";
import { recorrerHastaGrabar } from "./formulario.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

const ACCIONES = "Acciones y tareas";
const CONTROL = "Control de eficacia";
const REQUIERE_ACCIONES = /Requiere acciones correctivas/;
const REQUIERE_CONTROL = /Requiere control de eficacia/;

test(titulo("AE13"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2022);
  const { id } = await nuevaNcDe(p, auditoria);
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 800 });
    await p.goto(`${url}/nc/auditorias`);
    await expect(fila(p, "2022_Interna")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-a-lista`);
    await boton(p, "Editar 2022_Interna").press("Enter");
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-b-ventana`);
    await p.keyboard.press("Escape");
    await expect(boton(p, "Editar 2022_Interna")).toBeFocused();
    await p.goto(`${url}/nc/auditorias/1/documentos`);
    await expect(boton(p, "Añadir documento")).toBeVisible();
    await sinDesplazamiento(p, ancho);
    await captura(p, "AE13", `-${ancho}-c-documentos`);
    await p.goto(`${url}/nc/nc-auditoria/${id}/editar`);
    await expect(p.getByRole("form")).toBeFocused();
    await recorrerHastaGrabar(p);
    await sinDesplazamiento(p, ancho);
    await captura(p.locator("main"), "AE13", `-${ancho}-d-edicion`);
    await abrirNc(p, url, 1);
    for (const nombre of [ACCIONES, CONTROL, "Notas", "Documentos"]) {
      await pestana(p, nombre).click();
      await sinDesplazamiento(p, ancho);
      await captura(p, "AE13", `-${ancho}-e-${nombre.split(" ")[0]}`);
    }
  }

  // Sin respuesta, lo escrito sigue y se puede volver a grabar.
  await p.goto(`${url}/nc/nueva-nc-auditoria?auditoria=${auditoria}`);
  await campo(p, "Tipo").selectOption({ label: "Observación" });
  await campo(p, "Descripción").fill("No se pierde.");
  await campo(p, "Causa raíz y análisis").fill("Causa.");
  await campo(p, "Punto de la norma").selectOption("Punto de prueba 1");
  await campo(p, "Responsable de la implantación").selectOption("Persona Prueba03");
  await respuesta(p, REQUIERE_ACCIONES, "Sí").check();
  await respuesta(p, REQUIERE_CONTROL, "Sí").check();
  await p.route("**/api/auditorias/*/nc", (r) => r.abort());
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText("No ha llegado la respuesta del servidor.");
  await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
  await captura(p, "AE13", "-f-sin-respuesta");
  await p.unroute("**/api/auditorias/*/nc");
  await boton(p, "Grabar").click();
  await expect(hecho(p)).toHaveText("Creada: observación 1 de 2022_Interna");
});
