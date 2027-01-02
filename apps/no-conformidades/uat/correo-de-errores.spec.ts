import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { captura, conBasePropia, REGISTRO, titulo } from "./ayudas.js";
import { CALIDAD } from "./edicion.js";

const ERRORES = "uat-errores@ejemplo.invalid";
const test = conBasePropia({ CORREO_ERRORES: ERRORES });

test(`${titulo("CO08")} [NC-216/avisar-de-un-error]`, async ({
  page: p,
  abrirConBase,
  enLaBase,
}) => {
  const { url } = await abrirConBase(CALIDAD);
  const avisos = () =>
    enLaBase(
      `SELECT destinatarios, originador, asunto, cuerpo FROM correos_legacy.tbcorreosenviados
        WHERE cuerpo LIKE 'PANTALLA DEL ERROR: GET /api/tipos%'`,
    );
  // Un error imprevisto: falta una tabla.
  await enLaBase("ALTER TABLE noconformidades_legacy.tbtiposncproyectos RENAME TO otra");
  try {
    await p.goto(`${url}/nc/tipos`);
    await expect(p.locator("main").getByRole("alert")).toBeVisible();
    await expect(p.locator("main")).not.toContainText("tbtiposncproyectos");
    await captura(p, "CO08", "-lo-que-ve-la-persona");
    // Se encola sin hacer esperar a quien lo ha sufrido.
    await expect.poll(async () => (await avisos()).length).toBe(1);
  } finally {
    await enLaBase("ALTER TABLE noconformidades_legacy.otra RENAME TO tbtiposncproyectos");
  }
  const [aviso] = await avisos();
  expect(aviso).toMatchObject({
    destinatarios: ERRORES,
    originador: "prueba03",
    asunto: expect.stringMatching(/^Error en NO CONFORMIDADES/),
  });
  const cuerpo = String(aviso?.cuerpo);
  expect(cuerpo).not.toContain("tbtiposncproyectos");
  // Con el número que da se encuentra ese error en el registro del servidor.
  const [, peticion] = cuerpo.match(/PETICIÓN: (\S+)\./) ?? [];
  const lineas = readFileSync(REGISTRO, "utf8")
    .split("\n")
    .filter((l) => l.includes(`"${peticion}"`));
  expect(lineas.join()).toContain("Unhandled error in GET /api/tipos");
});
