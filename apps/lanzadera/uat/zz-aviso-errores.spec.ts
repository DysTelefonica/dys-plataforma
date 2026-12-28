import { expect } from "@playwright/test";
import { caso, sesionAdmin, sql } from "./comun.js";

/*
 * El aviso de un error inesperado. Se provoca uno de verdad: se aparta un momento la tabla que lee una ruta de lectura
 * (los avisos de la persona) y se restituye siempre al acabar. La cola se lee con el dueño de la base de pruebas.
 * No registra personas: usa la administradora del arranque, así que puede ir antes que los ficheros que las cuentan.
 */
const ASUNTO = "Error inesperado en la Lanzadera";
const DESTINO = "errores@ejemplo.invalid";

const correos = () =>
  Number(sql(`SELECT count(*) FROM correos_legacy.tbcorreosenviados WHERE asunto = '${ASUNTO}'`));

caso("UAT-89", async ({ browser }) => {
  // Una página que otro caso dejó abierta pide los avisos cada minuto y se quedaría con el único correo de la hora.
  // Se dejan sin conexión en vez de cerrarlas: cerrar saca antes una captura de cada una y agota el tiempo del caso.
  await Promise.all(browser.contexts().map((contexto) => contexto.setOffline(true)));
  const quien = await sesionAdmin();
  expect(correos()).toBe(0);

  sql("ALTER TABLE lanzadera.avisos_usuario RENAME TO avisos_usuario_apartada");
  let primera: Awaited<ReturnType<typeof quien.get>>;
  let segunda: Awaited<ReturnType<typeof quien.get>>;
  try {
    primera = await quien.get("/api/avisos?correo=lectura@ejemplo.invalid");
    // La respuesta no espera al correo: se espera a que el trabajo de fondo lo ponga.
    await expect.poll(correos, { timeout: 15_000 }).toBe(1);
    segunda = await quien.get("/api/avisos");
    // Un segundo error dentro de la misma hora: se da margen para que un segundo correo se pusiera si el límite fallara.
    await new Promise((r) => setTimeout(r, 1500));
  } finally {
    sql("ALTER TABLE lanzadera.avisos_usuario_apartada RENAME TO avisos_usuario");
  }

  // Lo que ve la persona: un error del servidor, y la cabecera con la que se busca en el registro.
  expect(primera.status()).toBe(500);
  expect(segunda.status()).toBe(500);
  const correlacion = primera.headers()["x-correlation-id"];
  expect(correlacion).toBeTruthy();

  // Un solo correo, con el texto acordado y sin datos de la persona ni del error.
  expect(correos()).toBe(1);
  const fila = JSON.parse(
    sql(
      `SELECT row_to_json(t) FROM (SELECT aplicacion, destinatarios, destinatariosconcopia, destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml FROM correos_legacy.tbcorreosenviados WHERE asunto = '${ASUNTO}') t`,
    ),
  );
  expect(fila).toMatchObject({
    aplicacion: "Lanzadera",
    destinatarios: DESTINO,
    destinatariosconcopia: null,
    destinatariosconcopiaoculta: "copia@ejemplo.invalid",
    asunto: ASUNTO,
    cuerpohtml: 0,
  });
  const lineas: string[] = fila.cuerpo.split("\r\n");
  expect(lineas[0]).toBe("Estimado equipo de administración:");
  expect(lineas).toContain("La Lanzadera ha respondido con un error inesperado.");
  expect(lineas.find((l) => l.startsWith("Ocurrió el "))).toMatch(
    /^Ocurrió el \d\d\/\d\d\/\d{4} a las \d\d:\d\d \(hora de Madrid\)\.$/,
  );
  expect(lineas).toContain("Petición: GET /api/avisos");
  expect(lineas).toContain(`Identificador de correlación: ${correlacion}`);
  expect(lineas).toContain("Código de error de PostgreSQL: 42P01");
  expect(lineas.at(-1)).toBe("Un cordial saludo.");
  for (const dato of [
    "lectura@ejemplo.invalid",
    "avisos_usuario",
    "does not exist",
    "relation",
    "    at ",
    "lanzadera_sid",
    "127.0.0.1",
  ]) {
    expect(fila.cuerpo, dato).not.toContain(dato);
  }
  await quien.dispose();
});
