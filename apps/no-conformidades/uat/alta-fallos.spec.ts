import { expect, type Page, type Request } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import { boton, buscar, campo, dialogo, elegido, resumen } from "./formulario.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

// Los expedientes y las personas son los de la semilla. El código de cada alta se lee de la respuesta.
const CALIDAD = {
  permisos: { EsUsuarioCalidad: true },
  cambios: { sub: "3", nombre: "Persona Prueba03" },
};
const TITULO = "Alta de no conformidad de proyecto";
const UNO = "PRUEBA UNO (EXP-PRUEBA-01)";
const DOS = "PRUEBA DOS (EXP-PRUEBA-02)";
const cabecera = (p: Page) => p.getByRole("heading", { level: 1, name: TITULO });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
const esAlta = (r: Request) => r.method() === "POST" && r.url().endsWith("/api/nc-proyecto");
async function abrirAlta(p: Page, url: string) {
  await p.goto(`${url}/nc/nueva`);
  await expect(cabecera(p)).toBeVisible();
  await expect(campo(p, "Buscar expediente")).toBeVisible();
}
/** Lo obligatorio, con el primer expediente; falta decir si requiere control de eficacia. */
async function rellenar(p: Page, descripcion: string) {
  await buscar(p, "uno");
  await expect(elegido(p)).toContainText(UNO);
  await campo(p, "Descripción").fill(descripcion);
  await campo(p, "Causa raíz y análisis").fill("Causa de la UAT.");
  await campo(p, "Tipología").selectOption("Tipo de prueba 2");
  await campo(p, "Detectado por").selectOption("Proveedor");
  await campo(p, "Entidad responsable").selectOption("Subcontratista");
}

test(titulo("AL03"), async ({ page: p, abrirConBase }) => {
  await abrirAlta(p, (await abrirConBase(CALIDAD)).url);
  let enviadas = 0;
  p.on("request", (r) => {
    if (esAlta(r)) enviadas++;
  });
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("No se ha grabado. Faltan 8 datos:");
  await expect(p.locator(":focus")).toContainText("Faltan 8 datos");
  await expect(resumen(p)).toBeInViewport();
  await captura(p.locator("main"), "AL03", "-a-falta-todo");
  for (const [mensaje, etiqueta] of [
    ["Elija un expediente", "Buscar expediente"],
    ["Escriba la descripción", "Descripción"],
    ["Escriba la causa raíz", "Causa raíz y análisis"],
    ["Elija la tipología", "Tipología"],
    ["Diga quién la ha detectado", "Detectado por"],
    ["Elija la entidad responsable", "Entidad responsable"],
    ["Elija el responsable de Calidad", "Responsable de Calidad"],
  ] as const) {
    await resumen(p).getByRole("link", { name: mensaje }).click();
    await expect(campo(p, etiqueta)).toBeFocused();
    await expect(campo(p, etiqueta)).toHaveAttribute("aria-invalid", "true");
    await expect(campo(p, etiqueta)).toHaveAccessibleDescription(new RegExp(mensaje));
  }
  await resumen(p).getByRole("link", { name: "Diga si requiere control de eficacia" }).click();
  await expect(campo(p, "Sí")).toBeFocused();
  await expect(p.getByRole("radiogroup")).toHaveAccessibleDescription(
    "Diga si requiere control de eficacia",
  );

  await campo(p, "Descripción").fill("Ya está.");
  await expect(campo(p, "Descripción")).not.toHaveAttribute("aria-invalid");
  await expect(resumen(p)).toContainText("Faltan 7 datos");
  await campo(p, "No").check();
  await expect(resumen(p)).toContainText("Faltan 6 datos");
  await rellenar(p, "Ya está.");
  await expect(resumen(p)).toHaveCount(0);
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Falta un dato:");
  await expect(resumen(p)).toContainText(
    "Escriba el motivo de que no requiera control de eficacia",
  );
  expect(enviadas).toBe(0);

  // Lo que solo sabe el servidor se dice igual.
  await campo(p, "Motivo de que no lo requiera").fill("Motivo.");
  await p.route("**/api/nc-proyecto", (r) =>
    r.fulfill({
      status: 400,
      json: {
        error: "Faltan datos o hay alguno que no es válido.",
        campos: { idExpediente: "Este expediente no tiene código. Elija otro" },
      },
    }),
  );
  await boton(p, "Grabar").click();
  await expect(resumen(p)).toContainText("Hay que corregir un dato:");
  await expect(p.locator(":focus")).toContainText("Hay que corregir un dato");
  await expect(campo(p, "Descripción")).toHaveValue("Ya está.");
  await captura(p, "AL03", "-b-del-servidor");
});

