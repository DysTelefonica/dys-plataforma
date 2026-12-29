import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import {
  abrirDetalle,
  api,
  captura,
  cli,
  columna,
  consulta,
  crearEnPrueba,
  dedo,
  entrar,
  entrarMovil,
  guardado,
  pantalla,
  pegar,
  RESULTADOS,
  subirPantallazo,
  tarjeta,
} from "./ayudas.js";
import { CASOS } from "./casos.js";

const ROJO: [number, number, number] = [214, 69, 65];
const VERDE: [number, number, number] = [46, 139, 87];
const TITULO = "Mostrar la fecha de renovación en la lista";
const AJENA = "Ordenar los bienes por fecha de alta";
const MAL = "La fecha sale sin el año";
const DE_IA = "Avisar de las licencias que caducan";
const DOS_RONDAS = "Ordenar las licencias por proveedor";
const SIN_SUBIR = "Mostrar el número de puestos";
const CON_ERROR = "Mostrar el proveedor en la ficha";
const MOTIVO_RETIRADA = "Subí la captura de otra tarea";
const PROPIA = "Mostrar el estado de cada licencia";
const SOLO_AUTORIA =
  "Solo puede aprobarla o rechazarla quien la propuso o la administración general.";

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
  // La Lanzadera no cuenta las aplicaciones: la cabecera conserva su enlace de siempre.
  const p = await entrar(browser, "sinPermiso", "", "no-esta");
  await expect(
    p.getByRole("heading", { name: "Sin acceso a las tareas de desarrollo" }),
  ).toBeVisible();
  await expect(p.getByRole("link", { name: "Volver a la Lanzadera" })).toHaveAttribute("href", "/");
  await captura(p, "UAT-14", "-a-sin-permiso");
  const q = await entrar(browser, "suplantada");
  await expect(q.getByText("Suplantación de solo lectura.")).toBeVisible();
  await expect(q.getByRole("link", { name: "Salir o actuar desde la Lanzadera" })).toHaveAttribute(
    "href",
    "/",
  );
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
  // El CLI se niega antes de llamar: también tiene que negarse el servidor, con una tarea que sí se podría aprobar.
  const otra = await crearEnPrueba(p, DE_IA);
  const antes = guardado(otra);
  const base = `${process.env.UAT_URL_admin}/desarrollo/api`;
  const json = { "content-type": "application/json" };
  const token = await fetch(`${base}/token`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ client_id: "ia-uat", client_secret: process.env.UAT_SECRETO }),
  });
  expect(token.status).toBe(200);
  const { access_token } = (await token.json()) as { access_token: string };
  const directo = await fetch(`${base}/tareas/${otra}/ficha`, {
    method: "POST",
    headers: { ...json, authorization: `Bearer ${access_token}` },
    body: JSON.stringify({ ronda: 1, resultado: "aprobada", probado: "Probado por la IA." }),
  });
  expect(directo.status).toBe(403);
  expect(guardado(otra)).toBe(antes);
  await p.reload();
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

caso("UAT-17", async ({ browser }) => {
  const admin = await entrar(browser, "admin");
  const p = await entrar(browser, "tramitadora");
  // La da de alta quien la prueba: solo quien propuso la tarea, o la administración, envía su ficha.
  const id = await crearEnPrueba(admin, DOS_RONDAS, p);
  await p.reload();
  await tarjeta(p, DOS_RONDAS).getByRole("button", { name: "Probar" }).click();
  const f = p.getByRole("dialog", { name: DOS_RONDAS });
  await f.getByRole("radio", { name: "Aprobar" }).check();
  await f.getByLabel(/Qué ha probado/).fill("Probé la ronda 1");
  await pegar(p, pantalla(ROJO));
  await expect(f.getByText("1 de 10").first()).toBeVisible();
  // Mientras tanto, otra persona la rechaza y vuelve a prueba en la ronda 2.
  const ficha = { ronda: 1, resultado: "rechazada", probado: "Probado.", mal: "Falta el orden." };
  for (const [ruta, cuerpo] of [
    ["ficha", ficha],
    ["vinculos", { tipo: "issue", numero: 61 }],
    ["vinculos", { tipo: "pr", numero: 71 }],
    ["mover", { a: "prueba" }],
  ] as const) {
    expect((await api(admin, "POST", `/tareas/${id}/${ruta}`, cuerpo)).estado).toBeLessThan(300);
  }
  const antes = guardado(id);
  await f.getByRole("button", { name: "Enviar la ficha" }).click();
  await expect(f.getByText("La tarea está ahora en la ronda 2.").first()).toBeVisible();
  await expect(f.getByLabel(/Qué ha probado/)).toHaveValue("Probé la ronda 1");
  await expect(f.getByRole("button", { name: "Enviar la ficha" })).toBeDisabled();
  // Con otra ronda, reintentar no serviría: no se propone.
  await expect(f.getByText(/Reintente el envío/)).toHaveCount(0);
  await captura(p, "UAT-17");
  expect(guardado(id)).toBe(antes);
  // Lo mismo sin pantallazo, directo a la ficha.
  const directa = { ronda: 1, resultado: "aprobada", probado: "Probé la ronda 1" };
  expect((await api(p, "POST", `/tareas/${id}/ficha`, directa)).estado).toBe(409);
  expect(guardado(id)).toBe(antes);
});

caso("UAT-18", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  const subidas = "**/api/tareas/*/pantallazos*";
  await p.route(subidas, (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await p.getByRole("button", { name: "Nueva tarea" }).click();
  const d = p.getByRole("dialog", { name: "Nueva tarea" });
  await pegar(p, pantalla(VERDE));
  await d.getByLabel("Título").fill(SIN_SUBIR);
  await d.getByLabel("Descripción").fill("Falta el número de puestos de cada licencia.");
  await d.getByRole("button", { name: "Crear la tarea" }).click();
  const creada = p.getByRole("dialog", { name: /^Tarea DES-\d+ creada/ });
  await expect(creada.getByText("No se han podido subir todos los pantallazos.")).toBeVisible();
  await p.unroute(subidas);
  let envios = 0;
  await p.route(subidas, async (r) => {
    envios++;
    await new Promise((listo) => setTimeout(listo, 700));
    await r.continue();
  });
  await creada.getByRole("button", { name: "Reintentar la subida" }).dblclick();
  await expect(creada.getByRole("button", { name: "Subiendo…" })).toBeDisabled();
  await expect(creada.getByText(/^Subida completada/)).toBeVisible();
  await captura(p, "UAT-18");
  expect(envios).toBe(1);
  expect(
    consulta(
      `select count(*) from desarrollo.pantallazos p join desarrollo.tareas t on t.id = p.tarea_id where t.titulo = '${SIN_SUBIR}'`,
    ),
  ).toBe("1");
});

caso("UAT-19", async ({ browser }) => {
  const p = await entrar(browser, "tramitadora");
  await tarjeta(p, DOS_RONDAS).getByRole("button", { name: "Probar" }).click();
  const f = p.getByRole("dialog", { name: DOS_RONDAS });
  await f.getByLabel(/Qué ha probado/).fill("Texto a medias");
  await p.route("**/desarrollo/api/**", (r) =>
    r.fulfill({ status: 401, json: { error: "Sesión no iniciada." } }),
  );
  // Los datos se consideran recientes 15 s: hasta entonces, volver a la pestaña no los recarga.
  await p.waitForTimeout(15_500);
  await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await expect(f.getByText("Su sesión ha caducado.", { exact: false })).toBeVisible();
  await expect(f.getByLabel(/Qué ha probado/)).toHaveValue("Texto a medias");
  await captura(p, "UAT-19");
});

caso("UAT-20", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const panel = await abrirDetalle(p, DOS_RONDAS);
  await panel.getByRole("button", { name: "Mover a…" }).click();
  await p.getByRole("button", { name: "Abrir la ficha de prueba" }).click();
  await expect(p.getByRole("heading", { name: /^Ficha de prueba/ })).toBeVisible();
  await captura(p, "UAT-20");
});

