import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_INTENTOS_IP } from "../src/server/auth.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";
import {
  auditoriaDeEnlaces,
  cola,
  DIRECCION,
  ENCENDIDO,
  enlaces,
  esperarCola,
  foto,
  idDe,
  legacy,
  MENSAJE_ENLACE,
  olvido,
  PRUEBAS,
  REALES,
  sha,
  sinCola,
  tokenDe,
  usarEnlace,
  vaciar,
} from "./apoyo-enlace-correo.js";
import {
  CREDENCIALES,
  conBd,
  contrasenaDe,
  contrasenaNueva,
  crearApp,
  DESCONOCIDA,
  ELENA,
  IVAN,
  JORGE,
  LUCIA,
  login,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

/*
 * F004: «He olvidado mi contraseña» pone en la cola un correo con el enlace de un solo uso. La respuesta es siempre la
 * misma y no espera al trabajo: lo que pasa con la cuenta se mira en la cola, en los enlaces y en la auditoría.
 */
const RECIBIDO = { recibido: true };
const MALA = `mala-${Math.random().toString(36).slice(2)}-contrasena`;
const HORA = 3_600_000;

let app: FastifyInstance | undefined;
let ahora: Date;
beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await vaciar();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** La app con la hora de `ahora`, el correo dado y un registro en memoria. */
async function arrancar(
  opciones: {
    correo?: typeof REALES;
    enlace?: typeof ENCENDIDO | undefined;
    trustProxy?: boolean;
    webRoot?: string;
  } = {},
) {
  const memoria = registroEnMemoria();
  app = await crearApp(
    () => ahora,
    opciones.trustProxy,
    undefined,
    undefined,
    undefined,
    memoria.logger,
    opciones.correo ?? REALES,
    "enlace" in opciones ? opciones.enlace : ENCENDIDO,
    opciones.webRoot,
  );
  return {
    app,
    ...memoria,
    acciones: () => memoria.eventos().map((e) => e.event.action as string),
  };
}
/** Cierra la app: espera al trabajo de fondo que quedaba. */
async function cerrar() {
  await app?.close();
  app = undefined;
}

describe("S1, S12, S14 · el correo y el enlace", () => {
  it("pone un correo para la persona con un enlace de 24 horas, lo audita sin datos personales y responde lo de siempre", async () => {
    const { app: a } = await arrancar();
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    const r = await olvido(a, LUCIA.toUpperCase());
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual(RECIBIDO);

    const [fila, ...otras] = await esperarCola(1);
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({
      aplicacion: "Lanzadera",
      // Sin sesión no hay quien lo provoque: no se da por hecho que sea la persona.
      originador: null,
      destinatarios: LUCIA,
      destinatariosconcopia: null,
      // La instalación tiene copia oculta, pero este correo no la lleva: quien lea el enlace puede usarlo.
      destinatariosconcopiaoculta: null,
      cuerpohtml: 0,
      asunto: "Enlace para elegir su contraseña de la Lanzadera web",
    });
    const token = tokenDe(fila?.cuerpo ?? null);

    const id = await idDe(LUCIA);
    expect(await enlaces()).toMatchObject([
      {
        usuario_id: id,
        creado_por: null,
        token_hash: sha(token),
        creado_en: ahora,
        expira_en: new Date(ahora.getTime() + 24 * HORA),
        usado_en: null,
        cancelado_en: null,
      },
    ]);
    const auditoria = await auditoriaDeEnlaces();
    expect(auditoria).toMatchObject([
      { actor_id: null, sujeto_id: id, detalle: { canceladas: 0, medio: "correo" } },
    ]);
    const texto = JSON.stringify(auditoria);
    for (const dato of [token, LUCIA, "Persona Prueba25", DIRECCION]) {
      expect(texto).not.toContain(dato);
    }
  });

  it("el texto: usted, CRLF, la persona, el enlace en su propia línea, 24 horas, un solo uso, que otro lo cancela y que se puede ignorar", async () => {
    const { app: a } = await arrancar();
    await olvido(a, LUCIA);
    const [fila] = await esperarCola(1);
    const cuerpo = fila?.cuerpo ?? "";
    expect(cuerpo).not.toMatch(/(?<!\r)\n/);
    const lineas = cuerpo.split("\r\n");
    expect(lineas[0]).toBe("Estimado/a Persona Prueba25:");
    const enlace = lineas.filter((l) => l.startsWith("https://"));
    expect(enlace).toEqual([`${DIRECCION}/acceso#${tokenDe(cuerpo)}`]);
    expect(cuerpo).toContain("válido durante 24 horas");
    expect(cuerpo).toContain("una sola vez");
    expect(cuerpo).toContain("Si solicita otro enlace, este dejará de valer.");
    expect(cuerpo).toContain(
      "Si usted no lo ha solicitado, puede ignorar este mensaje y avisar a quien administra la Lanzadera.",
    );
    // El asunto no lleva datos personales.
    for (const dato of [LUCIA, "Persona Prueba25", "acceso#"]) {
      expect(fila?.asunto).not.toContain(dato);
    }
  });

  it("sirve una sola vez y un enlace nuevo cancela el anterior", async () => {
    const { app: a } = await arrancar();
    await olvido(a, LUCIA);
    ahora = new Date(ahora.getTime() + 1000);
    await olvido(a, LUCIA);
    const [primero, segundo] = (await esperarCola(2)).map((f) => tokenDe(f.cuerpo));
    expect(primero).not.toBe(segundo);
    expect(await auditoriaDeEnlaces()).toMatchObject([
      { detalle: { canceladas: 0, medio: "correo" } },
      { detalle: { canceladas: 1, medio: "correo" } },
    ]);

    const clave = contrasenaNueva();
    const viejo = await usarEnlace(a, primero ?? "", clave);
    expect(viejo.statusCode).toBe(400);
    expect(viejo.json()).toEqual({ error: MENSAJE_ENLACE });
    expect((await usarEnlace(a, segundo ?? "", clave)).statusCode).toBe(204);
    expect((await usarEnlace(a, segundo ?? "", contrasenaNueva())).statusCode).toBe(400);
    expect((await login(a, LUCIA, clave)).statusCode).toBe(204);
  });

  it("vale hasta justo antes de las 24 horas", async () => {
    const { app: a } = await arrancar();
    await olvido(a, LUCIA);
    const [fila] = await esperarCola(1);
    ahora = new Date(ahora.getTime() + 24 * HORA);
    expect((await usarEnlace(a, tokenDe(fila?.cuerpo ?? null), contrasenaNueva())).statusCode).toBe(
      400,
    );
  });
});

describe("S2 · las personas administradoras generales no reciben enlace", () => {
  it("responde igual que a cualquiera y no deja nada: ni correo, ni enlace, ni auditoría", async () => {
    const { app: a } = await arrancar();
    const desconocida = await olvido(a, DESCONOCIDA);
    for (const admin of [MARTA, IVAN, MARTA.toUpperCase()]) {
      const r = await olvido(a, admin);
      expect(r.statusCode).toBe(desconocida.statusCode);
      expect(r.body).toBe(desconocida.body);
    }
    // Control: la misma función, con una persona corriente, sí pone su correo; así lo anterior no es un vacío.
    await olvido(a, JORGE);
    await cerrar();
    const filas = await cola();
    expect(filas.map((f) => f.destinatarios)).toEqual([JORGE]);
    expect(await enlaces()).toHaveLength(1);
    expect(await auditoriaDeEnlaces()).toHaveLength(1);
  });
});

describe("S3 · abrir el enlace no lo consume", () => {
  it("lo gasta guardar la contraseña, no abrir la página (ni dos veces, ni con GET, HEAD o la ruta de la API)", async () => {
    const carpeta = mkdtempSync(join(tmpdir(), "lanzadera-web-"));
    writeFileSync(join(carpeta, "index.html"), "<!doctype html><title>Lanzadera</title>");
    const { app: a } = await arrancar({ webRoot: carpeta });
    await olvido(a, LUCIA);
    const [fila] = await esperarCola(1);
    const token = tokenDe(fila?.cuerpo ?? null);

    // Un filtro de correo abre la dirección antes que la persona: el fragmento nunca llega al servidor.
    for (const metodo of ["GET", "HEAD", "GET"] as const) {
      const r = await a.inject({ method: metodo, url: "/acceso" });
      expect(r.statusCode).toBe(200);
    }
    for (const url of [`/acceso?${token}`, `/api/acceso?token=${token}`]) {
      await a.inject({ method: "GET", url });
    }
    expect((await enlaces()).map((e) => e.usado_en)).toEqual([null]);

    expect((await usarEnlace(a, token, contrasenaNueva())).statusCode).toBe(204);
    expect((await enlaces()).map((e) => e.usado_en)).toEqual([ahora]);
    expect((await usarEnlace(a, token, contrasenaNueva())).statusCode).toBe(400);
  });

  it("una contraseña rechazada tampoco lo consume", async () => {
    const { app: a } = await arrancar();
    await olvido(a, LUCIA);
    const [fila] = await esperarCola(1);
    const token = tokenDe(fila?.cuerpo ?? null);
    expect((await usarEnlace(a, token, "12345678901234")).statusCode).toBe(400);
    expect((await enlaces()).map((e) => e.usado_en)).toEqual([null]);
    expect((await usarEnlace(a, token, contrasenaNueva())).statusCode).toBe(204);
  });
});

describe("S4 · la dirección sale de la configuración", () => {
  it("ninguna cabecera la cambia", async () => {
    const { app: a } = await arrancar({ trustProxy: true });
    await olvido(a, LUCIA, {
      headers: {
        host: "intruso.ejemplo.invalid",
        "x-forwarded-host": "intruso.ejemplo.invalid",
        "x-forwarded-proto": "http",
        forwarded: "host=intruso.ejemplo.invalid;proto=http",
        origin: "https://intruso.ejemplo.invalid",
        referer: "https://intruso.ejemplo.invalid/",
      },
    });
    const [fila] = await esperarCola(1);
    expect(fila?.cuerpo).toContain(`\r\n${DIRECCION}/acceso#`);
    expect(fila?.cuerpo).not.toContain("intruso");
  });
});

describe("S5 · límites por cuenta y por dirección", () => {
  it("por cuenta: tres correos en 60 minutos, contados de la base, y la respuesta no cambia", async () => {
    const { app: a } = await arrancar();
    const respuestas = [];
    for (let i = 0; i < 4; i++) {
      ahora = new Date(ahora.getTime() + 1000);
      respuestas.push(await olvido(a, LUCIA));
    }
    expect(new Set(respuestas.map((r) => `${r.statusCode} ${r.body}`)).size).toBe(1);
    await cerrar();
    expect(await cola()).toHaveLength(3);
    expect(await auditoriaDeEnlaces()).toHaveLength(3);
    expect(await enlaces()).toHaveLength(3);

    // Reiniciada la aplicación, la cuenta sigue contada: sale de la base.
    const { app: otra } = await arrancar();
    await olvido(otra, LUCIA);
    await cerrar();
    expect(await cola()).toHaveLength(3);

    // Pasada la ventana, vuelve a valer.
    ahora = new Date(ahora.getTime() + HORA + 5000);
    const { app: despues } = await arrancar();
    await olvido(despues, LUCIA);
    expect(await esperarCola(4)).toHaveLength(4);
  });

  it("por cuenta: no cuenta el de otra persona ni los enlaces que se dan en pantalla", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    for (let i = 0; i < 3; i++) {
      const r = await a.inject({
        method: "POST",
        url: `/api/admin/personas/${id}/enlace`,
        headers: { cookie },
      });
      expect(r.statusCode).toBe(201);
    }
    for (let i = 0; i < 3; i++) await olvido(a, JORGE);
    await olvido(a, LUCIA);
    await cerrar();
    const filas = await cola();
    expect(filas.filter((f) => f.destinatarios === LUCIA)).toHaveLength(1);
    expect(filas.filter((f) => f.destinatarios === JORGE)).toHaveLength(3);
  });

  it("por dirección: 429 al agotar su presupuesto, sea cual sea la cuenta, y otra dirección no lo nota", async () => {
    const { app: a } = await arrancar();
    for (let i = 0; i < 20; i++) {
      expect((await olvido(a, DESCONOCIDA, { ip: "10.1.0.1" })).statusCode).toBe(202);
    }
    const r = await olvido(a, LUCIA, { ip: "10.1.0.1" });
    expect(r.statusCode).toBe(429);
    expect(r.headers["retry-after"]).toBeDefined();
    const igual = await olvido(a, DESCONOCIDA, { ip: "10.1.0.1" });
    expect(igual.statusCode).toBe(429);
    expect(igual.body).toBe(r.body);
    expect((await olvido(a, LUCIA, { ip: "10.1.0.2" })).statusCode).toBe(202);
    await cerrar();
    expect((await cola()).map((f) => f.destinatarios)).toEqual([LUCIA]);
  });

  it("por dirección: no comparte presupuesto con los fallos de inicio de sesión", async () => {
    const { app: a } = await arrancar();
    // Agotar el olvido no impide entrar.
    for (let i = 0; i < 20; i++) await olvido(a, DESCONOCIDA, { ip: "10.1.1.1" });
    expect((await olvido(a, LUCIA, { ip: "10.1.1.1" })).statusCode).toBe(429);
    const entra = await a.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "10.1.1.1",
      payload: { email: DESCONOCIDA, password: MALA },
    });
    expect(entra.statusCode).toBe(401);
    // Y agotar los fallos de inicio de sesión no impide pedir el enlace.
    for (let i = 0; i < MAX_INTENTOS_IP; i++) {
      await a.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: "10.1.1.2",
        payload: { email: DESCONOCIDA, password: MALA },
      });
    }
    const bloqueado = await a.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "10.1.1.2",
      payload: { email: DESCONOCIDA, password: MALA },
    });
    expect(bloqueado.statusCode).toBe(429);
    expect((await olvido(a, LUCIA, { ip: "10.1.1.2" })).statusCode).toBe(202);
  }, 60_000);

  it("ni el enlace, ni el token, ni la dirección de correo, ni el nombre llegan al registro", async () => {
    const { app: a, lineas } = await arrancar();
    await olvido(a, LUCIA, { ip: "10.1.2.1" });
    await olvido(a, DESCONOCIDA, { ip: "10.1.2.1" });
    await olvido(a, MARTA, { ip: "10.1.2.1" });
    const [fila] = await esperarCola(1);
    await cerrar();
    const registro = lineas.join("");
    for (const dato of [
      tokenDe(fila?.cuerpo ?? null),
      DIRECCION,
      "acceso#",
      LUCIA,
      DESCONOCIDA,
      MARTA,
      "Persona Prueba25",
    ]) {
      expect(registro, dato).not.toContain(dato);
    }
  });
});

