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
const enLista = FILAS.map((f) => `'${f.correo}'`).join(", ");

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
