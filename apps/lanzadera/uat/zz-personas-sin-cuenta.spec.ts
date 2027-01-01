import { expect, type Page, test } from "@playwright/test";
import { admin, captura, caso, modificarFila, paginaConSesion, sql } from "./comun.js";

/*
 * Personas que están en Access y no tienen cuenta en la web. Sus filas se ponen aquí y se quitan al terminar; el nombre
 * del fichero lo deja después de los casos que cuentan las personas de la lista.
 */
const FILAS = [
  { correo: "uat-activa@ejemplo.invalid", nombre: "Persona Solaccess01" },
  { correo: "uat-baja@ejemplo.invalid", nombre: "Persona Solaccess02" },
  { correo: "uat-administra@ejemplo.invalid", nombre: "Persona Solaccess03" },
] as const;
const [ACTIVA, BAJA, ADMINISTRA] = FILAS;
const CLAVE_DE_ACCESS = "clave-que-no-se-ve";
const REACTIVADA = { correo: "uat-reactivada@ejemplo.invalid", nombre: "Persona Prueba107" };
const enLista = [...FILAS, REACTIVADA].map((f) => `'${f.correo}'`).join(", ");

test.beforeAll(() => {
  for (const { correo, nombre } of FILAS) {
    sql(
      `INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, nombre, activado, password) VALUES ('${correo}', '${nombre}', -1, '${CLAVE_DE_ACCESS}')`,
    );
  }
  modificarFila(ACTIVA.correo, "matricula = 'M-0901', telefono = '900 000 901'");
  modificarFila(BAJA.correo, "activado = 0, fechabaja = '2029-03-15 00:00:00'");
  modificarFila(ADMINISTRA.correo, "esadministrador = 'Sí'");
});
test.afterAll(() => {
  sql(`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario IN (${enLista})`);
});

const fila = (p: Page, nombre: string) =>
  p
    .getByRole("table", { name: "Personas de la Lanzadera" })
    .locator("tbody tr")
    .filter({ hasText: nombre });

caso("UAT-99", async ({ browser }) => {
  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  for (const ancho of [1280, 390]) {
    await pagina.setViewportSize({ width: ancho, height: 900 });
    await pagina.getByLabel("Buscar por nombre").fill("solaccess");
    await expect(pagina.getByText("3 personas encontradas.")).toBeVisible();
    for (const { correo, nombre } of FILAS) {
      const suya = fila(pagina, nombre);
      await expect(suya).toContainText(correo);
      await expect(suya).toContainText("Sin cuenta en la web");
      // La ficha y los permisos, solo para verlos: ni enlace de acceso ni «Ver como».
      await expect(suya.getByRole("button")).toHaveText([/^Ficha/, /^Permisos/]);
    }
    await expect(fila(pagina, ACTIVA.nombre)).not.toContainText("Desactivada");
    await expect(fila(pagina, BAJA.nombre)).toContainText("Desactivada");
    await expect(fila(pagina, ADMINISTRA.nombre)).toContainText("Administrador global");
    await captura(pagina, `UAT-99-lista-${ancho}`);

    const boton = pagina.getByRole("button", { name: `Ficha de ${ACTIVA.nombre}`, exact: true });
    await boton.click();
    const ficha = pagina.getByRole("dialog", { name: `Ficha de ${ACTIVA.nombre}` });
    await expect(ficha).toContainText("no tiene cuenta en la web");
    await expect(ficha).toContainText("M-0901");
    await expect(ficha).toContainText("900 000 901");
    await expect(ficha.getByRole("button", { name: "Modificar" })).toHaveCount(0);
    await expect(ficha.locator("input, textarea, select")).toHaveCount(0);
    await expect(pagina.locator("body")).not.toContainText(CLAVE_DE_ACCESS);
    expect(
      await pagina.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      `ancho ${ancho}`,
    ).toBe(0);
    await captura(pagina, `UAT-99-ficha-${ancho}`);
    await pagina.keyboard.press("Escape");
    await expect(ficha).toHaveCount(0);
    await expect(boton).toBeFocused();
  }
  await contexto.close();
});

