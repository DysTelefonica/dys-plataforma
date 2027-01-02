import { expect, type Page } from "@playwright/test";
import type { GestionResumen } from "../src/shared/gestiones.js";
import { captura, test, titulo } from "./ayudas.js";
import type { Puerta } from "./puerta.js";

type Gestion = GestionResumen & { responsables: string[] };

const gestion = (n: number, cambios: Partial<Gestion>): Gestion => ({
  idProyecto: n,
  idExpediente: n,
  proyecto: `EXP-PRUEBA-0${n}`,
  nombreProyecto: `Proyecto de prueba número ${n}`,
  juridica: "Jurídica Prueba A",
  cliente: "Organismo Prueba",
  codigoDocumento: `GR-EXP-PRUEBA-0${n}`,
  responsableCalidad: "Persona Prueba01",
  elaborado: "Persona Prueba02",
  cerrado: false,
  fechaCierre: null,
  fechaPrevistaCierre: "2027-09-30",
  fechaMaxProximaPublicacion: "2027-03-01",
  edicionActual: 3,
  idEdicionActual: n,
  edicionActivaPublicada: false,
  ultimaPublicada: { edicion: 2, fecha: "2026-11-15" },
  totalEdiciones: 3,
  riesgosActivos: 3,
  fechaUltimoCambio: "2026-12-28 16:40",
  usuarioUltimoCambio: "Persona Prueba02",
  responsables: ["Persona Prueba01"],
  ...cambios,
});

const GESTIONES = [
  gestion(1, {}),
  gestion(2, { responsableCalidad: "Persona Prueba04", responsables: ["Persona Prueba02"] }),
  gestion(3, {
    cerrado: true,
    fechaCierre: "2026-10-15",
    fechaPrevistaCierre: "2026-10-31",
    edicionActivaPublicada: true,
    ultimaPublicada: { edicion: 3, fecha: "2026-10-10" },
  }),
];

/** Applies the received filters like the server, so the screen is checked against its own requests. */
function simularBuscador(puerta: Puerta): void {
  puerta.interceptarApi = (rutaApp) => {
    const { pathname, searchParams: f } = new URL(rutaApp, puerta.url);
    if (pathname === "/api/gestiones/opciones-filtro") {
      return {
        estado: 200,
        cuerpo: {
          responsables: ["Persona Prueba01", "Persona Prueba02"],
          // Long on purpose: it must not widen the page at 390 px.
          calidad: ["Persona Prueba01", "Persona Prueba04", `Persona ${"Prueba ".repeat(9)}05`],
        },
      };
    }
    if (pathname !== "/api/gestiones") return undefined;
    const responsable = f.get("responsable");
    const calidad = f.get("calidad");
    const estado = f.get("estado");
    const gestiones = GESTIONES.filter(
      (g) =>
        (!responsable || g.responsables.includes(responsable)) &&
        (!calidad || g.responsableCalidad === calidad) &&
        (!estado || g.cerrado === (estado === "cerradas")),
    );
    return { estado: 200, cuerpo: { total: gestiones.length, gestiones } };
  };
}

const filas = (p: Page) => p.locator(".tabla-gestiones tbody tr");
const buscar = (p: Page) => p.getByRole("button", { name: "Buscar", exact: true }).click();

async function sinDesplazamientoHorizontal(p: Page): Promise<void> {
  const sobra = await p.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    const tabla = document.querySelector(".tabla-wrap");
    return [scrollWidth - clientWidth, tabla ? tabla.scrollWidth - tabla.clientWidth : 0];
  });
  expect(sobra).toEqual([0, 0]);
}

