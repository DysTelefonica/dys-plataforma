import { readFileSync } from "node:fs";
import { elementosDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { expect, type Page } from "@playwright/test";
import { DESTINOS, rutaDe, rutaDePendiente } from "../src/web/pendientes/destinos.js";
import { type Lugar, PENDIENTES, type Pendiente } from "../src/web/pendientes/lista.js";
import {
  ADMIN,
  CALIDAD,
  captura,
  ejecutar,
  TECNICO,
  testConBase as test,
  titulo,
} from "./ayudas.js";

const PANTALLAS: Pantallas = JSON.parse(
  readFileSync(new URL("../src/web/pendientes/pantallas.json", import.meta.url), "utf8"),
);

/** A solicitud in each state: the ones of the seed and, for the rest, some of these tests. */
const POR_ESTADO: Record<number, number> = {
  1: 9201,
  2: 1001,
  3: 9203,
  4: 1004,
  5: 1002,
  6: 9206,
  7: 9207,
  8: 1005,
  9: 1006,
};
const POR_TIPO = { PC: 1001, PC_SUB: 1003, CD_CA: 1002, CD_CA_SUB: 1004 } as const;
const PESTANAS = {
  general: "General",
  detalle: "Detalle y descripción",
  motivos: "Motivos",
  aprobacion: "Aprobación del suministrador",
  rac: "RAC",
  autoridad: "Autoridad competente",
} as const;
/** Approved and without solicitud. */
const PETICION = 950;

const solicitud = (id: number, estado: number, revision = "PENDIENTE") =>
  `INSERT INTO condor_legacy.tbsolicitudes (idsolicitud, idexpediente, tiposolicitud,
    codigosolicitud, idestadointerno, fechacreacion, usuariocreacion, revisioncalidadestado,
    revisioncalidadcomentarios) VALUES (${id}, 412, 'PC', 'PC-PRUEBA-${id}', ${estado},
    '2026-12-01 09:00:00', 'Persona Prueba02', '${revision}', 'Motivo inventado')`;

const preparar = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    solicitud(9201, 1),
    // Returned by Calidad, so that its reason is there to correct.
    solicitud(9203, 3, "RECHAZADO"),
    solicitud(9206, 6),
    solicitud(9207, 7),
    `INSERT INTO condor_legacy.tbpeticionessub (idpeticionsub, idexpediente, idsuministrador,
      tipopeticion, resultadoevaluacion, fechacreacion, usuariocreacion) VALUES
      (${PETICION}, 412, 3, 'PCSUB', 'APROBADA', '2026-01-02', 'Persona Prueba09')`,
  );
const quitar = (databaseUrl: string) =>
  ejecutar(
    databaseUrl,
    "DELETE FROM condor_legacy.tbsolicitudes WHERE idsolicitud BETWEEN 9201 AND 9209",
    `DELETE FROM condor_legacy.tbpeticionessub WHERE idpeticionsub = ${PETICION}`,
  );

/** Where a person has to go to see it: one address for each state in which it is offered. */
function direcciones(p: Pendiente, lugar: Lugar): string[] {
  if (lugar === "menu" || lugar === "inicio") return ["/"];
  if (lugar === "solicitudes" || lugar === "peticiones") return [`/${lugar}`];
  if (lugar === "registro-cambios") return ["/registros/cambios"];
  if (lugar === "registro-errores") return ["/registros/errores"];
  if (lugar === "peticion") return [`/peticiones/${PETICION}`];
  if (lugar === "datos" || lugar === "bloque") return [`/solicitudes/${POR_TIPO[p.tipo ?? "PC"]}`];
  // Advancing is only offered when the solicitud is ready for it: these two of the seed are.
  if (p.aSiguiente) return [`/solicitudes/${p.clave === "avanzar" ? 1001 : 1003}`];
  return (p.estados ?? [1]).map((estado) => `/solicitudes/${POR_ESTADO[estado]}`);
}

