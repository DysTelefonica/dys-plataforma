import { expect, test } from "@playwright/test";
import {
  APLICACION,
  admin,
  captura,
  caso,
  guardados,
  marcar,
  modificarFila,
  paginaConSesion,
  registrar,
  sesionAdmin,
  sql,
} from "./comun.js";

/* Los permisos de quien no se le pueden cambiar. El nombre del fichero lo deja después de los casos que cuentan personas. */
const SOLO_ACCESS = { correo: "uat-permisos@ejemplo.invalid", nombre: "Persona Sololectura03" };
const permisosEnBd = () =>
  sql("SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY 1, 2");

test.afterAll(() => {
  sql(
    `DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${SOLO_ACCESS.correo}'`,
  );
});

caso("UAT-101", async ({ browser }) => {
  const quien = await sesionAdmin();
  const permisos = [
    {
      idAplicacion: APLICACION.expedientes,
      permisos: marcar("EsUsuarioCalidad", "EsUsuarioTecnico"),
    },
  ];
  const apagada = await registrar(quien, "Persona Sololectura01", permisos);
  const jefa = await registrar(quien, "Persona Sololectura02", permisos);
  const activa = await registrar(quien, "Persona Sololectura04", permisos);
  modificarFila(apagada.correo, "activado = 0");
  modificarFila(jefa.correo, "esadministrador = 'Sí'");
  sql(
    `INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, nombre, activado) VALUES ('${SOLO_ACCESS.correo}', '${SOLO_ACCESS.nombre}', -1)`,
  );
  sql(
    `INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (correousuario, idaplicacion, esusuariocalidad, esusuariotecnico) VALUES ('${SOLO_ACCESS.correo}', ${APLICACION.expedientes}, 'Sí', 'Sí')`,
  );
  const antes = permisosEnBd();

  const { contexto, pagina } = await paginaConSesion(browser, admin(), "/admin/personas");
  const abrir = async (nombre: string) => {
    await pagina.getByRole("button", { name: `Permisos de ${nombre}`, exact: true }).click();
    return pagina.getByRole("dialog", { name: `Permisos de ${nombre}` });
  };
  for (const ancho of [1280, 390]) {
    await pagina.setViewportSize({ width: ancho, height: 900 });
    await pagina.getByLabel("Buscar por nombre").fill("sololectura");
    await expect(pagina.getByText("4 personas encontradas.")).toBeVisible();
    await captura(pagina, `UAT-101-lista-${ancho}`);
    for (const [tipo, nombre, frase] of [
      [
        "desactivada",
        apagada.nombre,
        "Ahora no puede entrar: son los permisos que tendría si se reactivara.",
      ],
      [
        "administradora",
        jefa.nombre,
        "Es una persona administradora global: entra en todas las aplicaciones aunque no tenga ningún permiso marcado.",
      ],
      [
        "sin-cuenta",
        SOLO_ACCESS.nombre,
        "No tiene cuenta en la web: estos son sus permisos en la Lanzadera de Access.",
      ],
    ] as const) {
      const d = await abrir(nombre);
      await expect(d.getByText(frase, { exact: true })).toBeVisible();
      await expect(d.locator(".ficha-fila")).toHaveCount(12);
      await expect(
        d.locator(".ficha-fila").filter({ has: pagina.getByText("Expedientes", { exact: true }) }),
      ).toContainText("Calidad, Técnico");
      // Nada que marcar ni que guardar: solo las dos formas de cerrar.
      await expect(d.locator("input, select, textarea")).toHaveCount(0);
      await expect(d.getByRole("button")).toHaveCount(2);
      await expect(d.getByRole("button", { name: "Cerrar" })).toHaveCount(2);
      expect(
        await pagina.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        `${tipo} a ${ancho}`,
      ).toBe(0);
      expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), `${tipo} a ${ancho}`).toBe(0);
      await captura(pagina, `UAT-101-${tipo}-${ancho}`);
      await pagina.keyboard.press("Escape");
      await expect(d).toHaveCount(0);
    }
    // En una persona activa, la pantalla de siempre.
    const editable = await abrir(activa.nombre);
    await expect(editable.getByRole("group")).toHaveCount(12);
    await expect(editable.getByRole("button", { name: "Guardar" })).toHaveCount(12);
    await pagina.keyboard.press("Escape");
  }

  for (const { id } of [apagada, jefa]) {
    const ruta = `/api/admin/personas/${id}/permisos/${APLICACION.expedientes}`;
    const anterior = guardados("EsUsuarioCalidad", "EsUsuarioTecnico");
    const cambio = await quien.put(ruta, { data: { anterior, nuevo: marcar("EsUsuarioTecnico") } });
    expect(cambio.status()).toBe(409);
    expect((await quien.delete(ruta, { data: { anterior } })).status()).toBe(409);
  }
  expect(permisosEnBd()).toBe(antes);
  await contexto.close();
  await quien.dispose();
});
