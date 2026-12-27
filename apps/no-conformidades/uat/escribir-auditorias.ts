import { expect, type Page } from "@playwright/test";
import { dia, dialogo, pedir, pestana } from "./edicion.js";

/* Lo que comparten las pruebas que escriben en las auditorías. */

/** En la ventana abierta: la lista de detrás tiene un filtro que también se llama «Tipo». */
export const enVentana = (p: Page, etiqueta: string) =>
  dialogo(p).getByLabel(new RegExp(`^\\s*${etiqueta}\\s*\\*?\\s*$`));
export const fila = (p: Page, nombre: string) => p.getByRole("row", { name: new RegExp(nombre) });
/** Una respuesta de «Sí» o «No»: hay dos preguntas en la página. */
export const respuesta = (p: Page, pregunta: RegExp, valor: "Sí" | "No") =>
  p.getByRole("radiogroup", { name: pregunta }).getByLabel(valor, { exact: true });

/** Una auditoría de ese año, para que cada prueba tenga la suya. Deja la página en la aplicación. */
export async function nuevaAuditoria(
  p: Page,
  url: string,
  anio: number,
  tipo: "Interna" | "Externa" = "Interna",
) {
  await p.goto(`${url}/nc/`);
  const datos = { tipo, fechaInicio: `${anio}-03-02`, fechaFin: `${anio}-03-06` };
  const { id, nombre } = await pedir<{ id: number; nombre: string }>(
    p,
    "POST",
    "",
    datos,
    "auditorias",
  );
  return { id, nombre, datos };
}

/** Una no conformidad completa en esa auditoría. */
export const nuevaNcDe = (p: Page, auditoria: number, cambios = {}) =>
  pedir<{ id: number; numero: string }>(
    p,
    "POST",
    `/${auditoria}/nc`,
    {
      tipo: "NC",
      requiereAccion: "Sí",
      descripcion: "De la UAT de auditorías.",
      causa: "Causa de la UAT.",
      puntoNorma: "Punto de prueba 1",
      responsable: "Persona Prueba03",
      requiereControlEficacia: "Sí",
      fechaPrevistaControlEficacia: dia(30),
      controlEficacia: "Revisar un lote.",
      fechaApertura: dia(-20),
      ...cambios,
    },
    "auditorias",
  );

export async function abrirNc(p: Page, url: string, id: number, en?: string) {
  await p.goto(`${url}/nc/nc-auditoria/${id}`);
  await expect(p.getByRole("tablist")).toBeVisible();
  if (en) await pestana(p, en).click();
}
