import { connect } from "node:net";
import { expect, type Page } from "@playwright/test";
import { captura, constancia, guardarSalida, respuestaDeMe, test, titulo } from "./ayudas.js";

const NOMBRE = "Persona Prueba01";

const lanzadera = (p: Page) => p.getByRole("link", { name: "Volver a la Lanzadera" });
const menu = (p: Page) => p.getByRole("navigation", { name: "Menú principal de APGEDYS" });

async function sinDatos(p: Page, cuerpo: string): Promise<void> {
  expect(Object.keys(JSON.parse(cuerpo))).toEqual(["error"]);
  await expect(menu(p)).toHaveCount(0);
  await expect(p.locator(".me")).toHaveCount(0);
  await expect(p.locator("body")).not.toContainText(NOMBRE);
}

for (const [id, pase] of [
  ["EU02", "sin pase"],
  ["EU05", { cambios: { aud: "condor" } }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir(pase);
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/apgedys/`));
    expect(me.estado).toBe(401);
    await expect(p.getByRole("alert")).toHaveText(
      "No ha iniciado sesión. Entre desde la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
    await lanzadera(p).click();
    await expect(p.getByRole("heading", { name: "Lanzadera de prueba" })).toBeVisible();
  });
}

for (const [id, permisos] of [
  ["EU03", {}],
  ["EU04", { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true }],
] as const) {
  test(titulo(id), async ({ page: p, abrir }) => {
    const puerta = await abrir({ permisos });
    const me = await respuestaDeMe(p, () => p.goto(`${puerta.url}/apgedys/`));
    expect(me.estado).toBe(403);
    await expect(p.getByRole("alert")).toHaveText(
      "No tiene acceso a APGEDYS. Pídalo a quien administra la Lanzadera.",
    );
    await sinDatos(p, me.cuerpo);
    await expect(lanzadera(p)).toBeVisible();
    await captura(p.locator("main"), id);
    constancia(id, p, puerta, me);
  });
}

test(titulo("ED01"), async ({ servidor }) => {
  const peticion =
    "GET http://web.invalid/api/me HTTP/1.1\r\nHost: web.invalid\r\nConnection: close\r\n\r\n";
  const respuesta = await new Promise<string>((resolve, reject) => {
    const socket = connect(servidor.puerto, "127.0.0.1", () => socket.write(peticion));
    let texto = "";
    socket.setEncoding("utf8");
    socket.on("data", (trozo) => {
      texto += trozo;
    });
    socket.on("end", () => resolve(texto));
    socket.on("error", reject);
  });
  guardarSalida("ED01", `${peticion}${respuesta}\n`);
  const [cabeceras = "", cuerpo = ""] = respuesta.split("\r\n\r\n");
  expect(cabeceras.split("\r\n")[0]).toBe("HTTP/1.1 401 Unauthorized");
  expect(JSON.parse(cuerpo)).toEqual({ error: "Sesión no iniciada." });
});
