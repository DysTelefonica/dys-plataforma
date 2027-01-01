import { expect, type Locator, type Page } from "@playwright/test";
import type { BuscarExpedientesResponse } from "../src/shared/proyectos-escritura.js";
import { captura, test, titulo } from "./ayudas.js";

// A test installation. EU01 proves that, by default, neither the page nor `/api/me` mention it.
test.use({ entorno: { ENTORNO_PRUEBAS: "1" } });

/** Every route declared in `src/web/App.tsx`. */
const RUTAS = [
  "",
  "tareas",
  "gestiones",
  "gestiones/nueva",
  "gestiones/1/arbol",
  "gestiones/1/riesgos/3",
  "gestiones/1/anexos",
  "gestiones/1/cambios",
  "gestiones/1/proyecto",
  "cambios",
  "biblioteca",
  "ultimo-proyecto",
  "ayuda",
];

const EXPEDIENTES: BuscarExpedientesResponse = {
  total: 1,
  tecnicos: ["Persona Prueba02"],
  expedientes: [
    {
      idExpediente: 1,
      codExp: "EXP-PRUEBA-01",
      codExpLargo: null,
      nemotecnico: null,
      titulo: "Expediente de prueba uno",
      codigoActividad: null,
      juridicas: "Jurídica Prueba A",
      enUteSugerido: false,
      codigoDocumentoSugerido: "GR-EXP-PRUEBA-01",
      responsableCalidad: "Persona Prueba03",
      responsablesCount: 1,
      responsablesAutorizados: ["Persona Prueba02"],
      fechaInicioContrato: null,
      fechaFinContrato: null,
      fechaFirmaContrato: null,
      yaTieneGestion: false,
      idProyectoExistente: null,
      siguienteOrdinal: 1,
    },
  ],
};

const aviso = (p: Page) => p.getByRole("note", { name: "Entorno de pruebas" });
/** Whether the notice is painted over `encima` where both overlap. */
const tapa = async (p: Page, encima: Locator): Promise<boolean> => {
  const [nota, caja] = [await aviso(p).boundingBox(), await encima.boundingBox()];
  if (!nota || !caja) throw new Error("Falta el aviso o lo que se abre encima");
  const [izquierda, derecha] = [
    Math.max(nota.x, caja.x),
    Math.min(nota.x + nota.width, caja.x + caja.width),
  ];
  const [alto, bajo] = [
    Math.max(nota.y, caja.y),
    Math.min(nota.y + nota.height, caja.y + caja.height),
  ];
  if (izquierda >= derecha || alto >= bajo) return false;
  return aviso(p).evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [
    (izquierda + derecha) / 2,
    (alto + bajo) / 2,
  ] as const);
};

async function menusPorEncima(p: Page): Promise<void> {
  for (const [boton, panel] of [
    [/^Cambiar de aplicación/, ".apps-panel"],
    [/^Notificaciones/, ".avisos-panel"],
    [/^Tema/, ".tema-panel"],
    [/ayuda de esta pantalla/i, ".ayuda-drawer"],
  ] as const) {
    await p.getByRole("button", { name: boton }).click();
    await expect(p.locator(panel)).toBeVisible();
    expect(await tapa(p, p.locator(panel)), panel).toBe(false);
    await p.keyboard.press("Escape");
    await expect(p.locator(panel)).toBeHidden();
  }
}

test(titulo("AP01"), async ({ page: p, abrir }) => {
  test.setTimeout(180_000);
  for (const permisos of [
    { EsUsuarioCalidad: true },
    { EsUsuarioAdministrador: true },
    { EsUsuarioTecnico: true },
  ]) {
    const { url } = await abrir({ permisos });
    for (const ruta of RUTAS) {
      await p.goto(`${url}/riesgos/${ruta}`);
      await expect(aviso(p)).toHaveText("Entorno de pruebas: los datos no son reales.");
      await expect(aviso(p)).toBeInViewport({ ratio: 1 });
    }
  }

  const puerta = await abrir({ permisos: { EsUsuarioCalidad: true } });
  let modo: "ver" | "actuar" | undefined;
  puerta.interceptarApi = (rutaApp) => {
    if (rutaApp.startsWith("/api/expedientes/buscar")) return { estado: 200, cuerpo: EXPEDIENTES };
    if (rutaApp !== "/api/me" || !modo) return undefined;
    const suplantacion = { actor: "Persona Prueba09", modo };
    const persona = { nombre: "Persona Prueba03", rol: "calidad", tablero: true };
    return { estado: 200, cuerpo: { ...persona, entornoPruebas: true, suplantacion } };
  };
  const nueva = async () => {
    await p.goto(`${puerta.url}/riesgos/gestiones/nueva`);
    await p.getByRole("button", { name: /^Seleccionar/ }).click();
    await expect(p.getByLabel("Nombre del proyecto")).toBeVisible();
    await p.evaluate(() => window.scrollTo(0, 0));
  };

  await nueva();
  await captura(p, "AP01", "-a-claro");
  await menusPorEncima(p);
  await p.emulateMedia({ colorScheme: "dark" });
  await p.evaluate(() => {
    document.documentElement.dataset.tema = "oscuro";
  });
  await captura(p, "AP01", "-b-oscuro");
  await p.emulateMedia({ colorScheme: null });

  // Narrow: alone and below the impersonation strip; the focused field is never underneath.
  await p.setViewportSize({ width: 390, height: 844 });
  for (const [sufijo, actual] of [
    ["-c-390", undefined],
    ["-d-390-ver", "ver"],
    ["-e-390-actuar", "actuar"],
  ] as const) {
    modo = actual;
    await nueva();
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await captura(p, "AP01", sufijo);
    await menusPorEncima(p);
    const franja = actual ? ((await p.locator(".vtop").boundingBox())?.height ?? 0) : 0;
    if (actual) expect(franja).toBeGreaterThan(0);
    if (actual !== "ver") {
      const campo = p.getByLabel("Nombre del proyecto");
      await campo.evaluate((e, y) => {
        window.scrollBy(0, e.getBoundingClientRect().top - y);
      }, franja + 15);
      await campo.focus();
      const [nota, enfocado] = [await aviso(p).boundingBox(), await campo.boundingBox()];
      expect(nota?.y).toBeCloseTo(franja, 0);
      expect(enfocado?.y).toBeGreaterThanOrEqual((nota?.y ?? 0) + (nota?.height ?? 0));
      await captura(p, "AP01", `${sufijo}-desplazada`);
    }
  }

  await p.getByRole("button", { name: "Guardar gestión de riesgo" }).click();
  const dialogo = p.getByRole("alertdialog", {
    name: "¿Confirma el cambio como Persona Prueba03?",
  });
  await expect(dialogo).toBeVisible();
  expect(await tapa(p, dialogo)).toBe(false);
  await expect(aviso(p)).toBeInViewport({ ratio: 1 });
  await captura(p, "AP01", "-f-390-confirmar");
});