describe("S6 · apagada, no existe", () => {
  it("sin configurar: la web no ofrece la función, la ruta no existe y nada se encola", async () => {
    const { app: a } = await arrancar({ enlace: undefined });
    const opciones = await a.inject({ url: "/api/auth/opciones" });
    expect(opciones.statusCode).toBe(200);
    expect(opciones.json()).toEqual({ enlacePorCorreo: false });
    const r = await olvido(a, LUCIA);
    expect(r.statusCode).toBe(404);
    await cerrar();
    expect(await foto()).toEqual({ enlaces: [], auditoria: [], cola: [] });
  });

  it("encendida: la web la ofrece, sin sesión y sin datos personales", async () => {
    const { app: a } = await arrancar();
    const opciones = await a.inject({ url: "/api/auth/opciones" });
    expect(opciones.statusCode).toBe(200);
    expect(opciones.json()).toEqual({ enlacePorCorreo: true });
    expect(opciones.cookies).toHaveLength(0);
  });
});

describe("S7 · la misma respuesta, sin esperar al trabajo", () => {
  /** La respuesta que da cualquiera, sin cabeceras que varían por sí solas. */
  const forma = (r: Awaited<ReturnType<typeof olvido>>) => ({
    estado: r.statusCode,
    cuerpo: r.body,
    cookies: r.cookies,
    reintento: r.headers["retry-after"],
    tipo: r.headers["content-type"],
    longitud: r.headers["content-length"],
    cache: r.headers["cache-control"],
  });

  it("es la misma exista o no la cuenta, esté desactivada, bloqueada, sea de administración, supere su límite o falle la cola", async () => {
    const { app: a, lineas } = await arrancar();
    await ponerPersona(JORGE, { activado: 0 });
    await ponerPersona(ELENA, { fechabloqueo: new Date("2029-01-01T00:00:00Z") });
    const desconocida = forma(await olvido(a, DESCONOCIDA));
    expect(desconocida).toMatchObject({ estado: 202, cuerpo: JSON.stringify(RECIBIDO) });

    const casos: [string, string][] = [
      ["activa", LUCIA],
      ["desactivada", JORGE],
      ["bloqueada en Access", ELENA],
      ["administradora", MARTA],
    ];
    for (const [nombre, correo] of casos) {
      expect(forma(await olvido(a, correo)), nombre).toEqual(desconocida);
    }
    // Con tres correos ya puestos a la cuenta, el cuarto sobra y se responde igual.
    for (let i = 0; i < 3; i++) {
      ahora = new Date(ahora.getTime() + 1000);
      expect(forma(await olvido(a, LUCIA)), "límite").toEqual(desconocida);
    }
    await cerrar();
    expect((await cola()).map((f) => f.destinatarios)).toEqual([LUCIA, LUCIA, LUCIA]);

    // Y con la cola rota.
    ahora = new Date(ahora.getTime() + 2 * HORA);
    const { lineas: lineasB, acciones, app: b } = await arrancar();
    const rota = await sinCola(async () => {
      const r = forma(await olvido(b, LUCIA));
      await cerrar();
      return r;
    });
    expect(rota).toEqual(desconocida);
    expect(acciones()).toContain("enlace_correo.fallo");
    // Nada de lo ocurrido en el trabajo de fondo lleva datos: solo el nombre del suceso.
    const registro = [...lineas, ...lineasB].join("");
    for (const dato of [LUCIA, JORGE, MARTA, ELENA, "Persona Prueba25", "acceso#"]) {
      expect(registro, dato).not.toContain(dato);
    }
  });

  it("un cuerpo mal formado da 400, igual para todos", async () => {
    const { app: a } = await arrancar();
    const malos: unknown[] = [undefined, null, 5, "", "   ", { x: 1 }, "a".repeat(300)];
    for (const malo of malos) {
      for (const [ip, correo] of [
        ["10.2.0.1", LUCIA],
        ["10.2.0.2", DESCONOCIDA],
      ] as const) {
        void correo;
        const r = await a.inject({
          method: "POST",
          url: "/api/auth/olvido",
          remoteAddress: ip,
          payload: { email: malo },
        });
        expect(r.statusCode, String(malo)).toBe(400);
      }
    }
    const sinCuerpo = await a.inject({ method: "POST", url: "/api/auth/olvido" });
    expect(sinCuerpo.statusCode).toBe(400);
    await cerrar();
    expect(await cola()).toEqual([]);
  });

  it("responde sin esperar al trabajo, que sigue y termina", async () => {
    const { app: a } = await arrancar();
    const id = await idDe(LUCIA);
    // Otra conexión retiene la fila de la persona: el trabajo no puede acabar mientras tanto.
    const db = createDb(loadDatabaseUrl());
    let liberar = () => {};
    let tomada = () => {};
    const tomadaP = new Promise<void>((r) => {
      tomada = r;
    });
    const libre = new Promise<void>((r) => {
      liberar = r;
    });
    const reteniendo = db
      .transaction()
      .execute(async (trx) => {
        await trx.selectFrom("usuarios").select("id").where("id", "=", id).forUpdate().execute();
        tomada();
        await libre;
      })
      .finally(() => db.destroy());
    await tomadaP;
    try {
      const r = await olvido(a, LUCIA);
      expect(r.statusCode).toBe(202);
      expect(r.json()).toEqual(RECIBIDO);
      expect(await cola()).toEqual([]);
    } finally {
      liberar();
      await reteniendo;
    }
    expect(await esperarCola(1)).toHaveLength(1);
  });

  it("al cerrar la aplicación se espera al trabajo en curso antes de cerrar la base", async () => {
    const { app: a } = await arrancar();
    const id = await idDe(LUCIA);
    const db = createDb(loadDatabaseUrl());
    let liberar = () => {};
    let tomada = () => {};
    const tomadaP = new Promise<void>((r) => {
      tomada = r;
    });
    const libre = new Promise<void>((r) => {
      liberar = r;
    });
    const reteniendo = db
      .transaction()
      .execute(async (trx) => {
        await trx.selectFrom("usuarios").select("id").where("id", "=", id).forUpdate().execute();
        tomada();
        await libre;
      })
      .finally(() => db.destroy());
    await tomadaP;
    expect((await olvido(a, LUCIA)).statusCode).toBe(202);
    let cerrada = false;
    const cierre = a.close().then(() => {
      cerrada = true;
    });
    await new Promise((r) => setTimeout(r, 500));
    expect(cerrada).toBe(false);
    liberar();
    await reteniendo;
    await cierre;
    app = undefined;
    expect(await cola()).toHaveLength(1);
  });

  it("si otra operación no suelta a la persona, el trabajo se rinde a los 5 segundos y el cierre termina", async () => {
    const { app: a } = await arrancar();
    const id = await idDe(LUCIA);
    const db = createDb(loadDatabaseUrl());
    let liberar = () => {};
    const libre = new Promise<void>((r) => {
      liberar = r;
    });
    let reteniendo: Promise<void> = Promise.resolve();
    await new Promise<void>((tomada) => {
      reteniendo = db.transaction().execute(async (trx) => {
        await trx.selectFrom("usuarios").select("id").where("id", "=", id).forUpdate().execute();
        tomada();
        await libre;
      });
    });
    try {
      expect((await olvido(a, LUCIA)).statusCode).toBe(202);
      const inicio = Date.now();
      await a.close();
      app = undefined;
      expect(Date.now() - inicio).toBeLessThan(9000);
      expect(Date.now() - inicio).toBeGreaterThan(3000);
    } finally {
      liberar();
      await reteniendo;
      await db.destroy();
    }
    expect(await cola()).toHaveLength(0);
    expect(await enlaces()).toEqual([]);
  }, 20_000);
});

