import { expect, type Page } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import { boton, CALIDAD, campo, dialogo, escrituras } from "./edicion.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

type EnLaBase = (texto: string, valores?: unknown[]) => Promise<Record<string, unknown>[]>;
/** Uno propio de cada prueba, que las demás no miran. */
async function nuevoTipo(enLaBase: EnLaBase, nombre: string): Promise<number> {
  const [fila] = await enLaBase(
    "INSERT INTO noconformidades_legacy.tbtiposncproyectos (tipologia) VALUES ($1) RETURNING idtipo",
    [nombre],
  );
  return Number(fila?.idtipo);
}
const guardado = async (enLaBase: EnLaBase, id: number) =>
  (
    await enLaBase(
      "SELECT tipologia FROM noconformidades_legacy.tbtiposncproyectos WHERE idtipo = $1",
      [id],
    )
  )[0]?.tipologia;
const fila = (p: Page, nombre: string) =>
  p.locator("table.tipos tbody tr").filter({ has: p.getByText(nombre, { exact: true }) });
/** Lo que se dice arriba al terminar, bien o mal. */
const aviso = (p: Page) => p.locator('main p.note[role="status"]');
async function abrirTipos(p: Page, url: string) {
  await p.goto(`${url}/nc/tipos`);
  await expect(p.getByRole("heading", { name: "Tipos de no conformidad" })).toBeVisible();
  await expect(p.locator("table.tipos")).toBeVisible();
}

test(titulo("TI03"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const id = await nuevoTipo(enLaBase, "Material de prueba");
  await abrirTipos(p, url);
  const enviadas = escrituras(p);
  const nombre = campo(p, "Nombre");
  const rechaza = async (escrito: string, mensaje: string) => {
    await nombre.fill(escrito);
    await boton(p, "Grabar").click();
    await expect(nombre).toHaveAccessibleDescription(mensaje);
    await expect(nombre).toBeFocused();
    await expect(nombre).toHaveValue(escrito);
  };
  await boton(p, "Añadir tipo").click();
  await rechaza("   ", "Escriba el tipo");
  await captura(p, "TI03", "-a-falta");
  await rechaza("x".repeat(256), "No puede pasar de 255 caracteres");
  expect(enviadas).toHaveLength(0);
  await rechaza("MATERIAL de prueba", "Ya hay un tipo con ese nombre");
  await captura(p, "TI03", "-b-repetido");

  await p.route("**/api/tipos", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await nombre.fill("Cajas de prueba");
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toHaveText(
    "No ha llegado la respuesta del servidor. Lo que ha escrito sigue aquí. Vuelva a intentarlo.",
  );
  await expect(nombre).toHaveValue("Cajas de prueba");
  await captura(p, "TI03", "-c-sin-respuesta");
  await p.unroute("**/api/tipos");

  // Con algo escrito, pregunta antes de cerrarse.
  await p.keyboard.press("Escape");
  await expect(p.getByText("Hay cambios sin grabar")).toBeVisible();
  await boton(p, "Seguir aquí").click();
  await expect(nombre).toHaveValue("Cajas de prueba");
  enviadas.length = 0;
  await boton(p, "Grabar").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(aviso(p)).toHaveText("Tipo añadido: «Cajas de prueba».");
  expect(enviadas).toHaveLength(1);

  enviadas.length = 0;
  await boton(p, "Cambiar nombre de Material de prueba").click();
  await rechaza("Material de prueba ", "No hay cambios que guardar");
  expect(enviadas).toHaveLength(0);
  expect(await guardado(enLaBase, id)).toBe("Material de prueba");
});

test(titulo("TI07"), async ({ page: p, abrirConBase }) => {
  const puerta = await abrirConBase(CALIDAD);
  const lista = "**/api/tipos";
  // La respuesta se retiene hasta haber visto que está cargando.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => {
    soltar = r;
  });
  await p.route(lista, async (r) => {
    await retenida;
    await r.continue();
  });
  await p.goto(`${puerta.url}/nc/tipos`);
  await expect(p.getByRole("main").getByRole("status")).toHaveText("Cargando…");
  await expect(boton(p, "Añadir tipo")).toHaveCount(0);
  await captura(p, "TI07", "-a-cargando");
  soltar();
  await expect(p.locator("table.tipos")).toBeVisible();
  await p.unroute(lista);

  await p.route(lista, (r) => r.abort());
  await p.reload();
  await expect(p.getByRole("alert")).toContainText("No se han podido cargar los tipos.");
  await captura(p, "TI07", "-b-error");
  await p.unroute(lista);
  await boton(p, "Reintentar").click();
  await expect(p.locator("table.tipos")).toBeVisible();

  // La semilla siempre tiene tipos: aquí contesta la prueba.
  await p.route(lista, (r) => r.fulfill({ json: [] }));
  await p.reload();
  await expect(p.getByRole("heading", { name: "Todavía no hay ningún tipo" })).toBeVisible();
  await expect(boton(p, "Añadir tipo")).toBeVisible();
  await captura(p, "TI07", "-c-ninguno");
  await p.unroute(lista);
  await p.reload();

  await boton(p, "Añadir tipo").click();
  await campo(p, "Nombre").fill("Escrito antes de caducar");
  puerta.sesionCerrada = true;
  await boton(p, "Grabar").click();
  await expect(dialogo(p).getByRole("alert")).toContainText("Su sesión ha caducado.");
  await expect(campo(p, "Nombre")).toHaveValue("Escrito antes de caducar");
  await captura(p, "TI07", "-d-caducada");
});

test(titulo("TI09"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const id = await nuevoTipo(enLaBase, "Reparto de prueba");
  await abrirTipos(p, url);
  await p.route(`**/api/tipos/${id}`, (r) => r.abort());
  await boton(p, "Eliminar Reparto de prueba").click();
  await boton(p, "Eliminar").click();
  await expect(aviso(p)).toHaveText("No se ha podido eliminar. Vuelva a intentarlo.");
  await p.unroute(`**/api/tipos/${id}`);
  await captura(p, "TI09");
  await expect(fila(p, "Reparto de prueba")).toBeVisible();
  expect(await guardado(enLaBase, id)).toBe("Reparto de prueba");
});
