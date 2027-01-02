import { expect, type Page } from "@playwright/test";
import { captura, testQueEscribe as test, titulo } from "./ayudas.js";
import {
  abrirFicha,
  boton,
  CALIDAD,
  campo,
  dia,
  dialogo,
  escrita,
  estado,
  grabar,
  hecho,
  nuevaAccion,
  nuevaNc,
  nuevaTarea,
  panel,
  pedir,
  pestana,
  TECNICO,
} from "./edicion.js";
import { abrirNc, nuevaAuditoria, nuevaNcDe } from "./escribir-auditorias.js";

const ACCIONES = "Acciones y tareas";
const CONTROL = "Control de eficacia";

const accionDeAuditoria = (p: Page, nc: number, accion: string) =>
  pedir(
    p,
    "POST",
    `/${nc}/acciones`,
    { accion, responsable: "Persona Prueba03", notas: "" },
    "nc-auditoria",
  );
const tareaDeAuditoria = (p: Page, nc: number, accion: number, tarea: string, cambios = {}) =>
  pedir(
    p,
    "POST",
    `/${nc}/acciones/${accion}/tareas`,
    {
      ...{ tarea, inicio: dia(-10), finPrevisto: dia(10), finReal: "" },
      ...{ responsable: "Persona Prueba03", notas: "" },
      ...cambios,
    },
    "nc-auditoria",
  );

test(`${titulo("CP01")} [NC-254/senalar-lo-pendiente] [NC-255/ordenar-acciones-y-tareas]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2003);
  const { id } = await nuevaNcDe(p, auditoria);
  await abrirNc(p, url, id, ACCIONES);
  await expect(pestana(p, ACCIONES)).toContainText("Por completar");
  await expect(pestana(p, "General")).not.toContainText("Por completar");
  const primera = await accionDeAuditoria(p, id, "Corregir");
  await tareaDeAuditoria(p, id, primera.id, "Revisar", { inicio: dia(-3) });
  await tareaDeAuditoria(p, id, primera.id, "Firmar", { inicio: dia(-8) });
  const segunda = await accionDeAuditoria(p, id, "Avisar");
  await tareaDeAuditoria(p, id, segunda.id, "Escribir", { inicio: dia(-20) });
  await p.reload();
  await pestana(p, ACCIONES).click();
  await expect(pestana(p, ACCIONES)).not.toContainText("Por completar");

  const acciones = panel(p).getByRole("article");
  const tareas = acciones.filter({ hasText: "Corregir" }).locator("tbody b");
  await expect(panel(p).getByLabel("Ordenar acciones por")).toHaveValue("numero");
  await expect(acciones).toContainText(["1. Corregir", "2. Avisar"]);
  await expect(tareas).toHaveText(["1.1", "1.2"]);
  await panel(p).getByLabel("Ordenar tareas por").selectOption("Fecha de inicio");
  await expect(tareas).toHaveText(["1.2", "1.1"]);
  await panel(p).getByLabel("Ordenar acciones por").selectOption("Fecha de inicio");
  await expect(acciones).toContainText(["2. Avisar", "1. Corregir"]);
  await captura(p, "CP01");
});

test(`${titulo("CP02")} [NC-172/describir-el-plan] [NC-261/planificar-otra-accion] [NC-262/ver-el-control]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  const { id: auditoria } = await nuevaAuditoria(p, url, 2004);
  const { id } = await nuevaNcDe(p, auditoria);
  await accionDeAuditoria(p, id, "Corregir");
  await abrirNc(p, url, id, CONTROL);
  await campo(p, "En qué consiste").fill("Revisar dos lotes.");
  await grabar(p);
  await p.reload();
  await pestana(p, CONTROL).click();
  await expect(campo(p, "En qué consiste")).toHaveValue("Revisar dos lotes.");

  await campo(p, "Fecha del control").fill(dia());
  await campo(p, "No").check();
  await campo(p, "Resultado").fill("Siguen mal.");
  await grabar(p);
  await expect(dialogo(p)).toContainText("¿Desea planificar una nueva acción?");
  await captura(p, "CP02", "-a-pregunta");
  await boton(p, "Planificar una acción").click();
  await expect(pestana(p, ACCIONES)).toHaveAttribute("aria-selected", "true");
  await expect(dialogo(p)).toHaveAccessibleName("Añadir acción correctiva");
  await campo(p, "Acción correctiva").fill("Cambiar de proveedor");
  await grabar(p);
  await expect(panel(p).getByRole("article")).toHaveCount(2);
  await captura(p, "CP02", "-b-nueva-accion");
});