describe("S8 · solo una persona activa", () => {
  it.each([
    ["desactivada", { activado: 0 }],
    ["de baja", { fechabaja: new Date("2029-01-01T00:00:00Z") }],
    ["bloqueada en Access", { fechabloqueo: new Date("2029-01-01T00:00:00Z") }],
  ])("quien está %s en el legacy no recibe nada y sigue sin entrar", async (_caso, cambio) => {
    const { app: a } = await arrancar();
    await ponerPersona(LUCIA, cambio);
    expect((await olvido(a, LUCIA)).statusCode).toBe(202);
    expect((await login(a, LUCIA)).statusCode).toBe(401);
    await olvido(a, JORGE);
    await cerrar();
    // Solo el control, una persona corriente, deja correo.
    expect((await cola()).map((f) => f.destinatarios)).toEqual([JORGE]);
    expect(await enlaces()).toHaveLength(1);
    expect(await auditoriaDeEnlaces()).toHaveLength(1);
  });

  it("quien está en el legacy pero no tiene cuenta no recibe nada", async () => {
    const { app: a } = await arrancar();
    const sinCuenta = `sin-cuenta-${CREDENCIALES.correoBase}`;
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
           esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta,
           paratareasprogramadas)
          VALUES (${sinCuenta}, 'Sin cuenta', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(db),
    );
    expect((await olvido(a, sinCuenta)).statusCode).toBe(202);
    await olvido(a, JORGE);
    await cerrar();
    expect((await cola()).map((f) => f.destinatarios)).toEqual([JORGE]);
    expect(await enlaces()).toHaveLength(1);
  });
});

