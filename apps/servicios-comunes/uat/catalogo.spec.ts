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
  await expect(p.getByRole("heading", { level: 1 })).toContainText("Inventario");
  await elegir(p, "INV-001", "Se queda");
  await expect(tarjeta(p, "INV-001").getByRole("status")).toHaveText("Guardado");
  await tarjeta(p, "INV-002").getByLabel("Comentario").fill("Lo uso a diario.");
  await expect(tarjeta(p, "INV-002").getByRole("status")).toHaveText("Guardado");
  await captura(p, "UAT-21");
  await p.reload();
  await expect(tarjeta(p, "INV-001").getByRole("radio", { name: "Se queda" })).toBeChecked();
  await expect(tarjeta(p, "INV-002").getByLabel("Comentario")).toHaveValue("Lo uso a diario.");
  expect(respuestas("4")).toEqual(["INV-001|queda|", "INV-002|-|Lo uso a diario."]);
});

caso("UAT-22", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await tarjeta(p, "INV-003").getByLabel("Comentario").pressSequentially("A medias");
  await p.goto("about:blank");
  await expect.poll(() => respuestas("4")).toContain("INV-003|-|A medias");
});

caso("UAT-23", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo/inventario");
  await expect(p.getByText("Ha respondido 1 de 30 funciones")).toBeVisible();
  await p.getByLabel("Mostrar").selectOption("queda");
  await expect(p.getByText("Se muestran 1 de 30 funciones.")).toBeVisible();
  await expect(p.getByRole("article")).toHaveCount(1);
  await p.getByLabel("Mostrar").selectOption("todas");
  await p.getByLabel("Buscar texto").fill("inv-018");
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

caso("UAT-53", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  const marcada = () =>
    consulta(
      "select terminado_en is not null from desarrollo.catalogo_participantes where usuario_id = '4'",
    );
  expect(marcada()).toBe("f");
  await p.context().setOffline(true);
  await p.getByRole("button", { name: "He terminado" }).click();
  // `soft`: si no avisa, interesa ver también si se envía solo.
  await expect.soft(p.locator(".ct-error")).toBeVisible();
  await captura(p, "UAT-53");
  await p.context().setOffline(false);
  await p.waitForTimeout(2_000);
  expect(marcada()).toBe("f");
  await expect(p.getByRole("button", { name: "He terminado" })).toBeEnabled();
});

caso("UAT-25", async ({ browser }) => {
  const p = await entrar(browser, "lectoraVista", "catalogo");
  await expect(tarjeta(p, "INV-001").getByRole("radio", { name: "Se queda" })).toBeChecked();
  for (const control of [
    tarjeta(p, "INV-001").getByRole("radio", { name: "Se depreca" }),
    tarjeta(p, "INV-001").getByLabel("Comentario"),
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
  await elegir(p, "INV-001", "Se depreca");
  await expect(tarjeta(p, "INV-001").getByRole("status")).toHaveText("Guardado");
  await captura(p, "UAT-26");
  expect(respuestas("5")).toEqual(["INV-001|depreca|"]);
  expect(
    consulta(
      "select usuario_id || '|' || actor_id || '|' || accion || '|' || funcion_id from desarrollo.catalogo_suplantaciones",
    ),
  ).toBe("5|1|responder|INV-001");
});

caso("UAT-27", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora", "catalogo/inventario");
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
    totalFunciones: 30,
    respondidas,
    terminado,
  });
  await p.route("**/api/catalogos", (r) =>
    r.fulfill({
      json: [
        resumen("inventario", "Inventario", 1, false),
        resumen("licencias", "Licencias", 30, true),
      ],
    }),
  );
  await p.goto("/desarrollo/catalogo");
  await expect(p.getByRole("link", { name: /Licencias.*Terminado/ })).toBeVisible();
  await captura(p, "UAT-28");
  await p.getByRole("link", { name: /Inventario/ }).click();
  await expect(p).toHaveURL(/\/desarrollo\/catalogo\/inventario$/);
  await expect(tarjeta(p, "INV-001")).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  await tarjeta(p, "INV-001").scrollIntoViewIfNeeded();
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
  await tarjeta(p, "INV-004").getByLabel("Comentario").fill("Esto no se debe perder.");
  await expect(tarjeta(p, "INV-004").getByRole("status")).toContainText("Su sesión ha caducado.");
  await expect(tarjeta(p, "INV-004").getByLabel("Comentario")).toHaveValue(
    "Esto no se debe perder.",
  );
  await tarjeta(p, "INV-004").scrollIntoViewIfNeeded();
  await captura(p, "UAT-29");
});

