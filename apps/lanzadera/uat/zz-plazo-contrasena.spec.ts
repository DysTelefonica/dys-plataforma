import { expect, type Page } from "@playwright/test";
import {
  admin,
  captura,
  caso,
  conAcceso,
  conOtraInstalacion,
  iniciar,
  modificarFila,
  paginaConSesion,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * La caducidad de la contraseña de la web. El plazo es de la instalación, y la de los demás casos no tiene: aquí se
 * arranca otra con él. El nombre del fichero lo deja después de los casos que cuentan las personas de la lista.
 */
const ETIQUETA = "Caducidad de la contraseña";
const CON = "contraseña de la Lanzadera web";

caso("UAT-109", async ({ browser }) => {
  const quien = await sesionAdmin();
  const p = await conAcceso(quien, "Persona Prueba109");
  /** Su contraseña, fijada hace esos días a las 12:00 de Madrid. */
  const fijadaHace = (dias: number) =>
    sql(
      `UPDATE lanzadera.usuarios SET contrasena_desde = ((now() AT TIME ZONE 'Europe/Madrid')::date - ${dias} + time '12:00') AT TIME ZONE 'Europe/Madrid' WHERE id = ${p.id}`,
    );
  const valor = (pagina: Page) =>
    pagina.locator("dt", { hasText: ETIQUETA }).locator("xpath=following-sibling::dd[1]");
  const abrirFicha = async (pagina: Page) => {
    await pagina.goto("/admin/personas");
    await pagina.getByRole("button", { name: `Ficha de ${p.nombre}`, exact: true }).click();
    await expect(pagina.getByRole("dialog").getByText("Fecha de bloqueo")).toBeVisible();
  };
  const abrirPerfil = async (pagina: Page) => {
    await pagina.goto("/perfil");
    await expect(pagina.getByText("Fecha de bloqueo")).toBeVisible();
  };

  await conOtraInstalacion({ CONTRASENA_CADUCA_DIAS: "90" }, async (url) => {
    const { pagina: ficha } = await paginaConSesion(browser, admin(), "/admin/personas", url);
    // Abierta antes de caducar: sigue valiendo después.
    const { pagina: perfil } = await paginaConSesion(browser, p, "/perfil", url);
    for (const [estado, hace, suya, ajena] of [
      [
        "con-plazo",
        60,
        `Faltan 30 días para que caduque su ${CON}.`,
        `Faltan 30 días para que caduque la ${CON} de esta persona.`,
      ],
      ["ultimo-dia", 90, `Su ${CON} caduca hoy.`, `La ${CON} de esta persona caduca hoy.`],
      [
        "vencida",
        91,
        `Su ${CON} caducó hace 1 día.`,
        `La ${CON} de esta persona caducó hace 1 día.`,
      ],
      ["exenta", 91, `Su ${CON} nunca caduca.`, `La ${CON} de esta persona nunca caduca.`],
    ] as const) {
      fijadaHace(hace);
      if (estado === "exenta") modificarFila(p.email, "passwordnuncacaduca = -1");
      if (estado === "vencida") {
        // No es un fallo de contraseña: no gasta ningún intento.
        const otra = await (await browser.newContext({ baseURL: url })).newPage();
        await otra.goto("/");
        expect((await iniciar(otra, p.email, p.password)).status()).toBe(401);
        await expect(otra.getByRole("alert")).toHaveText(
          "Su contraseña de la Lanzadera web ha caducado. Elija una nueva para continuar.",
        );
        await otra.context().close();
      }
      for (const [ancho, alto] of [
        [1280, 900],
        [390, 844],
      ] as const) {
        for (const [donde, pagina, abrir, texto] of [
          ["ficha", ficha, abrirFicha, ajena],
          ["perfil", perfil, abrirPerfil, suya],
        ] as const) {
          await pagina.setViewportSize({ width: ancho, height: alto });
          await abrir(pagina);
          await expect(valor(pagina)).toHaveText(texto);
          await valor(pagina).scrollIntoViewIfNeeded();
          const sobra = await pagina.evaluate(() =>
            [document.documentElement, ...document.querySelectorAll("dialog, main")].map(
              (e) => e.scrollWidth - e.clientWidth,
            ),
          );
          expect(Math.max(...sobra), `${donde} ${estado} ${ancho}`).toBe(0);
          await captura(pagina, `UAT-109-${estado}-${donde}-${ancho}`);
        }
      }
    }
  });

  // La misma persona, ya sin la exención y vencida, en la instalación de siempre, que no tiene plazo.
  modificarFila(p.email, "passwordnuncacaduca = 0");
  const { pagina: ficha } = await paginaConSesion(browser, admin(), "/admin/personas");
  const { pagina: perfil } = await paginaConSesion(browser, p, "/perfil");
  for (const ancho of [1280, 390]) {
    for (const [donde, pagina, abrir] of [
      ["ficha", ficha, abrirFicha],
      ["perfil", perfil, abrirPerfil],
    ] as const) {
      await pagina.setViewportSize({ width: ancho, height: 900 });
      await abrir(pagina);
      await expect(pagina.getByText(ETIQUETA)).toHaveCount(0);
      await captura(pagina, `UAT-109-sin-plazo-${donde}-${ancho}`);
    }
  }
  await quien.dispose();
});
