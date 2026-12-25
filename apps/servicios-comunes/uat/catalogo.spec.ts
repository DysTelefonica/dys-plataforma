import { type Browser, expect, type Page, test } from "@playwright/test";
import { captura, consulta, entrar } from "./ayudas.js";
import { CASOS } from "./casos.js";

const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};
const tarjeta = (p: Page, id: string) => p.locator(`#u-${id}`);
const elegir = (p: Page, id: string, decision: string) =>
  tarjeta(p, id).getByText(decision, { exact: true }).first().click();
const respuestas = (persona: string) =>
  consulta(
    `select funcion_id || '|' || coalesce(decision, '-') || '|' || comentario from desarrollo.catalogo_respuestas where usuario_id = '${persona}' order by 1`,
  ).split(/\r?\n/);

caso("UAT-21", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await expect(p.getByRole("heading", { level: 1 })).toContainText("Expedientes");
  await elegir(p, "EXP-008", "Se queda");
  await expect(tarjeta(p, "EXP-008").getByRole("status")).toHaveText("Guardado");
  await tarjeta(p, "EXP-014").getByLabel("Comentario").fill("Lo uso a diario.");
  await expect(tarjeta(p, "EXP-014").getByRole("status")).toHaveText("Guardado");
  await captura(p, "UAT-21");
  await p.reload();
  await expect(tarjeta(p, "EXP-008").getByRole("radio", { name: "Se queda" })).toBeChecked();
  await expect(tarjeta(p, "EXP-014").getByLabel("Comentario")).toHaveValue("Lo uso a diario.");
  expect(respuestas("4")).toEqual(["EXP-008|queda|", "EXP-014|-|Lo uso a diario."]);
});

caso("UAT-22", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await tarjeta(p, "EXP-016").getByLabel("Comentario").pressSequentially("A medias");
  await p.goto("about:blank");
  await expect.poll(() => respuestas("4")).toContain("EXP-016|-|A medias");
});

caso("UAT-23", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo/expedientes");
  await expect(p.getByText("Ha respondido 1 de 143 funciones")).toBeVisible();
  await p.getByLabel("Mostrar").selectOption("queda");
  await expect(p.getByText("Se muestran 1 de 143 funciones.")).toBeVisible();
  await expect(p.getByRole("article")).toHaveCount(1);
  await p.getByLabel("Mostrar").selectOption("todas");
  await p.getByLabel("Buscar texto").fill("exp-018");
  await expect(p.getByRole("article")).toHaveCount(1);
  await captura(p, "UAT-23");
  await p.getByLabel("Buscar texto").fill("nada que coincida");
  await expect(p.getByText("Ninguna función coincide con el filtro elegido.")).toBeVisible();
});

caso("UAT-24", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  const antes = respuestas("4");
  const marcada = () =>
    consulta(
      "select terminado_en is not null from desarrollo.catalogo_participantes where usuario_id = '4'",
    );
  await p.getByRole("button", { name: "He terminado" }).click();
  await expect(p.getByText("Ha marcado el cuestionario como terminado")).toBeVisible();
  expect(marcada()).toBe("t");
  await captura(p, "UAT-24");
  await p.getByRole("button", { name: "Seguir respondiendo" }).click();
  await expect(p.getByRole("button", { name: "He terminado" })).toBeVisible();
  expect(marcada()).toBe("f");
  expect(respuestas("4")).toEqual(antes);
});

caso("UAT-25", async ({ browser }) => {
  const p = await entrar(browser, "lectoraVista", "catalogo");
  await expect(tarjeta(p, "EXP-008").getByRole("radio", { name: "Se queda" })).toBeChecked();
  for (const control of [
    tarjeta(p, "EXP-008").getByRole("radio", { name: "Se depreca" }),
    tarjeta(p, "EXP-008").getByLabel("Comentario"),
    p.getByRole("button", { name: "He terminado" }),
  ]) {
    await expect(control).toBeDisabled();
  }
  await expect(p.getByText("No se puede responder el catálogo.")).toBeVisible();
  await captura(p, "UAT-25");
});