test(titulo("AL04"), async ({ page: p, abrirConBase }) => {
  await abrirAlta(p, (await abrirConBase(CALIDAD)).url);
  const seccion = p.getByRole("region", { name: "Expediente" });
  const filas = seccion.locator("tbody tr");
  await buscar(p, "");
  await expect(seccion.getByRole("status")).toHaveText("2 expedientes. Elija uno.");
  await expect(filas).toHaveText([
    /EXP-PRUEBA-02PRUEBA DOSExpediente de prueba 2/,
    /EXP-PRUEBA-01PRUEBA UNOExpediente de prueba 1/,
  ]);
  await captura(p, "AL04", "-a-todos");
  await filas.getByRole("button", { name: `Elegir ${DOS}` }).click();
  await expect(filas).toHaveCount(0);
  await expect(elegido(p)).toBeFocused();
  await expect(elegido(p)).toContainText(DOS);
  await expect(elegido(p)).toContainText("Expediente de prueba 2");
  await expect(elegido(p)).toContainText("Jurídica Prueba A, Jurídica Prueba B");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba04");
  await expect(campo(p, "Jefe de proyecto")).toHaveValue("prueba02");
  await captura(p, "AL04", "-b-elegido");

  // Con un solo resultado por texto, queda elegido; el foco sigue donde se escribe.
  await buscar(p, "uno");
  await expect(elegido(p)).toContainText(UNO);
  await expect(seccion.getByRole("status")).toHaveText(`Expediente elegido: ${UNO}`);
  await expect(campo(p, "Buscar expediente")).toBeFocused();
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba03");
  await campo(p, "Responsable de Calidad").selectOption("Persona Prueba04");
  await expect(campo(p, "Responsable de Calidad")).toHaveValue("Persona Prueba04");

  // Por responsable de Calidad, aunque solo haya uno, se elige a mano.
  await campo(p, "Buscar expediente").fill("");
  await campo(p, "Responsable de Calidad del expediente").selectOption("Persona Prueba04");
  await boton(p, "Buscar").click();
  await expect(seccion.getByRole("status")).toHaveText("1 expediente. Elíjalo.");
  await expect(filas).toHaveText([/PRUEBA DOS/]);
  await captura(p, "AL04", "-c-por-responsable");
  await buscar(p, "nada parecido");
  await expect(seccion.getByRole("status")).toHaveText(
    "Ningún expediente coincide. Pruebe con otra palabra.",
  );
  await p.route("**/api/expedientes?*", (r) => r.abort());
  await buscar(p, "uno");
  await expect(seccion.getByRole("alert")).toContainText(
    "No se han podido buscar los expedientes.",
  );
  await expect(elegido(p)).toContainText(UNO);
});

test(titulo("AL05"), async ({ page: p, abrirConBase }) => {
  // Nadie de la semilla tiene ese identificador, así que no tiene usuario de red.
  await abrirAlta(
    p,
    (await abrirConBase({ ...CALIDAD, cambios: { sub: "99", nombre: "Persona Prueba99" } })).url,
  );
  await rellenar(p, "No se pierde.");
  await campo(p, "No").check();
  await campo(p, "Motivo de que no lo requiera").fill("Tampoco se pierde.");
  const intacto = async () => {
    await expect(cabecera(p)).toBeVisible();
    await expect(elegido(p)).toContainText(UNO);
    await expect(campo(p, "Descripción")).toHaveValue("No se pierde.");
    await expect(campo(p, "Tipología")).toHaveValue("2");
    await expect(campo(p, "Motivo de que no lo requiera")).toHaveValue("Tampoco se pierde.");
    await expect(boton(p, "Grabar")).toBeEnabled();
  };
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toHaveText(
    "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.",
  );
  await expect(p.getByRole("alert")).toBeInViewport();
  await intacto();
  await captura(p, "AL05", "-a-sin-usuario-de-red");

  await p.route("**/api/nc-proyecto", (r) => r.abort());
  await boton(p, "Grabar").click();
  await expect(p.getByRole("alert")).toContainText("No ha llegado la respuesta del servidor.");
  await intacto();
  await captura(p, "AL05", "-b-sin-red");
});

test(titulo("AL10"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  // Desde la búsqueda, para que «Atrás» tenga adónde volver.
  await p.goto(`${url}/nc/proyecto`);
  await menu(p).getByRole("link", { name: "Nueva no conformidad" }).click();
  await expect(campo(p, "Buscar expediente")).toBeVisible();
  await rellenar(p, "Una sola vez.");
  await campo(p, "Sí").check();
  let enviadas = 0;
  let seguir = () => {};
  const espera = new Promise<void>((listo) => {
    seguir = listo;
  });
  await p.route("**/api/nc-proyecto", async (r) => {
    enviadas++;
    await espera;
    await r.continue();
  });
  // Los dos clics seguidos, antes de que la pantalla se vuelva a pintar.
  await boton(p, "Grabar").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(boton(p, "Grabando…")).toBeDisabled();
  await captura(p, "AL10", "-a-grabando");

  // Mientras graba no se sale por ningún lado, ni se dice que se pierde.
  await expect(boton(p, "Cancelar")).toBeDisabled();
  await menu(p).getByRole("link", { name: "Seguimiento" }).first().click();
  await p.goBack();
  await expect(p).toHaveURL(/\/nc\/nueva$/);
  await expect(dialogo(p)).toHaveCount(0);
  await expect(campo(p, "Descripción")).toHaveValue("Una sola vez.");
  seguir();
  await expect(p.getByText(/^Registro correcto de la NC de Proyecto NC\d{4}$/)).toBeVisible();
  expect(enviadas).toBe(1);
  await captura(p, "AL10", "-b-ficha");
});
