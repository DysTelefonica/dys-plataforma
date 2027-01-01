import type { Locator, Page } from "@playwright/test";
import { abrirBusqueda, expect, foto, iniciarSesion, test, titulo } from "./ayudas";

const total = async (page: Page) => {
  const txt = (await page.locator(".bq-tally .bq-tot b").textContent()) ?? "";
  return Number(txt.replace(/\./g, "").trim());
};

const grupo = (page: Page, leyenda: string) =>
  page.locator("fieldset.bq-grupo").filter({ has: page.locator("legend", { hasText: leyenda }) });

test(titulo("BU05"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await expect(page.getByLabel("Ámbito")).toHaveValue("DEFENSA");
  // «Post AGEDO» solo lo ve la persona administradora: aquí siempre se busca entre los posteriores.
  await expect(grupo(page, "Post-AGEDO")).toHaveCount(0);
  const inicial = await total(page);
  expect(inicial).toBeGreaterThan(0);
  expect(inicial).toBeLessThan(150);
  await foto(page, "BU05", "criterios-iniciales");

  await page.getByRole("button", { name: "Quitar todos" }).click();
  await expect(page.getByLabel("Ámbito")).toHaveValue("");
  await expect.poll(async () => await total(page)).toBeGreaterThan(inicial);
  expect(await total(page)).toBeLessThan(150);
  await foto(page, "BU05", "quitar-todos");

  await page.getByRole("button", { name: "Restablecer criterios" }).click();
  await expect(page.getByLabel("Ámbito")).toHaveValue("DEFENSA");
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText(String(inicial));
  await foto(page, "BU05", "restablecer-criterios");
});

test(titulo("BU06"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  const kw = page.getByLabel("Palabra clave");
  await kw.fill("municion artilleria armada");
  await kw.press("Enter");
  await expect(page).toHaveURL(/q=municion/);
  await expect.poll(async () => await page.locator(".bq-lc-am tbody tr").count()).toBeLessThan(10);
  await expect(page.locator(".bq-lc-am tbody")).toContainText("EXP-2026-0038");
  const filasAm = await page.locator(".bq-lc-am tbody tr").count();
  expect(filasAm).toBeGreaterThanOrEqual(1);
  await foto(page, "BU06", "varias-palabras-sin-tildes");

  await kw.fill("EXP-2025-0004");
  await kw.press("Enter");
  await expect(page.locator(".bq-lc-am tbody tr")).toHaveCount(1);
  await expect(page.locator(".bq-lc-am tbody tr")).toContainText("EXP-2025-0004");
  await foto(page, "BU06", "busqueda-por-codigo");
});