caso("UAT-26", async ({ browser }) => {
  const p = await entrar(browser, "lectoraActuada", "catalogo");
  await expect(p.getByText("queda registrada con el nombre de ambas personas")).toBeVisible();
  await elegir(p, "EXP-008", "Se depreca");
  await expect(tarjeta(p, "EXP-008").getByRole("status")).toHaveText("Guardado");
  await captura(p, "UAT-26");
  expect(respuestas("5")).toEqual(["EXP-008|depreca|"]);
  expect(
    consulta(
      "select usuario_id || '|' || actor_id || '|' || accion || '|' || funcion_id from desarrollo.catalogo_suplantaciones",
    ),
  ).toBe("5|1|responder|EXP-008");
});

caso("UAT-27", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora", "catalogo/expedientes");
  await expect(p.getByRole("alert")).toContainText("usted no tiene acceso a ella");
  await p.goto("/desarrollo/catalogo");
  await expect(
    p.getByText("Ahora mismo no hay ningún catálogo que pueda responder."),
  ).toBeVisible();
  await captura(p, "UAT-27");
});

caso("UAT-28", async ({ browser }) => {
  const p = await entrar(browser, "lectora");
  const resumen = (clave: string, nombre: string, respondidas: number, terminado: boolean) => ({
    clave,
    nombre,
    totalFunciones: 143,
    respondidas,
    terminado,
  });
  await p.route("**/api/catalogos", (r) =>
    r.fulfill({
      json: [
        resumen("expedientes", "Expedientes", 1, false),
        resumen("inventario", "Inventario", 143, true),
      ],
    }),
  );
  await p.goto("/desarrollo/catalogo");
  await expect(p.getByRole("link", { name: /Inventario.*Terminado/ })).toBeVisible();
  await captura(p, "UAT-28");
  await p.getByRole("link", { name: /Expedientes/ }).click();
  await expect(p).toHaveURL(/\/desarrollo\/catalogo\/expedientes$/);
  await expect(tarjeta(p, "EXP-008")).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  await tarjeta(p, "EXP-008").scrollIntoViewIfNeeded();
  await captura(p, "UAT-28", "-estrecha");
  const sobra = await p.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBe(0);
});

caso("UAT-29", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await p.route("**/respuestas/**", (r) =>
    r.fulfill({ status: 401, json: { error: "Sesión no iniciada." } }),
  );
  await tarjeta(p, "EXP-017").getByLabel("Comentario").fill("Esto no se debe perder.");
  await expect(tarjeta(p, "EXP-017").getByRole("status")).toContainText("Su sesión ha caducado.");
  await expect(tarjeta(p, "EXP-017").getByLabel("Comentario")).toHaveValue(
    "Esto no se debe perder.",
  );
  await tarjeta(p, "EXP-017").scrollIntoViewIfNeeded();
  await captura(p, "UAT-29");
});

caso("UAT-30", async ({ browser }) => {
  const p = await entrar(browser, "admin", "catalogo");
  await p.getByRole("link", { name: "Ver los resultados" }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText(
    "Expedientes: resultados del catálogo",
  );
  await expect(p.getByText("Han participado 2 personas; 0 han terminado.")).toBeVisible();
  await expect(p.getByRole("row", { name: /EXP-008.*Discrepan 1 1 0 0/ })).toBeVisible();
  await captura(p, "UAT-30");
  await p.getByLabel("Solo con discrepancias").check();
  await expect(p.getByText("1 de 143 funciones.")).toBeVisible();
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Exportar a Excel" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^catalogo-expedientes-\d{8}\.xlsx$/);
  await p.setViewportSize({ width: 390, height: 844 });
  await captura(p, "UAT-30", "-estrecha");
  const sobra = await p.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBe(0);
});

caso("UAT-31", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await expect(tarjeta(p, "EXP-008")).toBeVisible();
  await expect(p.getByRole("link", { name: "Ver los resultados" })).toHaveCount(0);
  await p.goto("/desarrollo/catalogo/expedientes/resultados");
  await expect(p.getByRole("alert")).toContainText("Solo la administración general");
  await captura(p, "UAT-31");
});