caso("UAT-32", async ({ browser }) => {
  const p = await entrar(browser, "admin", "tareas/inventario");
  const selector = p.getByRole("button", { name: /^Aplicación:/ });
  await expect(selector).toContainText("Inventario");
  await expect(tarjeta(p, AJENA)).toBeVisible();
  await captura(p, "UAT-32", "-a-pedida");
  // El enlace no cambia lo recordado: sin él se ven todas.
  await p.goto("/desarrollo/");
  await expect(selector).toContainText("Todas");
  // Y elegir otra en pantalla manda sobre el enlace, también al recargar.
  await p.goto("/desarrollo/tareas/inventario");
  await selector.click();
  await p
    .getByRole("group", { name: "Elegir aplicación" })
    .getByRole("button", { name: /^Licencias/ })
    .click();
  await expect(p).toHaveURL(/\/desarrollo\/$/);
  await p.reload();
  await expect(selector).toContainText("Licencias");

  const q = await entrar(browser, "tramitadora", "tareas/inventario");
  await expect(q.getByRole("heading", { level: 1 })).toHaveText(
    "Sin acceso a las tareas de esta aplicación",
  );
  await expect(q.getByRole("article")).toHaveCount(0);
  await captura(q, "UAT-32", "-b-sin-acceso");
  await q.getByRole("link", { name: "Ver las tareas a las que tiene acceso" }).click();
  await expect(q.getByRole("heading", { level: 1 })).toHaveText(/Licencias/);
});

