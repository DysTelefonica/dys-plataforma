import { expect, type Page } from "@playwright/test";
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
  zona(p, lugar).locator(`[data-pendiente="${clave}"]`);

test(titulo("PD01"), async ({ page, abrir, servidorConBase: { databaseUrl } }) => {
  test.setTimeout(180_000);
  await preparar(databaseUrl);
  try {
    const puertas = new Map<object, string>();
    for (const pase of [ADMIN, CALIDAD, TECNICO]) puertas.set(pase, (await abrir(pase)).url);
    let abierta = "";
    let vistas = 0;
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
          await expect(boton, donde).toHaveAttribute("aria-disabled", "true");
          // The one to advance names the next phase.
          await expect(boton, donde).toContainText(
            pendiente.aSiguiente ? /Avanzar a '[^']+'/ : pendiente.nombre,
          );
          await expect(boton, donde).toContainText("Próximamente");
          vistas += 1;
        }
      }
    }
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