caso("UAT-107", async ({ browser }) => {
  const { correo, nombre } = REACTIVADA;
  sql(
    `INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, nombre, activado, usuariored, fechabaja, fechabloqueo) VALUES ('${correo}', '${nombre}', 0, 'uprueba107', '2029-03-15', '2029-05-03 08:15:00')`,
  );
  const acceso = () =>
    sql(
      `SELECT activado || '|' || coalesce(fechabaja::date::text, '') || '|' || coalesce(fechabloqueo::date::text, '') FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${correo}'`,
    );
  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const sinDesbordar = async (ancho: number) => {
    const sobra = await pagina.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll("dialog[open]")].map(
        (e) => e.scrollWidth - e.clientWidth,
      ),
    );
    expect(Math.max(...sobra), `ancho ${ancho}`).toBe(0);
  };
  await pagina.getByRole("button", { name: `Ficha de ${nombre}`, exact: true }).click();
  const ficha = pagina.getByRole("dialog", { name: `Ficha de ${nombre}` });
  const reactivar = ficha.getByRole("button", { name: "Reactivar", exact: true });
  const d = pagina.getByRole("dialog", { name: "Confirmar el cambio" });
  const si = d.getByRole("button", { name: "Sí, reactivar" });
  const no = d.getByRole("button", { name: "No", exact: true });

  for (const ancho of [1280, 390]) {
    await pagina.setViewportSize({ width: ancho, height: 844 });
    await reactivar.click();
    for (const texto of [
      `¿Reactivar a ${nombre}?`,
      "Entrará solo en la Lanzadera de Access hasta que se le cree una cuenta en la web.",
      "Tiene fecha de baja: 15/03/2029.",
      "También está bloqueada desde el 03/05/2029",
      "volverá a recibir los correos automáticos y a salir en las listas de responsables de las demás aplicaciones",
    ]) {
      await expect(d).toContainText(texto);
    }
    await expect(no).toBeFocused();
    await expect(si).toBeInViewport({ ratio: 1 });
    await sinDesbordar(ancho);
    await captura(pagina, `UAT-107-confirmacion-${ancho}`);
    await no.click();
    await expect(reactivar).toBeFocused();
  }
  expect(acceso()).toBe("0|2029-03-15|2029-05-03");

  // Otra persona la ha reactivado entretanto: se dice, y al cerrar la lista ya lo enseña.
  modificarFila(
    correo,
    "activado = -1, fechabaja = NULL, fechabloqueo = NULL, matricula = 'M-0107'",
  );
  await reactivar.click();
  await si.click();
  await expect(ficha.getByRole("alert")).toContainText("ya está activa");
  await ficha.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(fila(pagina, nombre)).not.toContainText("Desactivada");
  modificarFila(
    correo,
    "activado = 0, fechabaja = '2029-03-15', fechabloqueo = '2029-05-03 08:15:00', matricula = NULL",
  );
  await pagina.reload();
  await pagina.getByRole("button", { name: `Ficha de ${nombre}`, exact: true }).click();

  // Le falta la matrícula: se dice y no cambia nada.
  await reactivar.click();
  await si.click();
  await expect(ficha.getByRole("alert")).toHaveText("La matrícula es obligatoria.");
  modificarFila(correo, "matricula = 'M-0107'");

  // La ficha mostrada ya no es la guardada: no se escribe, y la siguiente confirmación enseña la fecha nueva.
  modificarFila(correo, "fechabaja = '2029-04-01'");
  await reactivar.click();
  await si.click();
  await expect(ficha.getByRole("alert")).toContainText("han cambiado desde que se mostraron");
  await expect(ficha).toContainText("01/04/2029");
  await captura(pagina, "UAT-107-conflicto-390");
  expect(acceso()).toBe("0|2029-04-01|2029-05-03");
  await reactivar.click();
  await expect(d).toContainText("Tiene fecha de baja: 01/04/2029.");
  await si.click();

  await expect(ficha.getByText("Persona reactivada.")).toBeVisible();
  await expect(reactivar).toHaveCount(0);
  await expect(ficha.getByRole("button", { name: "Cerrar" }).last()).toBeFocused();
  await expect(fila(pagina, nombre)).not.toContainText("Desactivada");
  expect(acceso()).toBe("-1||");
  expect(
    JSON.parse(
      sql(
        `SELECT a.detalle->'anterior' FROM lanzadera.auditoria_personas_access a JOIN lanzadera_legacy.tbusuariosaplicaciones l ON l.id = a.id_access WHERE l.correousuario = '${correo}'`,
      ),
    ),
  ).toEqual({
    activado: 0,
    fechabaja: "2029-04-01T00:00:00",
    fechabloqueo: "2029-05-03T08:15:00",
  });
  for (const ancho of [1280, 390]) {
    await pagina.setViewportSize({ width: ancho, height: 844 });
    await sinDesbordar(ancho);
    await captura(pagina, `UAT-107-reactivada-${ancho}`);
  }
  await contexto.close();
});
