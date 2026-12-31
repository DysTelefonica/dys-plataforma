import { expect, type Page } from "@playwright/test";
import { captura, conBasePropia, titulo } from "./ayudas.js";
import { ADMINISTRADOR, CALIDAD, como, sinDesplazamiento, TECNICO } from "./edicion.js";

// Una instalación de pruebas. En los demás casos no se dice nada, y EU01 comprueba que `/api/me` tampoco.
const test = conBasePropia({ ENTORNO_PRUEBAS: "1" });

const RUTAS = [
  "",
  "nueva",
  "proyecto",
  "proyecto/4",
  "proyecto/4/editar",
  "proyecto/4/vinculada",
  "seguimiento",
  "seguimiento-auditorias",
  "tipos",
  "indicadores",
  "auditorias",
  "nueva-auditoria",
  "auditorias/1/documentos",
  "nueva-nc-auditoria",
  "nc-auditoria",
  "nc-auditoria/1",
  "nc-auditoria/1/editar",
  "ayuda",
];
const aviso = (p: Page) => p.getByRole("note", { name: "Entorno de pruebas" });
const tema = (p: Page, valor: string) =>
  p.evaluate((v) => {
    document.documentElement.dataset.tema = v;
  }, valor);

test(titulo("MA07"), async ({ page: p, abrirConBase }) => {
  test.setTimeout(180_000);
  for (const pase of [CALIDAD, ADMINISTRADOR, TECNICO, como("actuar")]) {
    const { url } = await abrirConBase(pase);
    for (const ruta of RUTAS) {
      await p.goto(`${url}/nc/${ruta}`);
      await expect(aviso(p)).toHaveText("Entorno de pruebas: los datos no son reales.");
      await expect(aviso(p)).toBeInViewport({ ratio: 1 });
    }
  }

  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/proyecto/4`);
  await expect(p.getByRole("tablist")).toBeVisible();
  await captura(p, "MA07", "-a-claro");
  // Los menús de la cabecera se abren por encima.
  for (const [boton, panel] of [
    [/^Cambiar de aplicación/, ".apps-panel"],
    ["Notificaciones", ".avisos-panel"],
  ] as const) {
    await p.getByRole("button", { name: boton }).click();
    await expect(p.locator(panel)).toBeVisible();
    const tapado = await p.locator(panel).evaluate((e) => {
      const { left, top, width } = e.getBoundingClientRect();
      return !e.contains(document.elementFromPoint(left + width / 2, top + 12));
    });
    expect(tapado, panel).toBe(false);
    await p.keyboard.press("Escape");
  }
  await tema(p, "oscuro");
  await captura(p, "MA07", "-b-oscuro");
  // En papel también se dice, con los colores claros. La página para leer o imprimir sigue como estaba.
  await p.emulateMedia({ media: "print" });
  await expect(aviso(p)).toBeVisible();
  await captura(p, "MA07", "-c-impresa");
  await p.emulateMedia({ media: null });
  const pagina = await p.request.get(`${url}/nc/api/nc-proyecto/4/pagina`);
  expect(pagina.status()).toBe(200);
  expect(await pagina.text()).not.toContain("Entorno de pruebas");

  // En estrecho, solo y con la franja de «Actuar como» encima; lo que se enfoca no queda debajo.
  for (const [sufijo, pase] of [
    ["-d-390", CALIDAD],
    ["-e-390-actuar", como("actuar")],
  ] as const) {
    const puerta = await abrirConBase(pase);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`${puerta.url}/nc/proyecto/4/editar`);
    const campo = p.locator("main form textarea").first();
    await expect(campo).toBeVisible();
    await sinDesplazamiento(p, 390);
    await captura(p, "MA07", sufijo);
    const franja = (await p.locator(".vtop").count())
      ? await p.locator(".vtop").boundingBox()
      : null;
    const finFranja = franja?.height ?? 0;
    await campo.evaluate((e, y) => {
      window.scrollBy(0, e.getBoundingClientRect().top - y);
    }, finFranja + 15);
    await campo.focus();
    const [arriba, enfocado] = [await aviso(p).boundingBox(), await campo.boundingBox()];
    expect(arriba?.y).toBeCloseTo(finFranja, 0);
    expect(enfocado?.y).toBeGreaterThanOrEqual((arriba?.y ?? 0) + (arriba?.height ?? 0));
    await captura(p, "MA07", `${sufijo}-desplazada`);
  }
});