describe("S9 · crear el enlace y encolar el correo son una transacción", () => {
  it("si falla la cola, el enlace anterior sigue valiendo y no se crea otro", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    const dado = await a.inject({
      method: "POST",
      url: `/api/admin/personas/${id}/enlace`,
      headers: { cookie },
    });
    const previo = dado.json().token as string;
    const antes = await foto();
    await sinCola(async () => {
      await olvido(a, LUCIA);
      await cerrar();
    });
    expect(await foto()).toEqual(antes);
    const { app: b } = await arrancar();
    expect((await usarEnlace(b, previo, contrasenaNueva())).statusCode).toBe(204);
  });

  it("si encolar no devuelve «encolado», se deshace y el enlace anterior sigue valiendo", async () => {
    const { enviarEnlacePorCorreo } = await import("../src/server/enlace-correo.js");
    const { app: a, lineas } = await arrancar();
    const { cookie } = await sesionDe(a, MARTA);
    const id = await idDe(LUCIA);
    const previo = (
      await a.inject({
        method: "POST",
        url: `/api/admin/personas/${id}/enlace`,
        headers: { cookie },
      })
    ).json().token as string;
    const antes = await foto();
    const db = createDb(loadDatabaseUrl());
    try {
      // En pruebas y sin «propio», encolarCorreo dice «pruebas»: no hay a quién enviarlo.
      const resultado = await enviarEnlacePorCorreo(
        db,
        { ajustes: PRUEBAS, log: registroEnMemoria().logger },
        { direccionPublica: DIRECCION },
        { usuarioId: id, actorId: null, ahora },
      );
      expect(resultado).toEqual({ tipo: "no-encolado" });
    } finally {
      await db.destroy();
    }
    expect(await foto()).toEqual(antes);
    expect((await usarEnlace(a, previo, contrasenaNueva())).statusCode).toBe(204);
    expect(lineas.join("")).not.toContain(LUCIA);
  });
});