const perfil = (p: Pendiente) => {
  if (!p.roles) return TECNICO;
  return p.roles.includes("calidad") ? CALIDAD : ADMIN;
};

const zona = (p: Page, lugar: Lugar) =>
  lugar === "menu"
    ? p.getByRole("navigation", { name: "Menú principal de Condor" })
    : p.getByRole("main");

const control = (p: Page, lugar: Lugar, clave: string) =>
  zona(p, lugar).locator(
    `[data-pendiente="${clave}"]:is(a, button), [data-pendiente="${clave}"] > a`,
  );

/** The painted screen on top: the dialog, or the page. */
const pintada = (p: Page, clave: string) =>
  PANTALLAS[clave]?.dialogo ? p.getByRole("dialog") : p.locator(".pp");

test(titulo("PD01"), async ({ page, abrir, servidorConBase: { databaseUrl } }) => {
  test.setTimeout(180_000);
  await preparar(databaseUrl);
  try {
    const puertas = new Map<object, string>();
    for (const pase of [ADMIN, CALIDAD, TECNICO]) puertas.set(pase, (await abrir(pase)).url);
    let abierta = "";
    let vistas = 0;
    const conEfecto: string[] = [];
    for (const pendiente of PENDIENTES) {
      for (const lugar of pendiente.lugares) {
        for (const ruta of direcciones(pendiente, lugar)) {
          const destino = `${puertas.get(perfil(pendiente))}/condor${ruta}`;
          if (destino !== abierta) {
            await page.goto(destino);
            abierta = destino;
          }
          if (pendiente.pestana) {
            await page.getByRole("tab", { name: PESTANAS[pendiente.pestana], exact: true }).click();
          }
          if (pendiente.clave === "corregir-motivo") {
            await page.getByText("Ver Motivos Rechazo", { exact: true }).click();
          }
          const boton = control(page, lugar, pendiente.clave);
          const donde = `${pendiente.clave} en ${lugar} (${ruta})`;
          await expect(boton, donde).toBeVisible();
          // The one to advance names the next phase.
          await expect(boton, donde).toContainText(
            pendiente.aSiguiente ? /Avanzar a '[^']+'/ : pendiente.nombre,
          );
          await expect(boton, donde).toContainText("Próximamente");
          vistas += 1;
          const pantalla = rutaDePendiente(pendiente.clave);
          if (pantalla) {
            await expect(boton, donde).toHaveAttribute("href", `/condor${pantalla}`);
            continue;
          }
          await expect(boton, donde).toHaveAttribute("aria-disabled", "true");
          // It has the focus and pressing it asks nothing of the server.
          const pedidas: string[] = [];
          const anotar = (q: { url: () => string }) => pedidas.push(q.url());
          await page.waitForLoadState("networkidle");
          page.on("request", anotar);
          await boton.focus();
          await expect(boton, donde).toBeFocused();
          await boton.press("Enter");
          page.off("request", anotar);
          if (pedidas.length > 0 || page.url() !== destino) conEfecto.push(donde);
        }
      }
    }
    expect(conEfecto).toEqual([]);
    expect(vistas).toBeGreaterThanOrEqual(PENDIENTES.length);

    for (const [nombre, ruta] of [
      ["menu", "/"],
      ["lista", "/solicitudes"],
      ["ficha", "/solicitudes/9206"],
      ["peticion", `/peticiones/${PETICION}`],
    ]) {
      await page.goto(`${puertas.get(CALIDAD)}/condor${ruta}`);
      await expect(page.locator("[data-pendiente]").first()).toBeVisible();
      await captura(page, "PD01", `-${nombre}`);
    }
  } finally {
    await quitar(databaseUrl);
  }
});