caso("UAT-33", async ({ browser }) => {
  const p = await entrar(browser, "admin");
  const alta = await api(p, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo: CON_ERROR,
    descripcion: "Una tarea con dos capturas, una de ellas subida por error.",
  });
  expect(alta.estado, JSON.stringify(alta.cuerpo)).toBe(201);
  const id: number = alta.cuerpo.id;
  const equivocado = await subirPantallazo(p, id, pantalla(ROJO));
  await subirPantallazo(p, id, pantalla(VERDE));
  await p.reload();
  const panel = await abrirDetalle(p, CON_ERROR);
  const lista = panel.getByRole("list", { name: "Pantallazos de la propuesta" });
  await expect(panel.getByText("(2 de 10)")).toBeVisible();
  await lista.getByRole("button", { name: "Ampliar el pantallazo 1 de 2 (propuesta)" }).click();
  const visor = p.getByRole("dialog", { name: /^Pantallazo 1 de 2/ });
  await visor.getByRole("button", { name: "Retirar pantallazo…" }).click();
  const d = p.getByRole("dialog", { name: /^Retirar el pantallazo 1/ });
  await expect(
    d.getByText(
      "El fichero se borra y no se puede recuperar desde aquí. Las copias de seguridad anteriores lo conservan.",
    ),
  ).toBeVisible();
  await expect(d.getByText("No escriba en el motivo los datos que quiere retirar.")).toBeVisible();
  // Sin motivo no se retira y no cambia nada.
  const antes = guardado(id);
  await d.getByRole("button", { name: "Retirar el pantallazo", exact: true }).click();
  await expect(d.getByLabel("Motivo")).toHaveAttribute("aria-invalid", "true");
  expect(guardado(id)).toBe(antes);
  await captura(d, "UAT-33", "-a-dialogo");
  await d.getByLabel("Motivo").fill(MOTIVO_RETIRADA);
  await d.getByRole("button", { name: "Retirar el pantallazo", exact: true }).click();
  await expect(d).toBeHidden();
  await expect(visor).toBeHidden();

  // En su sitio, «Pantallazo retirado» con la fecha; el otro sigue, con su imagen.
  await expect(lista.getByText("Pantallazo retirado")).toBeVisible();
  // El foco del teclado queda ahí, no se pierde.
  await expect(lista.getByText("Pantallazo retirado")).toBeFocused();
  await expect(lista).toContainText(/Pantallazo 1 · \d{1,2} [a-z]{3} \d{4}/);
  await expect(lista.getByRole("button", { name: /^Ampliar el pantallazo/ })).toHaveCount(1);
  await expect(lista.locator("img")).toHaveCount(1);
  await expect
    .poll(() => lista.locator("img").evaluate((e) => (e as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(panel.getByText("(1 de 10)")).toBeVisible();
  // El historial dice quién y por qué, y no el nombre del fichero.
  const resumen = panel.locator("summary", { hasText: "Historial" });
  if (!(await resumen.locator("..").evaluate((e) => (e as HTMLDetailsElement).open))) {
    await resumen.click();
  }
  const linea = panel.locator("ol.tl li").first();
  await expect(linea).toContainText("Persona Prueba01");
  await expect(linea).toContainText(
    `Retiró un pantallazo de la propuesta. Motivo: ${MOTIVO_RETIRADA}`,
  );
  await captura(p, "UAT-33", "-b-resultado");
  // Su dirección ya no lo sirve, y queda marcado en la base.
  const servido = await api(p, "GET", `/tareas/${id}/pantallazos/${equivocado}`);
  expect(servido.estado).toBe(404);
  expect(servido.cuerpo).toEqual({ error: "El pantallazo se ha retirado." });
  expect(
    consulta(
      `select count(*) from desarrollo.pantallazos where tarea_id = ${id} and retirado_en is not null`,
    ),
  ).toBe("1");
});

caso("UAT-34", async ({ browser }) => {
  const id = consulta(`select id from desarrollo.tareas where titulo = '${CON_ERROR}'`);
  const vigente = consulta(
    `select id from desarrollo.pantallazos where tarea_id = ${id} and retirado_en is null`,
  );
  for (const quien of ["tramitadora", "tramitadoraActuada"] as const) {
    const p = await entrar(browser, quien);
    const panel = await abrirDetalle(p, CON_ERROR);
    const lista = panel.getByRole("list", { name: "Pantallazos de la propuesta" });
    await lista.getByRole("button", { name: "Ampliar el pantallazo 2 de 2 (propuesta)" }).click();
    const visor = p.getByRole("dialog", { name: /^Pantallazo 2 de 2/ });
    await expect(visor.getByRole("img")).toBeVisible();
    await expect(visor.getByRole("button", { name: "Cerrar" })).toBeVisible();
    await expect(visor.getByRole("button", { name: /^Retirar pantallazo/ })).toHaveCount(0);
    await captura(visor, "UAT-34", quien === "tramitadora" ? "-a-tramitadora" : "-b-suplantando");
  }
  // Y el servidor tampoco lo admite a quien tramita: 403 y no cambia nada.
  const t = await entrar(browser, "tramitadora");
  const antes = guardado(id);
  const r = await api(t, "POST", `/tareas/${id}/pantallazos/${vigente}/retirar`, {
    motivo: "No debería poder.",
  });
  expect(r.estado).toBe(403);
  expect(guardado(id)).toBe(antes);
});

caso("UAT-35", async ({ browser }) => {
  const id = consulta(`select id from desarrollo.tareas where titulo = '${CON_ERROR}'`);
  const vigente = consulta(
    `select id from desarrollo.pantallazos where tarea_id = ${id} and retirado_en is null`,
  );
  const p = await entrar(browser, "admin");
  const panel = await abrirDetalle(p, CON_ERROR);
  const lista = panel.getByRole("list", { name: "Pantallazos de la propuesta" });
  await lista.getByRole("button", { name: "Ampliar el pantallazo 2 de 2 (propuesta)" }).click();
  const visor = p.getByRole("dialog", { name: /^Pantallazo 2 de 2/ });
  await visor.getByRole("button", { name: "Retirar pantallazo…" }).click();
  const d = p.getByRole("dialog", { name: /^Retirar el pantallazo 2/ });
  await d.getByLabel("Motivo").fill("También era de otra tarea");
  // Mientras tanto, desde otra ventana.
  const otra = await entrar(browser, "admin");
  const r = await api(otra, "POST", `/tareas/${id}/pantallazos/${vigente}/retirar`, {
    motivo: "Se adelanta otra persona",
  });
  expect(r.estado).toBe(200);
  const antes = guardado(id);
  await d.getByRole("button", { name: "Retirar el pantallazo", exact: true }).click();
  await expect(p.getByText(/El pantallazo ya está retirado/).last()).toBeVisible();
  await expect(d).toBeHidden();
  await expect(visor).toBeHidden();
  await expect(lista.getByText("Pantallazo retirado")).toHaveCount(2);
  await expect(lista.locator("img")).toHaveCount(0);
  await expect(panel.getByText("(0 de 10)")).toBeVisible();
  await captura(p, "UAT-35");
  expect(guardado(id)).toBe(antes);
});

caso("UAT-42", async ({ browser }) => {
  const titulo = "Tarjeta para arrastrar";
  const admin = await entrar(browser, "admin");
  const alta = await api(admin, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo,
    descripcion: "Una sola tarjeta a la vista.",
  });
  expect(alta.estado).toBe(201);
  await admin.reload();
  await admin.getByLabel("Buscar tareas").fill(titulo);
  await expect(admin.locator(".kc")).toHaveCount(1);

  /** Ratón de verdad: del título de la tarjeta al fondo de la ventana, dentro de la columna. */
  const soltarAbajo = async (destino: string) => {
    const boton = tarjeta(admin, titulo).getByRole("button", { name: titulo });
    const de = await boton.boundingBox();
    const a = await columna(admin, destino).boundingBox();
    if (!de || !a) throw new Error("Sin sitio en pantalla");
    await admin.mouse.move(de.x + 20, de.y + 8);
    await admin.mouse.down();
    await admin.mouse.move(de.x + 30, de.y + 18, { steps: 4 });
    await admin.mouse.move(a.x + a.width / 2, 840, { steps: 25 });
    await admin.mouse.up();
  };
  // Con la lista de una columna final abierta, las demás no se encogen.
  await admin.getByRole("button", { name: /^Aprobadas:/ }).click();
  // Una columna a la que no se llega por el paso normal abre el diálogo del movimiento libre, no un aviso.
  const d = admin.getByRole("dialog", { name: /^Mover DES-/ });
  await soltarAbajo("Para prueba");
  await expect(d.getByRole("radio", { name: "Para prueba" })).toBeChecked();
  await expect(d.locator("#mv-libre")).toContainText("Movimiento de administración");
  await d.getByRole("button", { name: "Cancelar" }).click();
  await expect(d).toBeHidden();
  await soltarAbajo("Planificadas");
  await expect(d.getByRole("radio", { name: "Planificadas" })).toBeChecked();
  await captura(admin, "UAT-42", "-raton");
  await d.getByRole("button", { name: "Cancelar" }).click();

  await admin.setViewportSize({ width: 390, height: 844 });
  await tarjeta(admin, titulo)
    .getByRole("button", { name: /^Mover DES-/ })
    .click();
  await d.getByLabel("Fecha prevista").fill("2027-01-20");
  await d.getByLabel("Motivo").fill("Entrega");
  await d.getByRole("button", { name: "Confirmar" }).click();
  const aviso = admin.getByText(/^DES-\d+ está ahora en «Planificadas»\.$/);
  await expect(aviso).toBeVisible();
  const caja = await aviso.boundingBox();
  expect(caja?.height).toBeLessThan(50);
  expect((caja?.x ?? -1) >= 0 && (caja?.x ?? 0) + (caja?.width ?? 999) <= 390).toBe(true);
  await captura(admin, "UAT-42", "-movil");
});

caso("UAT-43", async ({ browser }) => {
  const titulo = "Tarjeta para el dedo";
  const admin = await entrarMovil(browser, "admin");
  const alta = await api(admin, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo,
    descripcion: "Una sola tarjeta a la vista, para moverla con el dedo.",
  });
  expect(alta.estado).toBe(201);
  const id: number = alta.cuerpo.id;
  await admin.reload();
  await admin.getByLabel("Buscar tareas").fill(titulo);
  await expect(admin.locator(".kc")).toHaveCount(1);
  const dialogos = admin.getByRole("dialog");
  const lista = admin.locator(".bw");
  const desplazado = () => lista.evaluate((e) => e.scrollLeft);
  const columnaGuardada = () => consulta(`select columna from desarrollo.tareas where id = ${id}`);
  const antes = guardado(id);
  const finger = await dedo(admin);
  /** Un punto de la tarjeta que no es un botón, con la página y el tablero al principio. */
  const agarre = async () => {
    await admin.evaluate(() => window.scrollTo(0, 0));
    await lista.evaluate((e) => e.scrollTo(0, 0));
    const caja = await tarjeta(admin, titulo).locator(".code").boundingBox();
    if (!caja) throw new Error("Sin sitio en pantalla");
    return { x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 };
  };
  const levantada = admin.locator(".kc[data-alzada]");
  /** Lleva el dedo al borde derecho hasta que la columna pasa bajo el punto `x`, y lo deja allí. */
  const hastaColumna = async (nombre: string, x: number) => {
    await finger.mover(360, 500);
    await expect
      .poll(
        async () => {
          const c = await columna(admin, nombre).boundingBox();
          return !!c && c.x < x - 3 && c.x + c.width > x + 3;
        },
        { intervals: [25], timeout: 15_000 },
      )
      .toBe(true);
    await finger.mover(x, 500, 1);
  };

  // Tocar sigue abriendo la tarjeta.
  const t = await tarjeta(admin, titulo).getByRole("button", { name: titulo }).boundingBox();
  if (!t) throw new Error("Sin sitio en pantalla");
  await finger.tocar(t.x + 10, t.y + 6);
  await expect(admin.getByRole("dialog", { name: titulo })).toBeVisible();
  await admin.keyboard.press("Escape");
  await expect(dialogos).toHaveCount(0);

  // Un deslizamiento rápido solo desplaza el tablero.
  const { x, y } = await agarre();
  expect(await desplazado()).toBe(0);
  await finger.bajar(x, y);
  await finger.mover(x - 160, y, 8);
  await finger.subir();
  await expect.poll(desplazado).toBeGreaterThan(0);
  await expect(levantada).toHaveCount(0);
  await expect(dialogos).toHaveCount(0);
  expect(await columnaGuardada()).toBe("backlog");

  // Soltar fuera de cualquier columna no cambia nada.
  const origen = await agarre();
  const cabecera = await admin.getByRole("heading", { level: 1 }).boundingBox();
  if (!cabecera) throw new Error("Sin sitio en pantalla");
  await finger.bajar(origen.x, origen.y);
  await admin.waitForTimeout(700);
  await expect(levantada).toHaveCount(1);
  await finger.mover(cabecera.x + 40, cabecera.y + cabecera.height / 2, 12);
  await admin.waitForTimeout(800); // La captura, con el cuadro ya asentado.
  await captura(admin, "UAT-43", "-a-levantada");
  await finger.subir();
  await expect(levantada).toHaveCount(0);
  await admin.waitForTimeout(400);
  await expect(dialogos).toHaveCount(0);
  expect(await columnaGuardada()).toBe("backlog");
  expect(guardado(id)).toBe(antes);

  // Cerca del borde inferior de la ventana se desplaza la página; soltar en la columna de origen no cambia nada.
  const bajo = await agarre();
  await finger.bajar(bajo.x, bajo.y);
  await admin.waitForTimeout(700);
  await expect(levantada).toHaveCount(1);
  await finger.mover(60, 830, 10);
  await expect.poll(() => admin.evaluate(() => scrollY), { intervals: [50] }).toBeGreaterThan(40);
  await finger.subir();
  await expect(levantada).toHaveCount(0);
  await expect(dialogos).toHaveCount(0);
  expect(guardado(id)).toBe(antes);

  // Ya sobre otra columna, un segundo dedo, el sistema o Escape la devuelven a su sitio sin preguntar nada.
  const cancelaciones: { cancelar: () => Promise<void>; sigueElDedo: boolean }[] = [
    { cancelar: () => finger.otroDedo(60, 700), sigueElDedo: true },
    { cancelar: () => finger.interrumpir(), sigueElDedo: false },
    { cancelar: () => admin.keyboard.press("Escape"), sigueElDedo: true },
  ];
  for (const { cancelar, sigueElDedo } of cancelaciones) {
    const punto = await agarre();
    await finger.bajar(punto.x, punto.y);
    await admin.waitForTimeout(700);
    await finger.mover(300, 600, 8);
    await expect(columna(admin, "Planificadas")).toHaveAttribute("data-sobre", "true");
    await cancelar();
    await expect(levantada).toHaveCount(0);
    if (sigueElDedo) await finger.subir();
    await admin.waitForTimeout(300);
    await expect(dialogos).toHaveCount(0);
    expect(guardado(id)).toBe(antes);
  }

  // Un destino fuera del paso normal: se abre el diálogo del movimiento libre, entero dentro de la pantalla, y la tarea
  // sigue donde estaba mientras no se confirme.
  const segundo = await agarre();
  await finger.bajar(segundo.x, segundo.y);
  await admin.waitForTimeout(700);
  await expect(levantada).toHaveCount(1);
  await hastaColumna("Para prueba", 200);
  await expect(columna(admin, "Para prueba")).toHaveAttribute("data-sobre", "true");
  await finger.subir();
  const libre = admin.getByRole("dialog", { name: /^Mover DES-/ });
  await expect(libre.getByRole("radio", { name: "Para prueba" })).toBeChecked();
  const nota = libre.locator("#mv-libre");
  await expect(nota).toContainText("de «Propuestas» a «Para prueba»");
  const caja = await nota.boundingBox();
  expect(caja && caja.x >= 0 && caja.x + caja.width <= 390).toBe(true);
  await captura(admin, "UAT-43", "-b-dialogo-libre");
  expect(await columnaGuardada()).toBe("backlog");
  expect(guardado(id)).toBe(antes);
  await libre.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogos).toHaveCount(0);
  expect(guardado(id)).toBe(antes);

  // Un paso permitido en una columna que no se veía: se llega con el borde y se abre el diálogo de siempre.
  const otra = await agarre();
  await finger.bajar(otra.x, otra.y);
  await admin.waitForTimeout(700);
  await expect(levantada).toHaveCount(1);
  await finger.mover(360, 500, 8);
  await expect
    .poll(() => lista.evaluate((e) => e.scrollLeft + e.clientWidth >= e.scrollWidth - 1), {
      intervals: [50],
    })
    .toBe(true);
  await finger.mover(352, 500, 1);
  await expect(columna(admin, "Descartadas")).toHaveAttribute("data-sobre", "true");
  await captura(admin, "UAT-43", "-c-borde");
  await finger.subir();
  const d = admin.getByRole("dialog", { name: /^Mover DES-/ });
  await expect(d.getByRole("radio", { name: "Descartadas" })).toBeChecked();
  await captura(admin, "UAT-43", "-d-dialogo");
  await d.getByLabel("Motivo").fill("Ya no hace falta");
  await d.getByRole("button", { name: "Confirmar" }).click();
  await expect(admin.getByText(/^DES-\d+ está ahora en «Descartadas»\.$/)).toBeVisible();
  expect(await columnaGuardada()).toBe("descartada");
  await captura(admin, "UAT-43", "-e-hecho");
});

