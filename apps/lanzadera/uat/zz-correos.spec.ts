import { expect, test } from "@playwright/test";
import {
  admin,
  anonimo,
  azar,
  caso,
  conAcceso,
  iniciar,
  MENSAJE_INCORRECTO,
  menu,
  modificarFila,
  type Persona,
  paginaNueva,
  sesionAdmin,
  sql,
} from "./comun.js";

/*
 * El bloqueo de una cuenta por fallos y su aviso por correo. Se lleva la cuenta a 49 fallos en la base (no se hacen 50
 * intentos: la dirección solo admite 50 fallos cada 15 minutos para todas las personas) y se provoca el último; el final
 * del bloqueo se adelanta en la base, porque no se espera 15 minutos. La cola se lee con el dueño de la base de pruebas.
 * Fallos de contraseña que provocan contra el límite de la dirección: UAT-61, 9; UAT-62, 3.
 *
 * Va el último, tras los ficheros que cuentan o recorren personas: registra las suyas al empezar.
 */
const gente = {} as Record<
  "bloqueada" | "vuelve" | "desactivada" | "bloqueadaEnAccess" | "soloDireccion",
  Persona
>;
const mala = `mala-${azar()}-${azar()}`;

test.beforeAll(async () => {
  const quien = await sesionAdmin();
  const nombres = {
    bloqueada: "Persona Prueba91",
    vuelve: "Persona Prueba92",
    desactivada: "Persona Prueba93",
    bloqueadaEnAccess: "Persona Prueba94",
    soloDireccion: "Persona Prueba95",
  } as const;
  for (const [clave, nombre] of Object.entries(nombres) as [keyof typeof nombres, string][]) {
    gente[clave] = await conAcceso(quien, nombre);
  }
  await quien.dispose();
});

const actualizar = (consulta: string) => expect(sql(consulta)).toBe("UPDATE 1");
const cuenta = (id: number) =>
  sql(
    `SELECT fallos_login || '|' || (bloqueado_hasta IS NOT NULL) FROM lanzadera.usuarios WHERE id = ${id}`,
  );
const avisosDe = (nombre: string) =>
  Number(
    sql(`SELECT count(*) FROM correos_legacy.tbcorreosenviados WHERE asunto LIKE '%${nombre}%'`),
  );
/** Deja la cuenta a un fallo del tope. */
const aUnFallo = (id: number) =>
  actualizar(
    `UPDATE lanzadera.usuarios SET fallos_login = 49, bloqueado_hasta = NULL WHERE id = ${id}`,
  );
/** Adelanta el final del bloqueo: no se esperan 15 minutos. */
const terminarBloqueo = (id: number) =>
  actualizar(
    `UPDATE lanzadera.usuarios SET bloqueado_hasta = now() - interval '1 minute' WHERE id = ${id}`,
  );

caso("UAT-61", async ({ browser }) => {
  const yo = gente.bloqueada;
  const antes = avisosDe(yo.nombre);
  expect(antes).toBe(0);
  const { pagina } = await paginaNueva(browser);
  const sin = await anonimo();

  // El límite por dirección (cinco fallos) no toca la cuenta ni pone ningún aviso: lo comprueba otra persona.
  const otra = gente.soloDireccion;
  for (let i = 0; i < 5; i++) {
    const r = await sin.post("/api/auth/login", { data: { email: otra.email, password: mala } });
    expect(r.status()).toBe(401);
  }
  expect(avisosDe(otra.nombre)).toBe(0);
  expect(cuenta(otra.id)).toBe("5|false");

  aUnFallo(yo.id);
  const ultimo = await iniciar(pagina, yo.email, mala);
  expect(ultimo.status()).toBe(401);
  expect(await ultimo.json()).toEqual({ error: MENSAJE_INCORRECTO });
  await expect(pagina.getByRole("alert")).toHaveText(MENSAJE_INCORRECTO);
  await expect(menu(pagina)).toHaveCount(0);
  expect(cuenta(yo.id)).toBe("50|true");
  expect(avisosDe(yo.nombre)).toBe(1);

  // Bloqueada: ni con la contraseña buena, y más intentos no ponen más avisos.
  const buena = await sin.post("/api/auth/login", {
    data: { email: yo.email, password: yo.password },
  });
  expect(buena.status()).toBe(401);
  expect(await buena.json()).toEqual({ error: MENSAJE_INCORRECTO });
  for (let i = 0; i < 2; i++) {
    await sin.post("/api/auth/login", { data: { email: yo.email, password: mala } });
  }
  expect(cuenta(yo.id)).toBe("50|true");
  expect(avisosDe(yo.nombre)).toBe(1);
});