test(titulo("BU07"), async ({ page }) => {
  await iniciarSesion(page, "admin");
  await abrirBusqueda(page);
  await expect(grupo(page, "Post-AGEDO").getByLabel("Sólo", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Quitar todos" }).click();
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText("150");

  // Identificación: IDExp exacto
  await page.getByLabel("IDExp").selectOption("38");
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText("1");
  await expect(page.locator(".bq-lc-am tbody tr")).toContainText("EXP-2026-0038");
  await foto(page, "BU07", "filtro-idexp");
  await page.getByLabel("IDExp").selectOption("");
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText("150");

  // Estado + PECAL + Seguridad. «Cerrado» y no «Ejecución»: el estado se calcula con la fecha de hoy y los
  // contratos en ejecución de la semilla acaban venciendo; los cerrados siguen cerrados.
  await page.getByLabel("Estado").selectOption("Cerrado");
  await expect.poll(async () => await total(page)).toBeLessThan(150);
  const soloCerrados = await total(page);
  expect(soloCerrados).toBeGreaterThan(0);

  await grupo(page, "PECAL").getByLabel("Con PECAL", { exact: true }).click();
  await expect.poll(async () => await total(page)).toBeLessThanOrEqual(soloCerrados);
  const conPecal = await total(page);
  expect(conPecal).toBeGreaterThan(0);

  const primeraSeguridad = await grupo(page, "Seguridad")
    .locator("input[type='radio']")
    .first()
    .getAttribute("value");
  expect(primeraSeguridad).toBeTruthy();
  await grupo(page, "Seguridad").locator("input[type='radio']").first().click();
  await expect.poll(async () => await total(page)).toBeLessThanOrEqual(conPecal);
  await foto(page, "BU07", "filtros-clasificacion");

  // Contratista y Post-AGEDO = No
  await page.getByRole("button", { name: "Quitar todos" }).click();
  const primerContratista = await page
    .getByLabel("Contratista")
    .locator("option:not([value=''])")
    .first()
    .getAttribute("value");
  expect(primerContratista).toBeTruthy();
  await page.getByLabel("Contratista").selectOption(primerContratista as string);
  await grupo(page, "Post-AGEDO").getByLabel("No", { exact: true }).click();
  await expect.poll(async () => await total(page)).toBeLessThan(150);
  await foto(page, "BU07", "filtros-empresa-y-postagedo");
});

test(titulo("BU08"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  const todos = await total(page);

  await grupo(page, "Enlazado a E2E").getByLabel("Sí", { exact: true }).click();
  await expect(page).toHaveURL(/e2e=si/);
  await expect(page.locator(".bq-lc-am tbody tr")).toHaveCount(1);
  await expect(page.locator(".bq-lc-am tbody")).toContainText("EXP-2024-0134");
  const si = await total(page);
  expect(si).toBe(1);
  await foto(page, "BU08", "e2e-si");

  await grupo(page, "Enlazado a E2E").getByLabel("No", { exact: true }).click();
  await expect(page).toHaveURL(/e2e=no/);
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText(String(todos - si));
  await expect(page.locator(".bq-lc-am tbody")).not.toContainText("EXP-2024-0134");
  const no = await total(page);
  expect(si + no).toBe(todos);
  await foto(page, "BU08", "e2e-no");

  await grupo(page, "Enlazado a E2E").getByLabel("Todos", { exact: true }).click();
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText(String(todos));
});

/** Pulsa dos controles seguidos, sin dar tiempo a que la pantalla se repinte entre uno y otro. */
async function pulsarALaVez(page: Page, uno: Locator, otro: Locator) {
  const controles = await Promise.all([uno.elementHandle(), otro.elementHandle()]);
  await page.evaluate((lista) => {
    for (const control of lista) (control as HTMLElement).click();
  }, controles);
}

/** Espera la respuesta de la búsqueda que lleva todos los trozos indicados en su dirección. */
const respuestaDeBusqueda = (page: Page, ...trozos: string[]) =>
  page.waitForResponse(
    (r) => r.url().includes("/api/busqueda?") && trozos.every((t) => r.url().includes(t)),
  );

/**
 * Lee el total cuando la lista ya se ha refrescado con la respuesta de la búsqueda: el contador
 * conserva el resultado anterior mientras llega el nuevo, así que se espera a que muestre los
 * resultados de esa respuesta antes de leerlo.
 */
async function totalTrasRespuesta(
  page: Page,
  respuesta: Awaited<ReturnType<typeof respuestaDeBusqueda>>,
) {
  const { nodos } = (await respuesta.json()) as { nodos: Array<{ coincide: boolean }> };
  const coincidentes = nodos.filter((n) => n.coincide).length;
  await expect(page.locator(".bq-tally .bq-tot b")).toHaveText(String(coincidentes));
  return total(page);
}

test(titulo("BU09"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  await page.getByLabel("Estado").selectOption("Cerrado");
  await grupo(page, "PECAL").getByLabel("Con PECAL", { exact: true }).click();
  const kw = page.getByLabel("Palabra clave");
  await kw.fill("EXP-2024");
  const buscada = respuestaDeBusqueda(page, "q=EXP-2024", "pecal=con", "estado=Cerrado");
  await kw.press("Enter");

  await expect(page).toHaveURL(/estado=Cerrado/);
  await expect(page).toHaveURL(/pecal=con/);
  await expect(page).toHaveURL(/q=EXP-2024/);
  const antes = await totalTrasRespuesta(page, await buscada);
  expect(antes).toBeGreaterThan(0);
  await foto(page, "BU09", "antes-de-recargar");

  const recargada = respuestaDeBusqueda(page, "q=EXP-2024", "pecal=con", "estado=Cerrado");
  await page.reload();
  await expect(page.locator(".bq-trio")).toBeVisible();
  await expect(page.getByLabel("Estado")).toHaveValue("Cerrado");
  await expect(grupo(page, "PECAL").getByLabel("Con PECAL", { exact: true })).toBeChecked();
  await expect(page.getByLabel("Palabra clave")).toHaveValue("EXP-2024");
  expect(await totalTrasRespuesta(page, await recargada)).toBe(antes);
  await foto(page, "BU09", "despues-de-recargar");

  // Dos criterios cambiados antes de que la pantalla se repinte: ninguno deshace al otro, en las tres pantallas.
  await pulsarALaVez(
    page,
    grupo(page, "PECAL").getByLabel("Todos", { exact: true }),
    grupo(page, "Enlazado a E2E").getByLabel("No", { exact: true }),
  );
  await expect(page).toHaveURL(/e2e=no/);
  await expect(page).not.toHaveURL(/pecal=/);
  await expect(grupo(page, "PECAL").getByLabel("Todos", { exact: true })).toBeChecked();

  await page.goto("/bandeja?adjudicado=S%C3%AD&estado=Oferta");
  const quitar = page.getByRole("list", { name: "Filtros aplicados" }).locator("button.chip-x");
  await expect(quitar).toHaveCount(2);
  await pulsarALaVez(page, quitar.nth(0), quitar.nth(1));
  await expect(quitar).toHaveCount(0);

  await page.goto("/expedientes/tecnico?estado=Oferta&q=UAT");
  const verTodos = (criterio: string) =>
    page.getByRole("button", { name: `Ver Todos: ${criterio}`, exact: true });
  await expect(verTodos("Palabra clave")).toBeEnabled();
  await expect(verTodos("Estado")).toBeEnabled();
  await pulsarALaVez(page, verTodos("Estado"), verTodos("Palabra clave"));
  await expect(verTodos("Palabra clave")).toBeDisabled();
  await expect(verTodos("Estado")).toBeDisabled();
});

test(titulo("BU10"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);

  const toggle = page.getByRole("button", { name: "Criterios de búsqueda" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#bq-cpb")).toBeHidden();
  await expect(page.locator(".bq-resumen")).toHaveText("Ámbito DEFENSA");
  await foto(page, "BU10", "panel-plegado-con-resumen");

  await page.getByRole("button", { name: "Quitar todos" }).click();
  await expect(page.locator(".bq-resumen")).toHaveText(
    "Sin criterios: se muestran todos los expedientes posteriores a AGEDO",
  );
  await foto(page, "BU10", "panel-plegado-sin-criterios");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#bq-cpb")).toBeVisible();
  await expect(page.locator(".bq-resumen")).toHaveText("");
});

/** Selecciona la primera opción con resultados de un desplegable de criterios, verifica el filtrado y lo limpia. */
async function probarFiltroDesplegable(
  page: Page,
  idCaso: string,
  etiqueta: string,
  paramUrl: string,
  slug: string,
) {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  const inicial = await total(page);
  expect(inicial).toBeGreaterThan(1);

  const selector = page.getByLabel(etiqueta);
  await expect
    .poll(async () => await selector.locator("option:not([value=''])").count())
    .toBeGreaterThan(0);
  const opciones = await selector
    .locator("option:not([value=''])")
    .evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value).filter(Boolean));
  expect(opciones.length).toBeGreaterThan(0);

  let valorElegido: string | null = null;
  let filtrados = 0;
  for (const valor of opciones) {
    const buscada = respuestaDeBusqueda(page, `${paramUrl}=`);
    await selector.selectOption(valor);
    await expect.poll(() => new URL(page.url()).searchParams.get(paramUrl)).toBe(valor);
    filtrados = await totalTrasRespuesta(page, await buscada);
    if (filtrados > 0 && filtrados < inicial) {
      valorElegido = valor;
      break;
    }
  }
  expect(valorElegido).toBeTruthy();
  expect(filtrados).toBeGreaterThan(0);
  expect(filtrados).toBeLessThan(inicial);
  await foto(page, idCaso, slug);

  const restaurada = page.waitForResponse(
    (r) => r.url().includes("/api/busqueda?") && !r.url().includes(`${paramUrl}=`),
  );
  await selector.selectOption("");
  await expect.poll(() => new URL(page.url()).searchParams.get(paramUrl)).toBeNull();
  expect(await totalTrasRespuesta(page, await restaurada)).toBe(inicial);
}

test(titulo("BU35"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  const inicial = await total(page);
  expect(inicial).toBeGreaterThan(1);

  const selector = page.getByLabel("Nº Exp");
  await expect(selector.locator('option[value="EXP-2026-0038"]')).toHaveCount(1);

  const buscada = respuestaDeBusqueda(page, "codigo=EXP-2026-0038");
  await selector.selectOption("EXP-2026-0038");
  await expect.poll(() => new URL(page.url()).searchParams.get("codigo")).toBe("EXP-2026-0038");
  expect(await totalTrasRespuesta(page, await buscada)).toBe(1);
  await expect(page.locator(".bq-lc-am tbody tr")).toHaveCount(1);
  await expect(page.locator(".bq-lc-am tbody")).toContainText("EXP-2026-0038");
  await expect(page.locator(".bq-lc-am tbody")).not.toContainText("EXP-2025-0004");
  await foto(page, "BU35", "filtro-codigo");

  const restaurada = page.waitForResponse(
    (r) => r.url().includes("/api/busqueda?") && !r.url().includes("codigo="),
  );
  await selector.selectOption("");
  await expect.poll(() => new URL(page.url()).searchParams.get("codigo")).toBeNull();
  expect(await totalTrasRespuesta(page, await restaurada)).toBe(inicial);
  await expect(page.locator(".bq-lc-am tbody")).toContainText("EXP-2025-0004");
});

test(titulo("BU36"), async ({ page }) => {
  await probarFiltroDesplegable(page, "BU36", "Comercial", "comercial", "filtro-comercial");
});

test(titulo("BU37"), async ({ page }) => {
  await probarFiltroDesplegable(page, "BU37", "Jefe de proyecto", "jp", "filtro-jp");
});

test(titulo("BU38"), async ({ page }) => {
  await probarFiltroDesplegable(page, "BU38", "RAC", "rac", "filtro-rac");
});

test(titulo("BU39"), async ({ page }) => {
  await probarFiltroDesplegable(page, "BU39", "Calidad", "calidad", "filtro-calidad");
});

test(titulo("BU40"), async ({ page }) => {
  await probarFiltroDesplegable(page, "BU40", "Técnico de seguridad", "tecnico", "filtro-tecnico");
});

test(titulo("BU42"), async ({ page }) => {
  await iniciarSesion(page, "tramitadora");
  await abrirBusqueda(page);
  const filas = page.locator(".bq-lc-am tbody tr");

  // Se encuentra por el estado calculado (Perdido) y la columna enseña el guardado (Oferta).
  await page.getByLabel("Estado").selectOption("Perdido");
  const perdidos = respuestaDeBusqueda(page, "q=EXP-2026-0061", "estado=Perdido");
  const kw = page.getByLabel("Palabra clave");
  await kw.fill("EXP-2026-0061");
  await kw.press("Enter");
  expect(await totalTrasRespuesta(page, await perdidos)).toBe(1);
  await expect(filas).toHaveCount(1);
  await expect(filas).toContainText("EXP-2026-0061");
  await expect(filas).toContainText("Oferta");
  await foto(page, "BU42", "encontrado-por-el-estado-calculado");

  // Por el guardado no se encuentra.
  const ofertas = respuestaDeBusqueda(page, "q=EXP-2026-0061", "estado=Oferta");
  await page.getByLabel("Estado").selectOption("Oferta");
  expect(await totalTrasRespuesta(page, await ofertas)).toBe(0);
  await expect(page.locator(".bq-lc-am")).not.toContainText("EXP-2026-0061");
  await foto(page, "BU42", "no-se-encuentra-por-el-guardado");
});