test(`${titulo("BG01")} [GR-021/buscar-y-filtrar]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  simularBuscador(puerta);
  await p.goto(`${puerta.url}/riesgos/gestiones`);

  const responsable = p.getByLabel("Responsable del expediente");
  const calidad = p.getByLabel("Responsable de Calidad");
  await expect(p.getByLabel("Estado", { exact: true })).toHaveValue("activas");
  await expect(calidad).toHaveValue("Persona Prueba01");
  await expect(responsable).toHaveValue("");
  await expect(filas(p)).toHaveCount(1);
  await captura(p, "BG01", "-inicial");

  await calidad.selectOption("");
  await responsable.selectOption("Persona Prueba02");
  await buscar(p);
  await expect(filas(p)).toHaveCount(1);
  await expect(filas(p)).toContainText("EXP-PRUEBA-02");
  await expect(p).toHaveURL(/\?responsable=Persona\+Prueba02&calidad=$/);
  await expect(p.getByRole("link", { name: "Exportar Excel" })).toHaveAttribute(
    "href",
    "/riesgos/api/gestiones/excel?estado=activas&responsable=Persona+Prueba02",
  );
  await p.reload();
  await expect(responsable).toHaveValue("Persona Prueba02");
  await expect(filas(p)).toHaveCount(1);
  await captura(p, "BG01", "-responsable");

  await p.getByRole("button", { name: "Limpiar" }).click();
  await expect(filas(p)).toHaveCount(3);
  await expect(p.getByRole("button", { name: "Limpiar" })).toHaveCount(0);

  // The menu link goes back to the initial filters, also in the form.
  await p
    .getByRole("navigation", { name: "Menú principal de Gestión de Riesgos" })
    .getByRole("link", { name: "Gestiones de riesgo" })
    .click();
  await expect(calidad).toHaveValue("Persona Prueba01");
  await expect(filas(p)).toHaveCount(1);
});

test(`${titulo("BG02")} [GR-021/buscar-y-filtrar]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  simularBuscador(puerta);
  await p.goto(`${puerta.url}/riesgos/gestiones`);
  const responsable = p.getByLabel("Responsable del expediente");
  await expect(responsable).toHaveValue("Persona Prueba01");
  await expect(p.getByLabel("Responsable de Calidad")).toHaveValue("");
  await expect(filas(p)).toHaveCount(1);
  await captura(p, "BG02", "-inicial");

  await responsable.selectOption("");
  await buscar(p);
  await expect(filas(p)).toHaveCount(2);
  await expect(p).toHaveURL(/\?responsable=$/);
});

test(`${titulo("BG03")} [GR-021/columnas-del-listado]`, async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  simularBuscador(puerta);
  await p.goto(`${puerta.url}/riesgos/gestiones?estado=todas&calidad=`);
  await expect(filas(p)).toHaveCount(3);
  for (const texto of ["Ed. 2, 2026-11-15", "2027-03-01", "2027-09-30", "Persona Prueba01"]) {
    await expect(filas(p).nth(0)).toContainText(texto);
  }
  await expect(filas(p).nth(2)).toContainText("2026-10-31");
  await expect(filas(p).nth(2)).toContainText("2026-10-15");

  for (const [ancho, alto] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await p.setViewportSize({ width: ancho, height: alto });
    for (const tema of ["claro", "oscuro"] as const) {
      await p.emulateMedia({ colorScheme: tema === "oscuro" ? "dark" : "light" });
      await sinDesplazamientoHorizontal(p);
      await captura(p, "BG03", `-${ancho}-${tema}`);
    }
    await captura(p.locator(".tabla-bloque"), "BG03", `-${ancho}-tabla`);
  }
});

test(titulo("BG04"), async ({ page: p, abrir }) => {
  const puerta = await abrir({ permisos: { EsUsuarioTecnico: true } });
  const nombreProyecto = "Proyecto de prueba número 1";
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp === "/api/ultimo-proyecto") {
      return {
        estado: 200,
        cuerpo: { idProyecto: 1, proyecto: "EXP-PRUEBA-01", nombreProyecto, fecha: null },
      };
    }
    if (rutaApp === "/api/healthz") {
      return {
        estado: 200,
        cuerpo: { status: "ok", commit: "abc1234def", despliegue: "2026-12-30T09:15:00Z" },
      };
    }
    return undefined;
  };
  await p.goto(`${puerta.url}/riesgos/`);
  await expect(p.getByRole("main").getByRole("link", { name: /Último proyecto/ })).toContainText(
    nombreProyecto,
  );
  await expect(p.getByText("Versión: abc1234 · 30/12 10:15")).toBeVisible();
  await captura(p, "BG04", "-1366");
  await p.setViewportSize({ width: 390, height: 844 });
  await sinDesplazamientoHorizontal(p);
  await captura(p, "BG04", "-390");
});