caso("UAT-62", async ({ browser }) => {
  const yo = gente.vuelve;
  const sin = await anonimo();
  aUnFallo(yo.id);
  expect(
    (await sin.post("/api/auth/login", { data: { email: yo.email, password: mala } })).status(),
  ).toBe(401);
  expect(cuenta(yo.id)).toBe("50|true");
  expect(avisosDe(yo.nombre)).toBe(1);

  terminarBloqueo(yo.id);
  const { pagina, contexto } = await paginaNueva(browser);
  const entra = await iniciar(pagina, yo.email, yo.password);
  expect(entra.status()).toBe(204);
  await expect(menu(pagina).getByText("Inicio")).toBeVisible();
  await contexto.close();
  expect(cuenta(yo.id)).toBe("0|false");
  expect(avisosDe(yo.nombre)).toBe(1);

  // Quien en Access está desactivada o con fecha de bloqueo no entra al terminar el bloqueo, y la web no escribe en su fila.
  const conAccess = [
    [gente.desactivada, "activado = 0"],
    [gente.bloqueadaEnAccess, "fechabloqueo = '2029-01-01 00:00:00'"],
  ] as const;
  for (const [persona, cambio] of conAccess) {
    aUnFallo(persona.id);
    expect(
      (
        await sin.post("/api/auth/login", { data: { email: persona.email, password: mala } })
      ).status(),
    ).toBe(401);
    expect(cuenta(persona.id)).toBe("50|true");
    modificarFila(persona.email, cambio);
    const fila = () =>
      sql(
        `SELECT activado || '|' || coalesce(fechabloqueo::text, '') || '|' || coalesce(fechabaja::text, '') FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${persona.email}'`,
      );
    const antes = fila();
    terminarBloqueo(persona.id);
    const r = await sin.post("/api/auth/login", {
      data: { email: persona.email, password: persona.password },
    });
    expect(r.status()).toBe(401);
    expect(await r.json()).toEqual({ error: MENSAJE_INCORRECTO });
    expect(fila()).toBe(antes);
  }
  // Y entre ellas, la fecha de bloqueo sigue siendo la de Access y la otra persona sigue sin ninguna.
  expect(
    sql(
      `SELECT count(*) FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${gente.desactivada.email}' AND fechabloqueo IS NULL`,
    ),
  ).toBe("1");
});

caso("UAT-63", async () => {
  const yo = gente.bloqueada;
  const fila = JSON.parse(
    sql(
      `SELECT row_to_json(t) FROM (SELECT aplicacion, destinatarios, destinatariosconcopia, destinatariosconcopiaoculta, asunto, cuerpo, cuerpohtml FROM correos_legacy.tbcorreosenviados WHERE asunto LIKE '%${yo.nombre}%') t`,
    ),
  );
  expect(fila).toMatchObject({
    aplicacion: "Lanzadera",
    destinatariosconcopia: null,
    destinatariosconcopiaoculta: "copia@ejemplo.invalid",
    asunto: `Cuenta bloqueada en la Lanzadera: ${yo.nombre}`,
    cuerpohtml: 0,
  });
  // Solo las personas administradoras generales activas de Access en este momento (otros casos han creado más): ni quien
  // administra una aplicación, ni la persona bloqueada.
  const administradoras = sql(
    "SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones WHERE esadministrador = 'Sí' AND activado = -1 AND fechabaja IS NULL AND fechabloqueo IS NULL",
  )
    .split("\n")
    .sort();
  expect(administradoras).toContain(admin().email);
  expect(administradoras).not.toContain(yo.email);
  expect((fila.destinatarios as string).split(";").sort()).toEqual(administradoras);
  const cuerpo: string = fila.cuerpo;
  expect(cuerpo).toContain("Estimado equipo de administración:");
  expect(cuerpo).toContain(`${yo.nombre} (${yo.email})`);
  expect(cuerpo).toMatch(/Bloqueada el \d\d\/\d\d\/\d{4} a las \d\d:\d\d \(hora de Madrid\)\./);
  expect(cuerpo).toMatch(
    /a partir del \d\d\/\d\d\/\d{4} a las \d\d:\d\d \(hora de Madrid\), con su contraseña\./,
  );
  for (const dato of [mala, yo.password, "127.0.0.1", "argon2", "password"]) {
    expect(cuerpo, dato).not.toContain(dato);
    expect(fila.asunto, dato).not.toContain(dato);
  }
});