caso("UAT-44", async ({ browser }) => {
  const admin = await entrar(browser, "admin");
  const nueva = async (titulo: string, hasta: "backlog" | "planificada" | "prueba") => {
    if (hasta === "prueba") return crearEnPrueba(admin, titulo);
    const alta = await api(admin, "POST", "/tareas", {
      aplicacion: "licencias",
      titulo,
      descripcion: "Tarea para mover sin pasar por el paso normal.",
    });
    expect(alta.estado).toBe(201);
    const id: number = alta.cuerpo.id;
    if (hasta === "planificada") {
      const r = await api(admin, "POST", `/tareas/${id}/planificar`, {
        fechaPrevista: "2027-01-20",
        motivo: "Entrega",
      });
      expect(r.estado, JSON.stringify(r.cuerpo)).toBeLessThan(300);
    }
    return id;
  };
  const columnaDe = (id: number) =>
    consulta(`select columna from desarrollo.tareas where id = ${id}`);
  /** Deja a la vista solo la tarjeta del título. */
  const aislar = async (p: Page, titulo: string) => {
    await p.reload();
    await p.getByLabel("Buscar tareas").fill(titulo);
    await expect(p.locator(".kc")).toHaveCount(1);
  };
  /** Ratón de verdad: del título de la tarjeta a la parte baja de la columna de destino. */
  const arrastrar = async (p: Page, titulo: string, destino: string) => {
    const de = await tarjeta(p, titulo).getByRole("button", { name: titulo }).boundingBox();
    const a = await columna(p, destino).boundingBox();
    if (!de || !a) throw new Error("Sin sitio en pantalla");
    await p.mouse.move(de.x + 20, de.y + 8);
    await p.mouse.down();
    await p.mouse.move(de.x + 30, de.y + 18, { steps: 4 });
    await p.mouse.move(a.x + a.width / 2, Math.min(840, a.y + a.height - 10), { steps: 25 });
    await p.mouse.up();
  };
  const dialogo = admin.getByRole("dialog", { name: /^Mover DES-/ });
  const libre = dialogo.locator("#mv-libre");
  const mover = dialogo.getByRole("button", { name: "Mover sin esos datos" });
  const historial = async (panel: Locator) => {
    const resumen = panel.locator("summary", { hasText: "Historial" });
    if (!(await resumen.locator("..").evaluate((e) => (e as HTMLDetailsElement).open))) {
      await resumen.click();
    }
    return panel.locator("ol.tl li").first();
  };

  // De planificada a desarrollo sin issue: avisa de lo que falta, se confirma y el historial lo cuenta.
  const t1 = "Saltar a desarrollo sin issue";
  const id1 = await nueva(t1, "planificada");
  await aislar(admin, t1);
  await arrastrar(admin, t1, "En desarrollo");
  await expect(dialogo.getByRole("radio", { name: "En desarrollo" })).toBeChecked();
  await expect(libre).toContainText("de «Planificadas» a «En desarrollo»");
  await expect(libre).toContainText("La issue de la ronda.");
  await captura(admin, "UAT-44", "-a-dialogo");
  await mover.click();
  await expect(
    admin.getByText(
      /^DES-\d+ está ahora en «En desarrollo»\. Se ha movido sin 1 dato que pide el paso normal\.$/,
    ),
  ).toBeVisible();
  expect(columnaDe(id1)).toBe("desarrollo");
  const panel1 = await abrirDetalle(admin, t1);
  await expect(await historial(panel1)).toContainText(
    "La administración movió la tarea de «Planificadas» a «En desarrollo» (ronda 1). Avisos: La ronda en curso no tiene ninguna issue vinculada.",
  );
  await admin.keyboard.press("Escape");

  // De prueba a aprobada sin ficha: la ficha sigue siendo el primer camino y el resultado no es una prueba superada.
  const t2 = "Aprobar sin ficha de prueba";
  const id2 = await nueva(t2, "prueba");
  await aislar(admin, t2);
  await arrastrar(admin, t2, "Aprobadas");
  await expect(dialogo.getByRole("button", { name: "Abrir la ficha de prueba" })).toBeVisible();
  await expect(dialogo.getByRole("radio", { name: "Aprobadas" })).toBeChecked();
  await expect(libre).toContainText("La ficha de prueba aprobada.");
  await expect(libre).toContainText("«aprobada por administración, sin ficha»");
  await expect(libre).toContainText("no cuenta como una prueba superada");
  await captura(admin, "UAT-44", "-b-aprobar-sin-ficha");
  await mover.click();
  await expect(
    admin.getByText(/^DES-\d+ está ahora en «Aprobadas»\. Se ha movido sin 1 dato/),
  ).toBeVisible();
  expect(columnaDe(id2)).toBe("aprobada");
  await expect(tarjeta(admin, t2)).toContainText("Aprobada por administración, sin ficha");
  await tarjeta(admin, t2).scrollIntoViewIfNeeded();
  await captura(admin, "UAT-44", "-c-tarjeta");
  const panel2 = await abrirDetalle(admin, t2);
  await expect(panel2).toContainText("no como una prueba superada");
  await captura(admin, "UAT-44", "-d-panel");
  const ronda = panel2.locator("details.rnd", { hasText: "Ronda 1" });
  if (!(await ronda.evaluate((e) => (e as HTMLDetailsElement).open))) {
    await ronda.locator("summary").click();
  }
  await expect(ronda).toContainText("Cerrada sin ficha");
  await expect(ronda).toContainText("Cerrada al mover la tarea a «Aprobadas».");
  await expect(await historial(panel2)).toContainText(
    "La administración movió la tarea de «Para prueba» a «Aprobadas». Aprobada por administración, sin ficha. Avisos: La última ronda no tiene ficha de prueba aprobada.",
  );
  await ronda.scrollIntoViewIfNeeded();
  await captura(admin, "UAT-44", "-d-ronda-cerrada");
  await admin.keyboard.press("Escape");

  // De aprobada otra vez a prueba: nace una ronda nueva y la ficha de siempre funciona.
  await arrastrar(admin, t2, "Para prueba");
  await expect(dialogo.getByRole("radio", { name: "Para prueba" })).toBeChecked();
  await expect(libre).toContainText("Una PR en la ronda.");
  await mover.click();
  await expect(admin.getByText(/^DES-\d+ está ahora en «Para prueba»\./)).toBeVisible();
  expect(columnaDe(id2)).toBe("prueba");
  expect(consulta(`select count(*) from desarrollo.rondas where tarea_id = ${id2}`)).toBe("2");
  // Aprobar exige una PR en la ronda nueva: se registra antes de probar.
  const pr2 = await api(admin, "POST", `/tareas/${id2}/vinculos`, { tipo: "pr", numero: 903 });
  expect(pr2.estado, JSON.stringify(pr2.cuerpo)).toBe(201);
  await aislar(admin, t2);
  await tarjeta(admin, t2).getByRole("button", { name: "Probar", exact: true }).click();
  const ficha = admin.getByRole("dialog", { name: t2 });
  await ficha.getByRole("radio", { name: "Aprobar" }).check();
  await ficha.getByLabel(/Qué ha probado/).fill("Se comprueba con normalidad");
  await ficha.getByRole("button", { name: "Enviar la ficha" }).click();
  await ficha.getByRole("button", { name: "Volver al tablero" }).click();
  expect(columnaDe(id2)).toBe("aprobada");
  await expect(tarjeta(admin, t2)).not.toContainText("Aprobada por administración");

  // Con su PR pero sin poder leer la versión: el paso normal se rechaza y el mismo diálogo deja moverla sin ese dato.
  const t5 = "Pasar a prueba sin versión legible";
  const alta5 = await api(admin, "POST", "/tareas", {
    aplicacion: "inventario",
    titulo: t5,
    descripcion: "Su aplicación no dice qué versión tiene.",
  });
  const id5: number = alta5.cuerpo.id;
  for (const [ruta, cuerpo] of [
    ["planificar", { fechaPrevista: "2027-01-20", motivo: "Entrega" }],
    ["vinculos", { tipo: "issue", numero: 901 }],
    ["vinculos", { tipo: "pr", numero: 902 }],
  ] as const) {
    const r = await api(admin, "POST", `/tareas/${id5}/${ruta}`, cuerpo);
    expect(r.estado, JSON.stringify(r.cuerpo)).toBeLessThan(300);
  }
  await aislar(admin, t5);
  await arrastrar(admin, t5, "Para prueba");
  await expect(libre).toHaveCount(0);
  await dialogo.getByRole("button", { name: "Confirmar el movimiento" }).click();
  await expect(dialogo.getByRole("alert").filter({ hasText: "versión" })).toBeVisible();
  expect(columnaDe(id5)).toBe("desarrollo");
  await expect(libre).toContainText("La versión desplegada.");
  await captura(admin, "UAT-44", "-g-sin-version");
  await mover.click();
  await expect(
    admin.getByText(/^DES-\d+ está ahora en «Para prueba»\. Se ha movido/),
  ).toBeVisible();
  expect(columnaDe(id5)).toBe("prueba");

  // Otra persona se adelanta: se enseña su motivo, se refresca el tablero y no cambia nada.
  const t3 = "Mover cuando otra persona ya la movió";
  const id3 = await nueva(t3, "planificada");
  await aislar(admin, t3);
  await arrastrar(admin, t3, "En desarrollo");
  await expect(mover).toBeVisible();
  const otra = await entrar(browser, "admin");
  const antes = await api(otra, "POST", `/tareas/${id3}/recolocar`, {
    de: "planificada",
    a: "descartada",
  });
  expect(antes.estado).toBe(200);
  const guardada = guardado(id3);
  await mover.click();
  await expect(
    dialogo.getByText("La tarea ya no está en «Planificadas»: está en «Descartadas»."),
  ).toBeVisible();
  await expect(columna(admin, "Descartadas").getByRole("article", { name: t3 })).toBeVisible();
  expect(guardado(id3)).toBe(guardada);
  await captura(admin, "UAT-44", "-e-conflicto");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();

  // Quien tramita no ve «Mover a…» ni puede arrastrar, tampoco desde una columna final.
  const q = await entrar(browser, "tramitadora");
  for (const [titulo, columnaOrigen, destino] of [
    [t1, "desarrollo", "Planificadas"],
    [t2, "aprobada", "Para prueba"],
  ] as const) {
    await aislar(q, titulo);
    await expect(q.getByRole("button", { name: /^Mover / })).toHaveCount(0);
    await expect(tarjeta(q, titulo)).toHaveAttribute("draggable", "false");
    const id = titulo === t1 ? id1 : id2;
    await arrastrar(q, titulo, destino);
    await expect(q.getByRole("dialog")).toHaveCount(0);
    expect(columnaDe(id)).toBe(columnaOrigen);
  }

  // Con el dedo, en el móvil: el mismo diálogo.
  const t4 = "Mover con el dedo fuera del paso normal";
  const id4 = await nueva(t4, "backlog");
  const movil = await entrarMovil(browser, "admin");
  await movil.getByLabel("Buscar tareas").fill(t4);
  await expect(movil.locator(".kc")).toHaveCount(1);
  const lista = movil.locator(".bw");
  const finger = await dedo(movil);
  await movil.evaluate(() => window.scrollTo(0, 0));
  const agarre = await tarjeta(movil, t4).locator(".code").boundingBox();
  if (!agarre) throw new Error("Sin sitio en pantalla");
  await finger.bajar(agarre.x + agarre.width / 2, agarre.y + agarre.height / 2);
  await movil.waitForTimeout(700);
  await expect(movil.locator(".kc[data-alzada]")).toHaveCount(1);
  await finger.mover(360, 500);
  await expect
    .poll(
      async () => {
        const c = await columna(movil, "Para prueba").boundingBox();
        return !!c && c.x < 197 && c.x + c.width > 203;
      },
      { intervals: [25], timeout: 15_000 },
    )
    .toBe(true);
  await finger.mover(200, 500, 1);
  await expect(columna(movil, "Para prueba")).toHaveAttribute("data-sobre", "true");
  await finger.subir();
  const dMovil = movil.getByRole("dialog", { name: /^Mover DES-/ });
  await expect(dMovil.getByRole("radio", { name: "Para prueba" })).toBeChecked();
  const nota = dMovil.locator("#mv-libre");
  await expect(nota).toContainText("Una PR en la ronda.");
  await nota.scrollIntoViewIfNeeded();
  const caja = await nota.boundingBox();
  expect(caja && caja.x >= 0 && caja.x + caja.width <= 390).toBe(true);
  await captura(movil, "UAT-44", "-f-movil");
  await dMovil.getByRole("button", { name: "Mover sin esos datos" }).click();
  const aviso = movil.getByText(/^DES-\d+ está ahora en «Para prueba»\. Se ha movido sin/);
  await expect(aviso).toBeVisible();
  const cajaAviso = await aviso.boundingBox();
  expect(cajaAviso && cajaAviso.x >= 0 && cajaAviso.x + cajaAviso.width <= 390).toBe(true);
  expect(columnaDe(id4)).toBe("prueba");
  expect(await lista.count()).toBe(1);
});

