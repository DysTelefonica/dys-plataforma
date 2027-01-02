import { expect, type Page } from "@playwright/test";
import { captura, test, titulo } from "./ayudas.js";
import { boton, CALIDAD, campo, dia, escrita } from "./edicion.js";

/* What the screen does when an answer fails or is late: the test puts that answer in place of the server's. */

const NOMBRES = {
  ABIERTAS: "Abiertas en el periodo",
  REPLAN: "Replanificadas",
  DURANTE: "Abiertas durante el periodo",
  RIESGO: "Con riesgo asociado",
} as const;
type Clave = keyof typeof NOMBRES;
const tarjeta = (p: Page, clave: Clave) =>
  p.getByRole("region", { name: NOMBRES[clave], exact: true });
const cifra = (p: Page, clave: Clave) => tarjeta(p, clave).locator(".total");
const excel = (p: Page, clave: Clave) =>
  tarjeta(p, clave).getByRole("button", { name: /^(Descargar Excel|Descargando…)/ });
/** El semestre en el que cae ese día, AAAA-MM-DD. */
function semestreDe(fecha: string) {
  const anio = fecha.slice(0, 4);
  return fecha.slice(5, 7) <= "06"
    ? { anio, semestre: "1", desde: `${anio}-01-01`, hasta: `${anio}-06-30` }
    : { anio, semestre: "2", desde: `${anio}-07-01`, hasta: `${anio}-12-31` };
}
type Semestre = ReturnType<typeof semestreDe>;
const periodo = (p: Page, { desde, hasta }: Semestre) =>
  p.getByRole("heading", { name: `Periodo del ${escrita(desde)} al ${escrita(hasta)}` });
async function calcular(p: Page, s: Semestre) {
  await campo(p, "Año").fill(s.anio);
  await campo(p, "Semestre").selectOption(s.semestre);
  await boton(p, "Calcular").click();
  await expect(periodo(p, s)).toBeVisible();
}

test(titulo("ID05"), async ({ page: p, abrirConBase }) => {
  const puerta = await abrirConBase(CALIDAD);
  const ruta = "**/api/indicadores?*";
  // La respuesta se retiene hasta haber visto que está cargando.
  let soltar = () => {};
  const retenida = new Promise<void>((r) => {
    soltar = r;
  });
  await p.route(ruta, async (r) => {
    await retenida;
    await r.continue();
  });
  await p.goto(`${puerta.url}/nc/indicadores`);
  await expect(p.getByText("Cargando…")).toBeVisible();
  await captura(p, "ID05", "-a-cargando");
  soltar();
  await expect(cifra(p, "ABIERTAS")).toBeVisible();
  await p.unroute(ruta);

  await p.route(ruta, (r) => r.abort());
  await campo(p, "Año").fill("2020");
  await boton(p, "Calcular").click();
  await expect(p.getByRole("alert")).toContainText("No se han podido calcular los indicadores.");
  await expect(p.locator(".total")).toHaveCount(0);
  await expect(campo(p, "Año")).toHaveValue("2020");
  await captura(p, "ID05", "-b-error");
  await p.unroute(ruta);
  await boton(p, "Reintentar").click();
  await expect(p.getByRole("heading", { name: /^Periodo del .*2020/ })).toBeVisible();

  puerta.sesionCerrada = true;
  await boton(p, "Calcular").click();
  await expect(p.getByRole("alert")).toContainText("Su sesión ha caducado.");
  await captura(p, "ID05", "-c-caducada");
});

test(titulo("ID07"), async ({ page: p, abrirConBase }) => {
  const { url } = await abrirConBase(CALIDAD);
  await p.goto(`${url}/nc/indicadores`);
  await calcular(p, semestreDe(dia(-98)));
  await p.route("**/excel?*", (r) => r.abort());
  await excel(p, "RIESGO").click();
  await expect(tarjeta(p, "RIESGO").getByRole("status")).toHaveText(
    "No se ha podido descargar. Vuelva a intentarlo.",
  );
  await expect(excel(p, "RIESGO")).toBeFocused();
  await captura(p, "ID07");
});