test(titulo("PD02"), async ({ page, abrir }) => {
  /** The actions that the record of one solicitud announces. */
  const claves = async (url: string, id: number, codigo: string) => {
    await page.goto(`${url}/condor/solicitudes/${id}`);
    const ficha = page.getByRole("region", { name: `Solicitud ${codigo}` });
    await expect(ficha.getByRole("heading", { name: "Adjuntos" })).toBeVisible();
    return ficha
      .getByRole("group", { name: /^(Acciones de la |Cambiar los adjuntos)/ })
      .locator("[data-pendiente]")
      .evaluateAll((botones) => botones.map((b) => b.getAttribute("data-pendiente")));
  };

  const calidad = (await abrir(CALIDAD)).url;
  await expect
    .poll(() => claves(calidad, 1005, "PC-2026-0118"))
    .toEqual(["rechazar", "reabrir", "anadir-adjunto", "eliminar-adjunto"]);
  await expect.poll(() => claves(calidad, 1006, "CDCA-2026-0074")).toEqual(["deshacer-rechazo"]);
  const tecnico = (await abrir(TECNICO)).url;
  await expect.poll(() => claves(tecnico, 1002, "CDCA-2026-0089")).toEqual([]);
  await page.goto(`${tecnico}/condor/`);
  await expect(page.getByRole("heading", { name: "Inicio", level: 1 })).toBeVisible();
  await expect(page.locator("[data-pendiente]")).toHaveCount(0);
});