caso("UAT-45", async ({ browser }) => {
  const admin = await entrar(browser, "admin");
  const ella = await entrar(browser, "tramitadora");
  const otra = await entrar(browser, "tramitadoraDos");
  const id = await crearEnPrueba(admin, PROPIA, ella);
  const sentencia = "La prueba quien la propuso: Persona Prueba02.";
  const ficha = { ronda: 1, resultado: "aprobada", probado: "Probado." };
  const rechazada = async (p: Page) => {
    const antes = guardado(id);
    const r = await api(p, "POST", `/tareas/${id}/ficha`, ficha);
    expect([r.estado, r.cuerpo.error]).toEqual([403, SOLO_AUTORIA]);
    expect(guardado(id)).toBe(antes);
  };
  for (const p of [admin, ella, otra]) await p.reload();

  // Quien la propuso ve el botón y ninguna frase; la administración también ve el botón.
  await expect(tarjeta(ella, PROPIA).getByRole("button", { name: "Probar" })).toBeVisible();
  await expect(tarjeta(ella, PROPIA).getByText("La prueba quien la propuso")).toHaveCount(0);
  await expect(tarjeta(admin, PROPIA).getByRole("button", { name: "Probar" })).toBeVisible();
  await captura(ella, "UAT-45", "-a-quien-propuso");

  // La otra persona no ve un botón que falla: ve quién tiene que probarla, en la tarjeta y en el panel.
  await expect(tarjeta(otra, PROPIA).getByRole("button", { name: "Probar" })).toHaveCount(0);
  await expect(tarjeta(otra, PROPIA).getByText(sentencia)).toBeVisible();
  await captura(columna(otra, "Para prueba"), "UAT-45", "-b-otra-persona");
  const panel = await abrirDetalle(otra, PROPIA);
  await expect(panel.getByText(sentencia)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Probar: enviar la ficha" })).toHaveCount(0);
  await captura(otra, "UAT-45", "-c-panel");
  await rechazada(otra);

  // Sin cuenta guardada (una tarea anterior, o de una IA): solo la administración.
  consulta(`update desarrollo.tareas set autor_id = null where id = ${id}`);
  await ella.reload();
  await expect(tarjeta(ella, PROPIA).getByRole("button", { name: "Probar" })).toHaveCount(0);
  await expect(
    tarjeta(ella, PROPIA).getByText("La prueba la hace la administración general."),
  ).toBeVisible();
  await captura(columna(ella, "Para prueba"), "UAT-45", "-d-sin-cuenta");
  await rechazada(ella);
  await admin.reload();
  await expect(tarjeta(admin, PROPIA).getByRole("button", { name: "Probar" })).toBeVisible();
  expect((await api(admin, "POST", `/tareas/${id}/ficha`, ficha)).estado).toBe(200);
  expect(consulta(`select columna from desarrollo.tareas where id = ${id}`)).toBe("aprobada");
});

caso("UAT-46", async ({ browser }) => {
  const SOLO_EDICION = "Solo puede editarla quien la propuso o la administración general.";
  const admin = await entrar(browser, "admin");
  const ella = await entrar(browser, "tramitadora");
  const otra = await entrar(browser, "tramitadoraDos");
  const boton = (p: Page | Locator) => p.getByRole("button", { name: "Editar la propuesta…" });
  const dialogoEditar = (p: Page) => p.getByRole("dialog", { name: /^Editar la propuesta DES-/ });
  const historial = async (panel: Locator) => {
    const resumen = panel.locator("summary", { hasText: "Historial" });
    if (!(await resumen.locator("..").evaluate((e) => (e as HTMLDetailsElement).open))) {
      await resumen.click();
    }
    return panel.locator("ol.tl li").first();
  };
  const alta = async (p: Page, titulo: string, descripcion: string, pantalla = "") => {
    const r = await api(p, "POST", "/tareas", {
      aplicacion: "licencias",
      titulo,
      descripcion,
      pantalla,
    });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
    return r.cuerpo.id as number;
  };

  const inicial = "Mostrar el saldo de cada contrato";
  const nuevo = "Mostrar el saldo pendiente de cada contrato";
  const descripcion =
    "Primera línea de la descripción.\nSegunda línea, con <b>etiquetas</b> que no son HTML.";
  const id = await alta(ella, inicial, descripcion, "Contratos");
  for (const p of [admin, ella, otra]) await p.reload();

  // Otra persona de la aplicación no ve el botón; su llamada directa es 403 y no cambia nada.
  const panelOtra = await abrirDetalle(otra, inicial);
  await expect(boton(panelOtra)).toHaveCount(0);
  await captura(otra, "UAT-46", "-a-otra-persona");
  const antes = guardado(id);
  const cuerpo = {
    titulo: nuevo,
    descripcion,
    pantalla: "Contratos",
    antes: { titulo: inicial, descripcion, pantalla: "Contratos" },
  };
  const ajena = await api(otra, "PUT", `/tareas/${id}`, cuerpo);
  expect([ajena.estado, ajena.cuerpo.error]).toEqual([403, SOLO_EDICION]);
  expect(guardado(id)).toBe(antes);
  await otra.keyboard.press("Escape");

  // Quien la propuso: el cuadro trae los tres campos rellenos, con la ayuda de crear.
  const panel = await abrirDetalle(ella, inicial);
  await expect(panel.getByText("Contratos", { exact: true })).toBeVisible();
  await boton(panel).click();
  const d = dialogoEditar(ella);
  await expect(d.getByLabel("Título")).toHaveValue(inicial);
  await expect(d.getByLabel("Descripción")).toHaveValue(descripcion);
  await expect(d.getByLabel("Pantalla")).toHaveValue("Contratos");
  await expect(
    d.getByText("Explique qué necesita y para qué. No incluya datos personales reales."),
  ).toBeVisible();
  await captura(ella, "UAT-46", "-b-dialogo");

  // Un error se dice junto a su campo y lo escrito se conserva.
  await d.getByLabel("Título").fill("");
  await d.getByRole("button", { name: "Guardar los cambios" }).click();
  await expect(d.getByText("Escriba un título.")).toBeVisible();
  await expect(d.getByLabel("Descripción")).toHaveValue(descripcion);
  expect(guardado(id)).toBe(antes);

  const descripcionNueva = "Texto nuevo.\nCon dos líneas.";
  await d.getByLabel("Título").fill(nuevo);
  await d.getByLabel("Descripción").fill(descripcionNueva);
  await d.getByLabel("Pantalla").fill("Listado de contratos");
  await d.getByRole("button", { name: "Guardar los cambios" }).click();
  await expect(d).toBeHidden();
  await expect(tarjeta(ella, nuevo)).toBeVisible();
  const panelNuevo = ella.getByRole("dialog", { name: nuevo });
  await expect(panelNuevo.getByText("Texto nuevo.")).toBeVisible();
  await expect(panelNuevo.getByText("Listado de contratos", { exact: true })).toBeVisible();
  expect(consulta(`select titulo || '|' || pantalla from desarrollo.tareas where id = ${id}`)).toBe(
    `${nuevo}|Listado de contratos`,
  );
  expect(
    consulta(
      `select count(*) from desarrollo.movimientos where tarea_id = ${id} and tipo = 'editar'`,
    ),
  ).toBe("1");

  // El historial: quién, y lo de antes como texto plano, con sus saltos de línea.
  const ultimo = await historial(panelNuevo);
  await expect(ultimo).toContainText("Persona Prueba02");
  await expect(ultimo).toContainText("Editó la propuesta.");
  const previo = ultimo.locator(".tl-prev");
  await expect(previo).toContainText(`Título anterior: ${inicial}`);
  await expect(previo).toContainText("Pantalla anterior: Contratos");
  expect(await previo.evaluate((e) => e.textContent)).toContain(
    "Descripción anterior: Primera línea de la descripción.\nSegunda línea, con <b>etiquetas</b> que no son HTML.",
  );
  await expect(previo.locator("b")).toHaveCount(0);
  // Los saltos de línea se ven como tales: el texto se pinta con «pre-wrap».
  expect(await previo.evaluate((e) => getComputedStyle(e).whiteSpace)).toBe("pre-wrap");
  await ultimo.scrollIntoViewIfNeeded();
  // Sin el aviso por encima, con el historial arriba del panel.
  await expect(ella.getByText("Propuesta actualizada.")).toBeHidden({ timeout: 20_000 });
  await ultimo.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await captura(ella, "UAT-46", "-c-historial");

  // Dos personas a la vez: lo de la otra no se pisa, el cuadro dice por qué y conserva lo escrito.
  await boton(panelNuevo).click();
  const d2 = dialogoEditar(ella);
  await d2.getByLabel("Título").fill("Mi título pendiente");
  const vista = { titulo: nuevo, descripcion: descripcionNueva, pantalla: "Listado de contratos" };
  const otraEdicion = await api(admin, "PUT", `/tareas/${id}`, {
    ...vista,
    titulo: "Título de administración",
    antes: vista,
  });
  expect(otraEdicion.estado).toBe(200);
  await d2.getByRole("button", { name: "Guardar los cambios" }).click();
  await expect(
    d2.getByText(
      "Otra persona ha cambiado el título mientras usted editaba. Vuelva a abrir la edición para ver el texto actual. No se ha cambiado nada.",
    ),
  ).toBeVisible();
  await expect(d2.getByLabel("Título")).toHaveValue("Mi título pendiente");
  await expect(tarjeta(ella, "Título de administración")).toBeVisible();
  expect(consulta(`select titulo from desarrollo.tareas where id = ${id}`)).toBe(
    "Título de administración",
  );
  await captura(ella, "UAT-46", "-d-conflicto");
  await d2.getByRole("button", { name: "Cancelar" }).click();
  await ella.keyboard.press("Escape");

  // La administración edita la de otra persona en desarrollo; quien la propuso ya no puede, ni ve el botón.
  const t2 = "Cambiar el orden de los contratos";
  const t2Nuevo = "Ordenar los contratos por fecha de fin";
  const id2 = await alta(ella, t2, "Quiero ordenarlos.");
  const salto = await api(admin, "POST", `/tareas/${id2}/recolocar`, {
    de: "backlog",
    a: "desarrollo",
  });
  expect(salto.estado).toBe(200);
  for (const p of [admin, ella]) await p.reload();
  const panelAdmin = await abrirDetalle(admin, t2);
  await expect(panelAdmin).toContainText("Para descartarla desde esta columna, use «Mover a…».");
  await boton(panelAdmin).click();
  const d3 = dialogoEditar(admin);
  await d3.getByLabel("Título").fill(t2Nuevo);
  await captura(admin, "UAT-46", "-e-administracion");
  await d3.getByRole("button", { name: "Guardar los cambios" }).click();
  await expect(d3).toBeHidden();
  await expect(
    columna(admin, "En desarrollo").getByRole("article", { name: t2Nuevo }),
  ).toBeVisible();
  await admin.keyboard.press("Escape");
  await ella.reload();
  const panelElla = await abrirDetalle(ella, t2Nuevo);
  await expect(boton(panelElla)).toHaveCount(0);
  const guardada = guardado(id2);
  const fuera = await api(ella, "PUT", `/tareas/${id2}`, {
    titulo: "Otro",
    descripcion: "Quiero ordenarlos.",
    pantalla: "",
    antes: { titulo: t2Nuevo, descripcion: "Quiero ordenarlos.", pantalla: "" },
  });
  expect([fuera.estado, fuera.cuerpo.error]).toEqual([
    409,
    "La tarea ya está en «En desarrollo»: ya no se puede editar, pero puede añadir un comentario.",
  ]);
  expect(guardado(id2)).toBe(guardada);
  await ella.keyboard.press("Escape");

  // En una columna final, ni siquiera la administración.
  await api(admin, "POST", `/tareas/${id2}/recolocar`, { de: "desarrollo", a: "descartada" });
  await admin.reload();
  await admin.getByRole("button", { name: /^Descartadas: / }).click();
  const panelFinal = await abrirDetalle(admin, t2Nuevo);
  await expect(boton(panelFinal)).toHaveCount(0);
  const final = await api(admin, "PUT", `/tareas/${id2}`, {
    titulo: "Otro",
    descripcion: "Quiero ordenarlos.",
    pantalla: "",
    antes: { titulo: t2Nuevo, descripcion: "Quiero ordenarlos.", pantalla: "" },
  });
  expect([final.estado, final.cuerpo.error]).toEqual([
    409,
    "La tarea está en «Descartadas»: ya no se puede editar.",
  ]);
  await admin.keyboard.press("Escape");

  // En el móvil: el cuadro y el historial, con un texto largo, caben sin desbordar.
  const t3 = "Revisar el aviso de contratos vencidos";
  const larga = Array.from(
    { length: 130 },
    (_, i) => `Línea ${i + 1} de una descripción larga.`,
  ).join("\n");
  const id3 = await alta(ella, t3, larga, "Avisos");
  const movil = await entrarMovil(browser, "tramitadora");
  await movil.getByLabel("Buscar tareas").fill(t3);
  await expect(movil.locator(".kc")).toHaveCount(1);
  const cabe = async (l: Locator) => {
    const c = await l.boundingBox();
    expect(c && c.x >= 0 && c.x + c.width <= 390).toBe(true);
  };
  const sinDesbordar = async () =>
    expect(await movil.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  const panelMovil = await abrirDetalle(movil, t3);
  await boton(panelMovil).click();
  const dMovil = dialogoEditar(movil);
  await cabe(dMovil);
  await cabe(dMovil.getByLabel("Descripción"));
  await cabe(dMovil.getByRole("button", { name: "Guardar los cambios" }));
  await sinDesbordar();
  await captura(movil, "UAT-46", "-f-movil-dialogo");
  await dMovil.getByLabel("Título").fill(`${t3} de este mes`);
  await dMovil.getByLabel("Descripción").fill("Una descripción más corta.");
  await dMovil.getByRole("button", { name: "Guardar los cambios" }).click();
  await expect(dMovil).toBeHidden();
  const panelMovil2 = movil.getByRole("dialog", { name: `${t3} de este mes` });
  const filaMovil = await historial(panelMovil2);
  const previoMovil = filaMovil.locator(".tl-prev");
  await expect(previoMovil).toContainText(`Título anterior: ${t3}`);
  await filaMovil.scrollIntoViewIfNeeded();
  await cabe(previoMovil);
  await sinDesbordar();
  expect(
    consulta(
      `select count(*) from desarrollo.movimientos where tarea_id = ${id3} and tipo = 'editar'`,
    ),
  ).toBe("1");
  // Un texto largo se pliega: la caja se desplaza y el final del texto sigue ahí, entero.
  expect(await previoMovil.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  expect(await previoMovil.evaluate((e) => e.textContent)).toContain(
    "Línea 130 de una descripción larga.",
  );
  await expect(movil.getByText("Propuesta actualizada.")).toBeHidden({ timeout: 20_000 });
  await filaMovil.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await captura(movil, "UAT-46", "-g-movil-historial");
});

caso("UAT-51", async ({ browser }) => {
  const SIN_PR =
    "No se puede aprobar: la ronda que se prueba no tiene ninguna PR registrada. La administración tiene que registrarla, en el detalle de la tarea, con «Añadir issue o PR…». Hasta entonces usted puede rechazarla si algo no funciona.";
  const admin = await entrar(browser, "admin");
  const ella = await entrar(browser, "tramitadora");
  const sinPr = async (titulo: string) => {
    const alta = await api(ella, "POST", "/tareas", {
      aplicacion: "licencias",
      titulo,
      descripcion: "Tarea cuya ronda se prueba sin PR.",
    });
    expect(alta.estado, JSON.stringify(alta.cuerpo)).toBe(201);
    const id: number = alta.cuerpo.id;
    const salto = await api(admin, "POST", `/tareas/${id}/recolocar`, {
      de: "backlog",
      a: "prueba",
    });
    expect(salto.estado, JSON.stringify(salto.cuerpo)).toBe(200);
    return id;
  };
  const t1 = "Mostrar el coste anual de cada licencia";
  const id = await sinPr(t1);
  for (const p of [admin, ella]) await p.reload();

  // Quien prueba lo lee antes de escribir: «Aprobar» no se puede elegir, «Rechazar» sí.
  await tarjeta(ella, t1).getByRole("button", { name: "Probar" }).click();
  const f = ella.getByRole("dialog", { name: t1 });
  const nota = f.locator("#fi-sin-pr");
  await expect(nota).toContainText(
    "Esta ronda no tiene ninguna PR registrada: no se puede aprobar.",
  );
  await expect(nota).toContainText("La administración tiene que registrarla");
  await expect(nota).toContainText("«Añadir issue o PR…»");
  const aprobar = f.getByRole("radio", { name: "Aprobar" });
  await expect(aprobar).toBeDisabled();
  await expect(aprobar).toHaveAttribute("aria-describedby", "fi-sin-pr");
  await expect(f.getByRole("radio", { name: "Rechazar" })).toBeEnabled();
  await captura(ella, "UAT-51", "-a-sin-pr");

  // La administración lee dónde registrarla.
  await tarjeta(admin, t1).getByRole("button", { name: "Probar" }).click();
  const fAdmin = admin.getByRole("dialog", { name: t1 });
  await expect(fAdmin.locator("#fi-sin-pr")).toContainText(
    "Regístrela en el detalle de la tarea, con «Añadir issue o PR…».",
  );
  await captura(admin, "UAT-51", "-b-administracion");
  await admin.keyboard.press("Escape");

  // Una llamada directa, de quien la propuso o de la administración: 422 y no cambia nada.
  const antes = guardado(id);
  for (const p of [ella, admin]) {
    const r = await api(p, "POST", `/tareas/${id}/ficha`, {
      ronda: 1,
      resultado: "aprobada",
      probado: "Probado.",
    });
    expect([r.estado, r.cuerpo.error]).toEqual([422, SIN_PR]);
  }
  expect(guardado(id)).toBe(antes);

  // Con la PR registrada, la ficha se abre con «Aprobar» disponible.
  await ella.keyboard.press("Escape");
  const pr = await api(admin, "POST", `/tareas/${id}/vinculos`, { tipo: "pr", numero: 71 });
  expect(pr.estado, JSON.stringify(pr.cuerpo)).toBe(201);
  await ella.reload();
  await tarjeta(ella, t1).getByRole("button", { name: "Probar" }).click();
  const f2 = ella.getByRole("dialog", { name: t1 });
  await expect(f2.getByRole("radio", { name: "Aprobar" })).toBeEnabled();
  await expect(f2.locator("#fi-sin-pr")).toHaveCount(0);

  // Se quita la PR mientras se escribe: el servidor da su motivo y lo escrito se conserva.
  await f2.getByRole("radio", { name: "Aprobar" }).check();
  await f2.getByLabel(/Qué ha probado/).fill("Abrí la lista de licencias");
  const vid: number = (await api(admin, "GET", `/tareas/${id}`)).cuerpo.rondas[0].prs[0].id;
  for (const [de, a] of [
    ["prueba", "desarrollo"],
    ["desarrollo", "prueba"],
  ]) {
    if (de === "desarrollo") {
      const q = await api(admin, "POST", `/tareas/${id}/vinculos/${vid}/quitar`, {
        motivo: "Era otra PR.",
      });
      expect(q.estado, JSON.stringify(q.cuerpo)).toBe(200);
    }
    const m = await api(admin, "POST", `/tareas/${id}/recolocar`, { de, a });
    expect(m.estado, JSON.stringify(m.cuerpo)).toBe(200);
  }
  const rondas = consulta(`select count(*) from desarrollo.rondas where tarea_id = ${id}`);
  await f2.getByRole("button", { name: "Enviar la ficha" }).click();
  await expect(f2.getByText(SIN_PR, { exact: false })).toBeVisible();
  await expect(f2.getByLabel(/Qué ha probado/)).toHaveValue("Abrí la lista de licencias");
  expect(consulta(`select columna from desarrollo.tareas where id = ${id}`)).toBe("prueba");
  expect(consulta(`select count(*) from desarrollo.rondas where tarea_id = ${id}`)).toBe(rondas);
  await captura(ella, "UAT-51", "-c-quitada-al-escribir");

  // Rechazarla sin PR funciona.
  await expect(f2.locator("#fi-sin-pr")).toBeVisible();
  await f2.getByRole("radio", { name: "Rechazar" }).check();
  await f2.getByLabel(/Qué está mal/).fill("El coste sale sin decimales");
  await f2.getByRole("button", { name: "Enviar la ficha" }).click();
  await expect(f2.getByText("Ficha enviada.")).toBeVisible();
  expect(consulta(`select columna from desarrollo.tareas where id = ${id}`)).toBe("rechazada");

  // En un móvil de 390x844 el aviso y la ficha caben.
  const t2 = "Mostrar la moneda de cada licencia";
  await sinPr(t2);
  const movil = await entrarMovil(browser, "tramitadora");
  await movil.getByLabel("Buscar tareas").fill(t2);
  await expect(movil.locator(".kc")).toHaveCount(1);
  await tarjeta(movil, t2).getByRole("button", { name: "Probar" }).click();
  const fMovil = movil.getByRole("dialog", { name: t2 });
  const avisoMovil = fMovil.locator("#fi-sin-pr");
  await expect(avisoMovil).toBeVisible();
  await avisoMovil.scrollIntoViewIfNeeded();
  const caja = await avisoMovil.boundingBox();
  expect(caja && caja.x >= 0 && caja.x + caja.width <= 390).toBe(true);
  expect(await movil.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await captura(movil, "UAT-51", "-d-movil");
});

caso("UAT-52", async ({ browser }) => {
  const titulo = "Avisar al asistente de cada cambio";
  const nombre =
    "PC de casa <b>muy</b> largo, para ver que cabe en la pantalla de un móvil sin desbordar";
  const admin = await entrar(browser, "admin");
  const r = await api(admin, "POST", "/tareas", {
    aplicacion: "licencias",
    titulo,
    descripcion: "Una tarea para mirar su historial.",
  });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
  const id = r.cuerpo.id as number;
  const c = await api(admin, "POST", `/tareas/${id}/comentarios`, { texto: "Desde la web." });
  expect(c.estado, JSON.stringify(c.cuerpo)).toBe(201);
  // El alta queda como hecha con un token; el comentario, como hecho por la persona en la web.
  consulta(
    `update desarrollo.movimientos set token_id = 7, token_nombre = '${nombre}' where tarea_id = ${id} and tipo = 'alta'`,
  );
  const historial = async (p: Page) => {
    await p.reload();
    const panel = await abrirDetalle(p, titulo);
    await panel.locator("summary", { hasText: "Historial" }).click();
    return panel.locator("ol.tl li");
  };
  const lineas = await historial(admin);
  const conAsistente = lineas.filter({ hasText: "Creó la tarea en «Propuestas»." });
  await expect(conAsistente).toContainText(`, mediante su asistente «${nombre}»`);
  await expect(conAsistente.locator("b")).toHaveCount(1);
  await expect(lineas.filter({ hasText: "Añadió un comentario." })).not.toContainText("asistente");
  await conAsistente.scrollIntoViewIfNeeded();
  await captura(admin, "UAT-52", "-a-historial");

  const movil = await entrarMovil(browser, "admin");
  const enMovil = (await historial(movil)).filter({ hasText: "mediante su asistente" });
  await enMovil.scrollIntoViewIfNeeded();
  expect(await enMovil.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await captura(movil, "UAT-52", "-b-movil");
});