caso("UAT-30", async ({ browser }) => {
  const p = await entrar(browser, "admin", "catalogo");
  await p.getByRole("link", { name: "Ver los resultados" }).click();
  await expect(p.getByRole("heading", { level: 1 })).toHaveText(
    "Inventario: resultados del catálogo",
  );
  await expect(p.getByText("Han participado 2 personas; 0 han terminado.")).toBeVisible();
  await expect(p.getByRole("row", { name: /INV-001.*Discrepan 1 1 0 0/ })).toBeVisible();
  await captura(p, "UAT-30");
  await p.getByLabel("Solo con discrepancias").check();
  await expect(p.getByText("1 de 30 funciones.")).toBeVisible();
  const [descarga] = await Promise.all([
    p.waitForEvent("download"),
    p.getByRole("button", { name: "Exportar a Excel" }).click(),
  ]);
  expect(descarga.suggestedFilename()).toMatch(/^catalogo-inventario-\d{8}\.xlsx$/);
  await p.setViewportSize({ width: 390, height: 844 });
  await captura(p, "UAT-30", "-estrecha");
  const sobra = await p.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBe(0);
});

caso("UAT-31", async ({ browser }) => {
  const p = await entrar(browser, "lectora", "catalogo");
  await expect(tarjeta(p, "INV-001")).toBeVisible();
  await expect(p.getByRole("link", { name: "Ver los resultados" })).toHaveCount(0);
  await p.goto("/desarrollo/catalogo/inventario/resultados");
  await expect(p.getByRole("alert")).toContainText("Solo la administración general");
  await captura(p, "UAT-31");
});

caso("UAT-36", async ({ browser }) => {
  const anteriores = () =>
    consulta(
      "select coalesce(decision, '-') || '|' || comentario from desarrollo.catalogo_respuestas_quitadas where usuario_id = '4' and funcion_id = 'INV-020' order by id",
    );
  const p = await entrar(browser, "lectora", "catalogo/inventario");
  const funcion = tarjeta(p, "INV-020");
  const guardada = () => expect(funcion.getByRole("status")).toHaveText("Guardado");
  await funcion.getByLabel("Comentario").fill("La uso cada mes.");
  await elegir(p, "INV-020", "Se queda");
  await guardada();
  await expect.poll(() => respuestas("4")).toContain("INV-020|queda|La uso cada mes.");
  await elegir(p, "INV-020", "Se depreca");
  await expect.poll(() => respuestas("4")).toContain("INV-020|depreca|La uso cada mes.");
  await guardada();
  await expect(funcion.getByRole("radio", { name: "Se depreca" })).toBeChecked();
  await captura(p, "UAT-36", "-a-cambiada");
  expect(anteriores()).toBe("queda|La uso cada mes.");

  await funcion.getByRole("button", { name: /^Quitar respuesta/ }).click();
  await expect.poll(() => respuestas("4").some((r) => r.startsWith("INV-020"))).toBe(false);
  await guardada();
  await expect(funcion.getByRole("radio", { checked: true })).toHaveCount(0);
  await captura(p, "UAT-36", "-b-quitada");
  expect(anteriores().split(/\r?\n/)).toEqual([
    "queda|La uso cada mes.",
    "depreca|La uso cada mes.",
  ]);
});
