import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  abrirDetalle,
  captura,
  cli,
  columna,
  consulta,
  entrar,
  pantalla,
  pegar,
  RESULTADOS,
  tarjeta,
} from "./ayudas.js";
import { CASOS } from "./casos.js";

const ROJO: [number, number, number] = [214, 69, 65];
const VERDE: [number, number, number] = [46, 139, 87];
const TITULO = "Mostrar la fecha de renovación en la lista";
const AJENA = "Ordenar los bienes por fecha de alta";
const MAL = "La fecha sale sin el año";

const caso = (id: string, prueba: (n: { browser: Browser }) => Promise<void>) => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Falta ${id} en casos.ts`);
  test(`${c.id} ${c.titulo}`, prueba);
};
const estado = () => consulta(`select columna from desarrollo.tareas where titulo = '${TITULO}'`);

async function mover(p: Page, titulo: string) {
  await tarjeta(p, titulo)
    .getByRole("button", { name: /^Mover / })
    .click();
  return p.getByRole("dialog");
}
async function vincular(p: Page, tipo: "Issue" | "PR", numero: string, repositorio = "") {
  await p.getByRole("button", { name: "Añadir issue o PR…" }).first().click();
  const d = p.getByRole("dialog", { name: "Añadir una issue o una PR" });
  await d.getByRole("radio", { name: tipo, exact: true }).check();
  await d.getByLabel("Repositorio").fill(repositorio);
  await d.getByLabel("Número").fill(numero);
  await d.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(d).toBeHidden();
}
async function aPrueba(p: Page) {
  const d = await mover(p, TITULO);
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  await expect(columna(p, "Para prueba").getByRole("article", { name: TITULO })).toBeVisible();
}

// Los casos cuentan la vida de una tarea, en orden: si uno falla, los siguientes no tienen sentido.
test.describe.configure({ mode: "serial" });

caso("UAT-01", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  await p.getByRole("button", { name: "Nueva tarea" }).click();
  const d = p.getByRole("dialog", { name: "Nueva tarea" });
  await pegar(p, pantalla(ROJO));
  await expect(d.getByText("1 de 10").first()).toBeVisible();
  await pegar(p, pantalla(VERDE));
  await expect(
    d.getByRole("list", { name: "Pantallazos preparados para enviar" }).getByRole("listitem"),
  ).toHaveCount(2);
  await d.getByLabel("Título").fill(TITULO);
  await d
    .getByLabel("Descripción")
    .fill("Falta una columna con la fecha en que hay que renovar cada licencia.");
  await captura(d, "UAT-01", "-a-formulario");
  await d.getByRole("button", { name: "Crear la tarea" }).click();
  await expect(d).toBeHidden();
  const t = columna(p, "Propuestas").getByRole("article", { name: TITULO });
  await expect(t.getByRole("img", { name: "2 pantallazos" })).toBeVisible();
  await captura(p, "UAT-01", "-b-tablero");
  const panel = await abrirDetalle(p, TITULO);
  const fotos = panel.getByRole("list", { name: "Pantallazos de la propuesta" }).locator("img");
  await expect(fotos).toHaveCount(2);
  for (const i of [0, 1]) {
    await expect
      .poll(() => fotos.nth(i).evaluate((e) => (e as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  await captura(p, "UAT-01", "-c-detalle");
  expect(consulta("select count(*) from desarrollo.pantallazos where ronda is null")).toBe("2");
});

caso("UAT-02", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  await p.getByRole("button", { name: "Nueva tarea" }).click();
  const d = p.getByRole("dialog", { name: "Nueva tarea" });
  await expect(d.getByText("Solo datos ficticios.", { exact: false })).toBeVisible();
  await expect(d.getByText("ni siquiera tapando los datos", { exact: false })).toBeVisible();
  await pegar(p, pantalla(ROJO));
  await pegar(p, pantalla(VERDE));
  await expect(d.getByRole("button", { name: /^Quitar el pantallazo/ })).toHaveCount(2);
  await d
    .getByRole("button", { name: /^Quitar el pantallazo/ })
    .first()
    .click();
  await d.locator("input[type=file]").setInputFiles({
    name: "notas.png",
    mimeType: "image/png",
    buffer: Buffer.from("esto no es una imagen"),
  });
  await expect(d.getByRole("alert").filter({ hasText: "notas.png" })).toBeVisible();
  await expect(d.getByRole("button", { name: /^Quitar el pantallazo/ })).toHaveCount(1);
  await captura(d, "UAT-02");
  expect(consulta("select count(*) from desarrollo.tareas")).toBe("1");
});

caso("UAT-03", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const panel = await abrirDetalle(p, TITULO);
  await panel.getByRole("button", { name: "Cambiar personas…" }).click();
  const d = p.getByRole("dialog", { name: /^Cambiar las personas/ });
  for (const [campo, nombres] of [
    ["Quién lo solicita: escribir un nombre", ["Tramitadora 1"]],
    ["Quién lo resuelve: escribir un nombre", ["Desarrollador 1", "IA de prueba"]],
  ] as const) {
    for (const n of nombres) {
      await d.getByLabel(campo).fill(n);
      await d.getByLabel(campo).press("Enter");
    }
  }
  await d.getByRole("button", { name: "Guardar las personas" }).click();
  await expect(d).toBeHidden();
  await p.keyboard.press("Escape");
  const t = tarjeta(p, TITULO);
  await expect(t).toContainText("Solicita: Persona Prueba02, Tramitadora 1");
  await expect(t).toContainText("Resuelve: Desarrollador 1, IA de prueba");
  await captura(t, "UAT-03");
});

caso("UAT-04", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const d = await mover(p, TITULO);
  await d.getByRole("radio", { name: "Planificadas" }).check();
  await d.getByLabel("Fecha prevista").fill("2027-01-20");
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  await expect(d.getByLabel("Motivo")).toHaveAttribute("aria-invalid", "true");
  await captura(d, "UAT-04", "-a-sin-motivo");
  expect(estado()).toBe("backlog");
  await d.getByLabel("Motivo").fill("Entra en la próxima entrega");
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  const t = columna(p, "Planificadas").getByRole("article", { name: TITULO });
  await expect(t).toContainText("Prevista: 20 ene 2027");
  await captura(p, "UAT-04", "-b-planificada");
  expect(estado()).toBe("planificada");
});

caso("UAT-05", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const d = await mover(p, TITULO);
  await d.getByLabel("Issue de la ronda 1").fill("41");
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  const t = columna(p, "En desarrollo").getByRole("article", { name: TITULO });
  await expect(t).toContainText("Ronda 1");
  await expect(t).toContainText("Sin PR");
  await captura(p, "UAT-05");
  expect(estado()).toBe("desarrollo");
});

caso("UAT-06", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const panel = await abrirDetalle(p, TITULO);
  await vincular(p, "PR", "50");
  await vincular(p, "PR", "7", "ejemplo/paquete-comun");
  await p.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await aPrueba(p);
  const otra = await abrirDetalle(p, TITULO);
  await expect(otra.getByRole("link", { name: /^PR ejemplo\/licencias número 50 / })).toBeVisible();
  await expect(
    otra.getByRole("link", { name: /^PR ejemplo\/paquete-comun número 7 / }),
  ).toBeVisible();
  await expect(otra.locator("dd", { hasText: /^uat-1$/ })).toBeVisible();
  await otra
    .getByRole("link", { name: /^PR ejemplo\/paquete-comun número 7 / })
    .scrollIntoViewIfNeeded();
  await captura(p, "UAT-06");
});

caso("UAT-07", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  await tarjeta(p, TITULO).getByRole("button", { name: "Probar" }).click();
  const f = p.getByRole("dialog", { name: TITULO });
  await expect(f.getByRole("radio", { name: "Aprobar" })).not.toBeChecked();
  await expect(f.getByRole("radio", { name: "Rechazar" })).not.toBeChecked();
  await captura(p, "UAT-07", "-a-nada-elegido");
  await f.getByRole("radio", { name: "Rechazar" }).check();
  await f.getByLabel(/Qué ha probado/).fill("Abrí la lista de licencias");
  await f.getByRole("button", { name: "Enviar la ficha" }).click();
  await expect(f.getByLabel(/Qué está mal/)).toHaveAttribute("aria-invalid", "true");
  await captura(p, "UAT-07", "-b-falta-que-esta-mal");
  expect(estado()).toBe("prueba");
});

caso("UAT-08", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  await tarjeta(p, TITULO).getByRole("button", { name: "Probar" }).click();
  const f = p.getByRole("dialog", { name: TITULO });
  await f.getByRole("radio", { name: "Rechazar" }).check();
  await f.getByLabel(/Qué ha probado/).fill("Abrí la lista de licencias");
  await f.getByLabel(/Qué está mal/).fill(MAL);
  await pegar(p, pantalla(ROJO));
  await expect(f.getByText("1 de 10").first()).toBeVisible();
  await f.getByRole("button", { name: "Enviar la ficha" }).click();
  await expect(f.getByText("Ficha enviada.")).toBeVisible();
  await f.getByRole("button", { name: "Volver al tablero" }).click();
  const t = columna(p, "Rechazadas").getByRole("article", { name: TITULO });
  await expect(t).toContainText(`Último rechazo: ${MAL}`);
  await captura(p, "UAT-08");
  expect(estado()).toBe("rechazada");
  expect(consulta("select count(*) from desarrollo.pantallazos where ronda = 1")).toBe("1");
});

caso("UAT-09", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const ronda1 = () => consulta("select row_to_json(r) from desarrollo.rondas r where numero = 1");
  const antes = ronda1();
  const d = await mover(p, TITULO);
  await d.getByLabel("Issue nueva para la ronda 2").fill("41");
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  await expect(d.getByRole("alert").filter({ hasText: /issue/i })).toBeVisible();
  await captura(d, "UAT-09", "-a-issue-repetida");
  expect(estado()).toBe("rechazada");
  await d.getByLabel("Issue nueva para la ronda 2").fill("42");
  await d.getByRole("button", { name: "Confirmar el movimiento" }).click();
  await expect(columna(p, "En desarrollo").getByRole("article", { name: TITULO })).toContainText(
    "Ronda 2",
  );
  await captura(p, "UAT-09", "-b-ronda-2");
  expect(ronda1()).toBe(antes);
});

caso("UAT-10", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  await abrirDetalle(p, TITULO);
  await vincular(p, "PR", "51");
  await p.keyboard.press("Escape");
  await aPrueba(p);
  const q = await entrar(browser, "tramitadora");
  await tarjeta(q, TITULO).getByRole("button", { name: "Probar" }).click();
  const f = q.getByRole("dialog", { name: TITULO });
  await f.getByRole("radio", { name: "Aprobar" }).check();
  await f.getByLabel(/Qué ha probado/).fill("La fecha sale completa");
  await f.getByRole("button", { name: "Enviar la ficha" }).click();
  await f.getByRole("button", { name: "Volver al tablero" }).click();
  expect(estado()).toBe("aprobada");
  await q.getByRole("button", { name: /^Aprobadas: 1 tarea/ }).click();
  await expect(tarjeta(q, TITULO)).not.toContainText("Último rechazo");
  const panel = await abrirDetalle(q, TITULO);
  await expect(panel).not.toContainText("Último rechazo");
  const resumen = (n: number) => panel.locator("summary", { hasText: `Ronda ${n}` });
  await expect(resumen(1)).toContainText("por Persona Prueba02");
  await expect(resumen(1)).toContainText("Rechazada");
  await expect(resumen(2)).toContainText("Aprobada");
  await expect(resumen(2)).toContainText("versión uat-1");
  await resumen(1).scrollIntoViewIfNeeded();
  await captura(q, "UAT-10");
});

caso("UAT-11", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  await p.getByRole("button", { name: /^Aprobadas: 1 tarea/ }).click();
  const panel = await abrirDetalle(p, TITULO);
  const ronda = panel.locator("details.rnd", { hasText: "Ronda 2" });
  if (!(await ronda.evaluate((e) => (e as HTMLDetailsElement).open))) {
    await ronda.locator("summary").click();
  }
  await ronda.getByRole("button", { name: "Añadir un enlace olvidado…" }).click();
  const d = p.getByRole("dialog", { name: "Añadir un enlace olvidado" });
  await d.getByRole("radio", { name: "PR", exact: true }).check();
  await d.getByLabel("Número").fill("52");
  await d.getByLabel("Motivo").fill("No se vinculó a tiempo");
  await d.getByRole("button", { name: "Añadir el enlace" }).click();
  await expect(d).toBeHidden();
  await expect(
    ronda.getByRole("link", { name: /^PR ejemplo\/licencias número 52 / }),
  ).toBeVisible();
  const marca = ronda.getByText("Añadido después", { exact: false }).first();
  await expect(marca).toBeVisible();
  await marca.scrollIntoViewIfNeeded();
  await captura(p, "UAT-11");
  expect(estado()).toBe("aprobada");
});

caso("UAT-12", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  await p.getByRole("button", { name: "Nueva tarea" }).click();
  const d = p.getByRole("dialog", { name: "Nueva tarea" });
  await d.getByLabel("Aplicación").selectOption("inventario");
  await d.getByLabel("Título").fill(AJENA);
  await d.getByLabel("Descripción").fill("Salen desordenados.");
  await d.getByRole("button", { name: "Crear la tarea" }).click();
  await expect(tarjeta(p, AJENA)).toBeVisible();
  await expect(p.getByRole("button", { name: /^Mover / })).not.toHaveCount(0);
  await captura(p, "UAT-12", "-a-administrador");
  const q = await entrar(browser, "tramitadora");
  await expect(q.getByRole("heading", { name: "Tareas de desarrollo · Licencias" })).toBeVisible();
  await expect(q.getByText(/^1 tarea en/)).toBeVisible();
  await expect(tarjeta(q, AJENA)).toHaveCount(0);
  await expect(q.getByRole("button", { name: /^Mover / })).toHaveCount(0);
  await expect(q.getByText("Aplicación:")).toHaveCount(0);
  await q.getByRole("button", { name: /^Aprobadas: 1 tarea/ }).click();
  await expect(tarjeta(q, TITULO)).toBeVisible();
  await captura(q, "UAT-12", "-b-tramitadora");
});

caso("UAT-13", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const buscador = p.getByLabel("Buscar tareas");
  await buscador.fill("ejemplo/paquete-comun#7");
  await expect(p.getByText(/^1 tarea con/)).toBeVisible();
  // La tarea está aprobada: su columna, plegada de normal, tiene que enseñarla.
  await expect(tarjeta(p, TITULO)).toBeVisible();
  await captura(p, "UAT-13", "-a-por-pr");
  await buscador.fill("Desarrollador 1");
  await expect(p.getByText(/^1 tarea con/)).toBeVisible();
  await expect(tarjeta(p, TITULO)).toBeVisible();
  await expect(tarjeta(p, AJENA)).toHaveCount(0);
  await captura(p, "UAT-13", "-b-por-persona");
  await buscador.fill("");
  await expect(tarjeta(p, TITULO)).toBeHidden();
  await expect(p.getByRole("button", { name: /^Aprobadas: 1 tarea/ })).toBeVisible();
});

caso("UAT-14", async ({ browser }) => {
  const p = await entrar(browser, "sinPermiso");
  await expect(
    p.getByRole("heading", { name: "Sin acceso a las tareas de desarrollo" }),
  ).toBeVisible();
  await captura(p, "UAT-14", "-a-sin-permiso");
  const q = await entrar(browser, "suplantada");
  await expect(q.getByText("Suplantación de solo lectura.")).toBeVisible();
  await expect(q.getByRole("button", { name: "Nueva tarea" })).toBeDisabled();
  await captura(q, "UAT-14", "-b-suplantacion");
});

caso("UAT-15", async ({ browser }) => {
  const id = consulta(`select id from desarrollo.tareas where titulo = '${TITULO}'`);
  const r = cli("comentar", id, "--texto", "Publicado y revisado por la IA.");
  expect(r.salida).toContain("DES-0001");
  expect(r.codigo).toBe(0);
  const negado = cli("aprobar", id);
  expect(negado.codigo).toBe(2);
  expect(negado.salida).toContain("solo lo hacen personas");
  const p = await entrar(browser, "admin");
  await p.getByRole("button", { name: /^Aprobadas: 1 tarea/ }).click();
  const panel = await abrirDetalle(p, TITULO);
  const comentarios = panel.locator("details", { hasText: "Comentarios" }).last();
  if (!(await comentarios.evaluate((e) => (e as HTMLDetailsElement).open))) {
    await comentarios.locator("summary").first().click();
  }
  const texto = comentarios.getByText("Publicado y revisado por la IA.");
  await expect(texto).toBeVisible();
  await expect(comentarios.getByText("IA · IA de prueba").first()).toBeVisible();
  await texto.scrollIntoViewIfNeeded();
  await captura(p, "UAT-15");
});

caso("UAT-16", async ({ browser }) => {
  const fichero = join(RESULTADOS, "panel.html");
  const r = cli("panel", "--salida", fichero, "--titulo", "Reunión de seguimiento");
  expect(r.codigo, r.salida).toBe(0);
  const html = readFileSync(fichero, "utf8");
  for (const nombre of ["Persona Prueba02", "Tramitadora 1", "Desarrollador 1"]) {
    expect(html).not.toContain(nombre);
  }
  const contexto = await browser.newContext({
    offline: true,
    viewport: { width: 1366, height: 900 },
  });
  const p = await contexto.newPage();
  await p.goto(`file:///${fichero.replaceAll("\\", "/")}`);
  await expect(p.getByRole("heading", { name: "Reunión de seguimiento" })).toBeVisible();
  await expect(p.getByText(TITULO)).toBeVisible();
  await expect(p.getByText(AJENA)).toBeVisible();
  await captura(p, "UAT-16");
});
