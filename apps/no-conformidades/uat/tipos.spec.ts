import { expect, type Page } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import {
  ADMINISTRADOR,
  boton,
  CALIDAD,
  campo,
  como,
  dialogo,
  escrituras,
  nuevaNc,
  sinDesplazamiento,
  TECNICO,
} from "./edicion.js";

type EnLaBase = (texto: string, valores?: unknown[]) => Promise<Record<string, unknown>[]>;

/** Uno propio de cada prueba, que las demás no miran. */
async function nuevoTipo(enLaBase: EnLaBase, nombre: string): Promise<number> {
  const [fila] = await enLaBase(
    "INSERT INTO noconformidades_legacy.tbtiposncproyectos (tipologia) VALUES ($1) RETURNING idtipo",
    [nombre],
  );
  return Number(fila?.idtipo);
}
/** Una no conformidad nueva con ese tipo. Deja la página en la aplicación. */
async function usarTipo(p: Page, url: string, enLaBase: EnLaBase, tipo: number) {
  const { id } = await nuevaNc(p, url);
  await enLaBase(
    "UPDATE noconformidades_legacy.tbnoconformidades SET idtipo = $1 WHERE idnoconformidad = $2",
    [tipo, id],
  );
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

test(titulo("TI01"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/`);
  const menu = p.getByRole("navigation", { name: "Menú principal de No Conformidades" });
  await menu.getByRole("link", { name: "Tipos", exact: true }).click();
  await expect(p).toHaveURL(`${url}/nc/tipos`);
  await expect(fila(p, "Tipo de prueba 1")).toContainText(/\d+ no conformidades/);
  const filas = p.locator("table.tipos tbody tr");
  const cuantos = await filas.count();
  await expect(p.getByRole("heading", { name: `${cuantos} tipos` })).toBeVisible();
  await captura(p, "TI01", "-a-1366");

  await boton(p, "Añadir tipo").click();
  await expect(dialogo(p)).toHaveAccessibleName("Añadir tipo");
  await expect(campo(p, "Nombre")).toBeFocused();
  await campo(p, "Nombre").fill("  Etiquetado de prueba ");
  await captura(p, "TI01", "-b-ventana");
  await p.keyboard.press("Enter");
  await expect(aviso(p)).toHaveText("Tipo añadido: «Etiquetado de prueba».");
  await expect(aviso(p)).toBeFocused();
  await expect(fila(p, "Etiquetado de prueba")).toContainText("Ninguna");
  await expect(filas).toHaveCount(cuantos + 1);
  await captura(p, "TI01", "-c-anadido");

  // Y se puede elegir en el alta.
  await menu.getByRole("link", { name: "Nueva no conformidad" }).click();
  await campo(p, "Tipología").selectOption("Etiquetado de prueba");
});

test(titulo("TI02"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const id = await nuevoTipo(enLaBase, "Entrega de prueba");
  await usarTipo(p, url, enLaBase, id);
  await abrirTipos(p, url);
  await boton(p, "Cambiar nombre de Entrega de prueba").click();
  await expect(dialogo(p)).toHaveAccessibleName("Cambiar el nombre de «Entrega de prueba»");
  await expect(campo(p, "Nombre")).toHaveValue("Entrega de prueba");
  await expect(dialogo(p)).toContainText(
    "La no conformidad que lo usa pasará a tener el nombre nuevo.",
  );
  await captura(p, "TI02", "-a-ventana");
  await campo(p, "Nombre").fill("Entrega y recogida");
  await boton(p, "Grabar").click();
  await expect(aviso(p)).toHaveText("Nombre cambiado: «Entrega y recogida».");
  await expect(aviso(p)).toBeFocused();
  await expect(fila(p, "Entrega y recogida")).toContainText("1 no conformidad");
  await expect(fila(p, "Entrega de prueba")).toHaveCount(0);
  expect(await guardado(enLaBase, id)).toBe("Entrega y recogida");
  await captura(p, "TI02", "-b-cambiado");
});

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

test(titulo("TI04"), async ({ page: p, context, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const otra = await context.newPage();
  await otra.goto(`${(await abrirConBase(ADMINISTRADOR)).url}/nc/`);
  /** La otra persona, con su propia sesión. */
  const suyo = async (method: "PUT" | "DELETE", id: number, cuerpo: object) =>
    expect(
      await otra.evaluate(
        async ([metodo, ruta, body]) =>
          (
            await fetch(ruta, {
              method: metodo,
              body,
              headers: { "Content-Type": "application/json" },
            })
          ).status,
        [method, `/nc/api/tipos/${id}`, JSON.stringify(cuerpo)] as const,
      ),
    ).toBe(200);
  const id = await nuevoTipo(enLaBase, "Embalaje de prueba");
  await abrirTipos(p, url);
  await boton(p, "Cambiar nombre de Embalaje de prueba").click();
  await campo(p, "Nombre").fill("Embalaje y etiquetas");
  await suyo("PUT", id, { base: "Embalaje de prueba", nombre: "Embalaje y transporte" });
  await boton(p, "Grabar").click();
  const alerta = dialogo(p).getByRole("alert");
  await expect(alerta).toContainText(
    /No se ha grabado: Persona Prueba05 ha cambiado este tipo a las \d\d:\d\d\./,
  );
  await expect(alerta).toContainText("Ahora se llama «Embalaje y transporte».");
  await expect(p.locator('[role="alert"]:focus, :focus:has([role="alert"])')).toHaveCount(1);
  await expect(dialogo(p)).toHaveAccessibleName("Cambiar el nombre de «Embalaje y transporte»");
  await expect(campo(p, "Nombre")).toHaveValue("Embalaje y etiquetas");
  await captura(p, "TI04", "-a-cambiado");
  await boton(p, "Grabar").click();
  await expect(aviso(p)).toHaveText("Nombre cambiado: «Embalaje y etiquetas».");

  // Al eliminar, tampoco se elimina lo que no se ha visto.
  await boton(p, "Eliminar Embalaje y etiquetas").click();
  await suyo("PUT", id, { base: "Embalaje y etiquetas", nombre: "Embalaje y palés" });
  await boton(p, "Eliminar").click();
  await expect(aviso(p)).toContainText(
    /No se ha eliminado: Persona Prueba05 ha cambiado este tipo a las \d\d:\d\d\. Ahora se llama «Embalaje y palés»\./,
  );
  await expect(aviso(p)).toBeFocused();
  await expect(fila(p, "Embalaje y palés")).toBeVisible();
  await captura(p, "TI04", "-b-al-eliminar");

  // Y si lo ha eliminado, lo escrito sigue a la vista.
  await boton(p, "Cambiar nombre de Embalaje y palés").click();
  await campo(p, "Nombre").fill("Palés de prueba");
  await suyo("DELETE", id, { base: "Embalaje y palés" });
  await boton(p, "Grabar").click();
  await expect(aviso(p)).toHaveText(
    "No se ha grabado: este tipo ya no está. Lo ha eliminado otra persona. Había escrito «Palés de prueba»: si hace falta, añádalo de nuevo.",
  );
  await expect(dialogo(p)).toHaveCount(0);
  await expect(fila(p, "Embalaje y palés")).toHaveCount(0);
  await captura(p, "TI04", "-c-eliminado");
});

test(titulo("TI05"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const id = await nuevoTipo(enLaBase, "Transporte de prueba");
  await abrirTipos(p, url);
  await boton(p, "Eliminar Tipo de prueba 1").click();
  await expect(dialogo(p)).toHaveAccessibleName("No se puede eliminar «Tipo de prueba 1»");
  await expect(dialogo(p)).toContainText(
    /Lo usan \d+ no conformidades, contando también las borradas\./,
  );
  await expect(dialogo(p).getByRole("button")).toHaveText(["Cerrar"]);
  await captura(p, "TI05", "-a-en-uso");
  await boton(p, "Cerrar").click();
  await expect(boton(p, "Eliminar Tipo de prueba 1")).toBeFocused();

  const enviadas = escrituras(p);
  await boton(p, "Eliminar Transporte de prueba").click();
  await expect(dialogo(p)).toHaveAccessibleName("¿Eliminar «Transporte de prueba»?");
  await expect(boton(p, "Cancelar")).toBeFocused();
  await captura(p, "TI05", "-b-pregunta");
  await p.keyboard.press("Enter");
  await expect(dialogo(p)).toHaveCount(0);
  await expect(boton(p, "Eliminar Transporte de prueba")).toBeFocused();
  expect(enviadas).toHaveLength(0);

  await p.route(`**/api/tipos/${id}`, (r) => r.abort());
  await boton(p, "Eliminar Transporte de prueba").click();
  await boton(p, "Eliminar").click();
  await expect(aviso(p)).toHaveText("No se ha podido eliminar. Vuelva a intentarlo.");
  await p.unroute(`**/api/tipos/${id}`);

  // Se empieza a usar con la pregunta abierta.
  await boton(p, "Eliminar Transporte de prueba").click();
  const otra = await p.context().newPage();
  await usarTipo(otra, url, enLaBase, id);
  await otra.close();
  await boton(p, "Eliminar").click();
  await expect(aviso(p)).toHaveText(
    "No se ha eliminado. Lo usa 1 no conformidad. No se puede eliminar.",
  );
  await expect(fila(p, "Transporte de prueba")).toContainText("1 no conformidad");
  expect(await guardado(enLaBase, id)).toBe("Transporte de prueba");
  await captura(p, "TI05", "-c-usado-mientras-tanto");

  await enLaBase(
    "UPDATE noconformidades_legacy.tbnoconformidades SET idtipo = 2 WHERE idtipo = $1",
    [id],
  );
  await abrirTipos(p, url);
  await boton(p, "Eliminar Transporte de prueba").click();
  await boton(p, "Eliminar").click();
  await expect(aviso(p)).toHaveText("Tipo eliminado: «Transporte de prueba».");
  await expect(aviso(p)).toBeFocused();
  await expect(fila(p, "Transporte de prueba")).toHaveCount(0);
  expect(await guardado(enLaBase, id)).toBeUndefined();
  await captura(p, "TI05", "-d-eliminado");
});

test(titulo("TI06"), async ({ page: p, enLaBase, abrirConBase }) => {
  const tecnico = await abrirConBase(TECNICO);
  const pedidas: string[] = [];
  p.on("request", (r) => r.url().includes("/api/tipos") && pedidas.push(r.url()));
  await p.goto(`${tecnico.url}/nc/tipos`);
  await expect(p.getByRole("alert")).toHaveText(
    "Los tipos solo los ven y los cambian Calidad y los administradores.",
  );
  await expect(boton(p, "Añadir tipo")).toHaveCount(0);
  expect(pedidas).toEqual([]);
  expect(await p.evaluate(async () => (await fetch("/nc/api/tipos")).status)).toBe(403);
  await captura(p, "TI06", "-a-tecnico");

  await nuevoTipo(enLaBase, "Montaje de prueba");
  await abrirTipos(p, (await abrirConBase(como("ver"))).url);
  const enviadas = escrituras(p);
  await boton(p, "Cambiar nombre de Montaje de prueba").click();
  await campo(p, "Nombre").fill("No se graba");
  await expect(boton(p, "Grabar")).toHaveAccessibleDescription(
    "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.",
  );
  await boton(p, "Grabar").click({ force: true });
  await captura(p, "TI06", "-b-viendo");
  await boton(p, "Cancelar").click();
  await boton(p, "Salir sin grabar").click();
  await boton(p, "Eliminar Montaje de prueba").click();
  await expect(boton(p, "Eliminar")).toHaveAttribute("aria-disabled", "true");
  await boton(p, "Eliminar").click({ force: true });
  expect(enviadas).toHaveLength(0);

  await abrirTipos(p, (await abrirConBase(como("actuar"))).url);
  await boton(p, "Cambiar nombre de Montaje de prueba").click();
  await campo(p, "Nombre").fill("Montaje y prueba");
  const [peticion] = await Promise.all([
    p.waitForRequest((r) => r.method() === "PUT"),
    boton(p, "Grabar").click(),
  ]);
  expect(await peticion.headerValue("x-confirmar-actuar")).toBe("1");
  await expect(aviso(p)).toHaveText("Nombre cambiado: «Montaje y prueba».");
  await captura(p, "TI06", "-c-actuando");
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

test(titulo("TI08"), async ({ page: p, enLaBase, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  const largo = `Nombre${"largo".repeat(40)}`;
  await nuevoTipo(enLaBase, largo);
  await nuevoTipo(enLaBase, "Teclado de prueba");
  for (const ancho of [390, 768, 1366]) {
    await p.setViewportSize({ width: ancho, height: 844 });
    await abrirTipos(p, url);
    await sinDesplazamiento(p, ancho);
    const caja = p.locator(".accion");
    expect(await caja.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    await captura(p, "TI08", `-${ancho}-lista`);
    await boton(p, "Cambiar nombre de Teclado de prueba").press("Enter");
    await expect(campo(p, "Nombre")).toBeFocused();
    await p.keyboard.press("Tab");
    await expect(boton(p, "Cancelar")).toBeFocused();
    await p.keyboard.press("Tab");
    await expect(boton(p, "Grabar")).toBeFocused();
    await expect(boton(p, "Grabar")).toHaveCSS("outline-style", "solid");
    await captura(p, "TI08", `-${ancho}-ventana`);
    await p.keyboard.press("Escape");
    await expect(boton(p, "Cambiar nombre de Teclado de prueba")).toBeFocused();
    await boton(p, `Cambiar nombre de ${largo}`).click();
    await sinDesplazamiento(p, ancho);
    const cuerpo = dialogo(p).locator(".dh");
    expect(await cuerpo.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
    await p.keyboard.press("Escape");
  }
  await enLaBase("DELETE FROM noconformidades_legacy.tbtiposncproyectos WHERE tipologia = $1", [
    largo,
  ]);
});