test(`${titulo("CP03")} [NC-201/abrir-la-de-una-tarea] [NC-245/abrir-la-de-una-tarea]`, async ({
  page: p,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  for (const [lista, ficha] of [
    ["seguimiento", /\/nc\/proyecto\/\d+$/],
    ["seguimiento-auditorias", /\/nc\/nc-auditoria\/\d+$/],
  ] as const) {
    await p.goto(`${url}/nc/${lista}?de=todos`);
    await expect(pestana(p, "Tareas")).toHaveAttribute("aria-selected", "true");
    const enlace = p.locator("tbody tr td:first-child a").first();
    const codigo = (await enlace.textContent()) ?? "";
    expect(codigo).not.toBe("");
    await enlace.click();
    await expect(p).toHaveURL(ficha);
    await expect(p.getByRole("heading", { level: 1 })).toContainText(codigo);
    await p.getByRole("link", { name: "Volver a Seguimiento" }).click();
    await expect(p).toHaveURL(new RegExp(`/nc/${lista}\\?`));
  }
  await captura(p, "CP03");
});

test(`${titulo("CP04")} [NC-272/abrir-la-guia-del-seguimiento] [NC-273/abrir-la-ayuda-de-los-indicadores]`, async ({
  page: p,
  abrirConBase,
}) => {
  const abrir = boton(p, "Ayuda de esta pantalla");
  const ayuda = p.locator("#panel-ayuda-contextual");
  const calidad = await abrirConBase(CALIDAD);
  for (const [ruta, guia] of [
    ["seguimiento", "Usar el seguimiento de proyecto"],
    ["seguimiento-auditorias", "Seguimiento de no conformidades de auditoría"],
    ["indicadores", "Consultar el informe de indicadores semestrales"],
  ] as const) {
    await p.goto(`${calidad.url}/nc/${ruta}`);
    await abrir.click();
    await expect(ayuda).toContainText(guia);
    await captura(p, "CP04", `-${ruta}`);
  }
  await p.goto(`${(await abrirConBase(TECNICO)).url}/nc/seguimiento`);
  await abrir.click();
  await expect(ayuda).toContainText("Usar el seguimiento de proyecto");
});

test(`${titulo("CP05")} [NC-071/estados-de-acciones-al-dia] [NC-161/estados-de-acciones-al-dia] [NC-209/calcular-estados-de-acciones-y-tareas] [NC-210/calcular-las-fechas] [NC-266/calcular-las-fechas] [NC-267/calcular-estados-de-acciones-y-tareas] [NC-274/recalcular-al-abrir] [NC-275/recalcular-al-abrir] [NC-276/recalcular-accion-y-tarea] [NC-277/recalcular-accion-y-tarea]`, async ({
  page: p,
  abrirConBase,
  enLaBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  const cierrePrevisto = panel(p)
    .locator("div")
    .filter({ hasText: /^Cierre previsto/ });
  /** What another program leaves in the database: the end is earlier, and the stored states do not change. */
  const adelantar = (tabla: string, tarea: number) =>
    enLaBase(
      `UPDATE noconformidades_legacy.${tabla} SET fechafinprevista = $2::date WHERE idaccionrealizada = $1`,
      [tarea, dia(-1)],
    );
  const comprobar = async (abrir: (en?: string) => Promise<void>, adelanta: () => unknown) => {
    await abrir();
    await expect(estado(p)).toHaveText("En ejecución");
    await expect(cierrePrevisto.first()).toContainText(escrita(dia(10)));
    await pestana(p, ACCIONES).click();
    await expect(panel(p).getByText("Activa", { exact: true })).toHaveCount(2);
    await adelanta();
    await abrir();
    await expect(estado(p)).toHaveText("En ejecución fuera de plazo");
    await expect(cierrePrevisto.first()).toContainText(escrita(dia(-1)));
    await pestana(p, ACCIONES).click();
    // The action and its task.
    await expect(panel(p).getByText("Pendiente de replanificar", { exact: true })).toHaveCount(2);
  };

  const nc = await nuevaNc(p, url);
  const accion = await nuevaAccion(p, nc.id, "Corregir");
  const tarea = await nuevaTarea(p, nc.id, accion.id, "Imprimir");
  await comprobar(
    () => abrirFicha(p, url, nc.id),
    () => adelantar("tbncaccionesrealizadas", tarea.id),
  );
  await captura(p, "CP05", "-a-proyecto");

  const { id: auditoria } = await nuevaAuditoria(p, url, 2005);
  const deAuditoria = await nuevaNcDe(p, auditoria);
  const suAccion = await accionDeAuditoria(p, deAuditoria.id, "Corregir");
  const suTarea = await tareaDeAuditoria(p, deAuditoria.id, suAccion.id, "Revisar");
  await comprobar(
    () => abrirNc(p, url, deAuditoria.id),
    () => adelantar("tbncauditoriaaccionesrealizadas", suTarea.id),
  );
  await captura(p, "CP05", "-b-auditoria");
  await expect(hecho(p)).toHaveCount(0);
});

test(`${titulo("CP06")} [NC-278/volver-a-leer-los-pendientes] [NC-279/volver-a-leer-los-pendientes]`, async ({
  page: p,
  context,
  abrirConBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  const otra = await context.newPage();
  for (const [lista, area] of [
    ["seguimiento", "Proyectos"],
    ["seguimiento-auditorias", "Auditorías"],
  ] as const) {
    await p.goto(`${url}/nc/${lista}?de=todos`);
    const cuenta = p
      .getByRole("list", { name: area })
      .getByRole("img", { name: /pendientes suyos/ });
    await expect(cuenta).toBeVisible();
    await expect(pestana(p, "Revisión de estados")).toContainText(/\(\d+\)/);
    const total = async () => Number((await cuenta.textContent())?.split("/")[1]);
    const enRevision = async () =>
      Number(/\((\d+)\)/.exec((await pestana(p, "Revisión de estados").textContent()) ?? "")?.[1]);
    const antes = { total: await total(), revision: await enRevision() };
    // Another person registers one without actions, which has to be reviewed.
    if (area === "Proyectos") await nuevaNc(otra, url);
    else await nuevaNcDe(otra, (await nuevaAuditoria(otra, url, 2006)).id);
    await p.reload();
    await expect.poll(total).toBe(antes.total + 1);
    await expect.poll(enRevision).toBe(antes.revision + 1);
    await captura(p, "CP06", `-${lista}`);
  }
  await otra.close();
});