test(titulo("PD03"), async ({ page, abrir }) => {
  test.setTimeout(180_000);
  const { url } = await abrir(CALIDAD);
  const pedidas = new Set<string>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    if (pathname.startsWith("/condor/api/")) pedidas.add(pathname);
  });
  // The number of pending tasks of the menu is also read here.
  const propias = /\/(me|marco|healthz|avisos)$|\/solicitudes/;
  for (const tema of ["claro", "oscuro"] as const) {
    await page.emulateMedia({ colorScheme: tema === "oscuro" ? "dark" : "light" });
    for (const ancho of [1366, 390]) {
      await page.setViewportSize({ width: ancho, height: 844 });
      for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
        await page.goto(`${url}/condor${rutaDe(clave)}`);
        const zonaPintada = pintada(page, clave);
        await expect(
          zonaPintada.getByRole("heading", { name: pantalla.titulo, exact: true }).first(),
          clave,
        ).toBeVisible();
        const aviso = zonaPintada.getByRole("note", { name: "Próximamente" });
        await expect(aviso, clave).toHaveCount(1);
        await expect(aviso, clave).toBeVisible();
        await expect(zonaPintada.locator("input, select, textarea"), clave).toHaveCount(0);
        const listas = elementosDe(pantalla).filter((e) => "tabla" in e && e.columnas.length > 0);
        await expect(zonaPintada.locator("tbody tr"), clave).toHaveCount(listas.length);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${clave} a ${ancho}`,
        ).toBeLessThanOrEqual(ancho);
        await captura(page, "PD03", `-${clave}-${tema}-${ancho}`);
      }
    }
  }
  expect([...pedidas].filter((r) => !propias.test(r))).toEqual([]);
});

test(titulo("PD04"), async ({ page, abrir }) => {
  test.setTimeout(180_000);
  const { url } = await abrir(CALIDAD);

  // Every action opens its screen, which says what it was opened for and marks it.
  for (const pendiente of PENDIENTES) {
    const ruta = rutaDePendiente(pendiente.clave);
    const destino = DESTINOS[pendiente.clave];
    if (!ruta || !destino) continue;
    await page.goto(`${url}/condor${ruta}`);
    const zonaPintada = pintada(page, destino.pantalla);
    await expect(zonaPintada.getByRole("note", { name: "Próximamente" }), ruta).toContainText(
      `Aquí estará: ${pendiente.nombre}`,
    );
    if (destino.marca?.length) {
      await expect(zonaPintada.getByText("Señalado", { exact: true }).first(), ruta).toBeVisible();
    }
  }

  // From the record of a solicitud, its windows return to that same record.
  const ficha = page.getByRole("heading", { name: "Solicitud CDCA-2026-0089", level: 2 });
  await page.goto(`${url}/condor/solicitudes/1002?texto=CDCA`);
  await expect(ficha).toBeVisible();
  const registro = page.url();
  const ventana = page.getByRole("dialog");
  for (const [accion, nombre, cerrar] of [
    ["enviar-rac", "Notificar envío al RAC", () => page.keyboard.press("Escape")],
    [
      "rechazar",
      "Rechazar CONDOR",
      () => ventana.getByRole("button", { name: "Cerrar" }).last().click(),
    ],
  ] as const) {
    await control(page, "ficha", accion).press("Enter");
    await expect(ventana).toBeVisible();
    await expect(ventana.getByRole("heading", { name: nombre, exact: true })).toBeVisible();
    await expect(page.getByText("Esta ventana se abre desde la solicitud.")).toBeVisible();
    await cerrar();
    await expect(ventana).toHaveCount(0);
    await expect(ficha).toBeVisible();
    expect(page.url()).toBe(registro);
  }

  // From the menu: the new solicitud, the window to choose its expediente, and back.
  await control(page, "menu", "nueva-solicitud").click();
  const alta = page.getByRole("heading", { name: "Alta de nueva solicitud", level: 1 });
  await expect(alta).toBeFocused();
  await page.getByRole("button", { name: "Ayuda de esta pantalla" }).click();
  await expect(page.locator("#panel-ayuda-contextual")).toContainText(
    "Pantallas que todavía no están disponibles",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Búsqueda Avanzada" }).click();
  await expect(page.getByRole("dialog", { name: "Búsqueda de expedientes" })).toBeVisible();
  await captura(page, "PD04");
  await page.keyboard.press("Escape");
  await expect(ventana).toHaveCount(0);
  await expect(alta).toBeVisible();

  // A button that does nothing asks nothing of the server and stays.
  const antes = page.url();
  await page.getByRole("button", { name: "Crear Solicitud" }).press("Enter");
  expect(page.url()).toBe(antes);
  await page.getByRole("link", { name: "Volver a la solicitud" }).click();
  await expect(ficha).toBeVisible();
  expect(page.url()).toBe(registro);

  // From a petición, through two painted screens.
  await page.goto(`${url}/condor/peticiones/1`);
  await control(page, "peticion", "editar-peticion").click();
  await page.getByRole("link", { name: "Alta de CONDOR" }).click();
  await expect(alta).toBeVisible();
  await page.getByRole("link", { name: "Volver a Petición de sub-suministrador" }).click();
  await page.getByRole("link", { name: "Volver a la petición" }).click();
  await expect(page.getByRole("heading", { name: "Petición 1", level: 2 })).toBeVisible();
});

test(titulo("PD05"), async ({ page, abrir }) => {
  test.setTimeout(120_000);
  for (const [rol, pase, suyas] of [
    ["calidad", CALIDAD, Object.keys(PANTALLAS)],
    ["tecnico", TECNICO, ["comentarios-rac"]],
  ] as const) {
    const { url } = await abrir(pase);
    const abiertas: string[] = [];
    for (const [clave, pantalla] of Object.entries(PANTALLAS)) {
      await page.goto(`${url}/condor${rutaDe(clave)}`);
      if (!loVe(rol, pantalla)) {
        await expect(page.getByText("No se ha encontrado esta pantalla."), clave).toBeVisible();
        await expect(page.locator(".pp, dialog"), clave).toHaveCount(0);
        continue;
      }
      await expect(
        pintada(page, clave).getByRole("note", { name: "Próximamente" }),
        clave,
      ).toBeVisible();
      abiertas.push(clave);
    }
    expect(abiertas).toEqual(suyas);
    await captura(page, "PD05", `-${rol}`);
  }
});