describe("S10 · en pruebas, solo a quien lo provoca", () => {
  it("el correo va a la propia persona, sin copia oculta", async () => {
    const { app: a } = await arrancar({ correo: PRUEBAS });
    await olvido(a, LUCIA);
    const [fila, ...otras] = await esperarCola(1);
    expect(otras).toEqual([]);
    expect(fila).toMatchObject({
      destinatarios: LUCIA,
      destinatariosconcopia: null,
      destinatariosconcopiaoculta: null,
    });
    expect(tokenDe(fila?.cuerpo ?? null)).toHaveLength(43);
  });
});

describe("S13 · usar el enlace del correo hace lo de siempre", () => {
  it("cierra las sesiones, avisa, limpia los fallos y el bloqueo, y no toca el legacy", async () => {
    const { app: a } = await arrancar();
    const { cookie } = await sesionDe(a, LUCIA);
    await conBd((db) =>
      db
        .updateTable("usuarios")
        .set({ fallos_login: 7, bloqueado_hasta: new Date(ahora.getTime() + HORA) })
        .where("email", "=", LUCIA)
        .execute(),
    );
    await olvido(a, LUCIA);
    const [fila] = await esperarCola(1);
    const antesLegacy = await legacy();
    const clave = contrasenaNueva();
    expect((await usarEnlace(a, tokenDe(fila?.cuerpo ?? null), clave)).statusCode).toBe(204);

    expect((await a.inject({ url: "/api/me", headers: { cookie } })).statusCode).toBe(401);
    expect(
      await conBd((db) =>
        db
          .selectFrom("usuarios")
          .select(["fallos_login", "bloqueado_hasta"])
          .where("email", "=", LUCIA)
          .executeTakeFirstOrThrow(),
      ),
    ).toEqual({ fallos_login: 0, bloqueado_hasta: null });
    const avisos = await conBd((db) => db.selectFrom("avisos_usuario").select("texto").execute());
    expect(avisos.map((x) => x.texto)).toEqual([
      "Se ha fijado su contraseña de la Lanzadera web con un enlace de acceso. Si no ha sido usted, avise a su administrador.",
    ]);
    expect(await legacy()).toEqual(antesLegacy);
    expect((await login(a, LUCIA, clave)).statusCode).toBe(204);
    expect((await login(a, LUCIA, contrasenaDe(LUCIA))).statusCode).toBe(401);
  });
});
