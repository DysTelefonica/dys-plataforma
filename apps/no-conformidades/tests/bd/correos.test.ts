import { randomUUID } from "node:crypto";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* La cola común de correo: la web añade filas y nada más. */

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const OCULTA = "uat-oculta@ejemplo.invalid";
const ERRORES = "uat-errores@ejemplo.invalid";
let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let enPruebas: FastifyInstance;

const crear = (env: Record<string, string>) =>
  buildApp(
    loadConfig({
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      CORREO_COPIA_OCULTA: OCULTA,
      CORREO_ERRORES: ERRORES,
      CORREO_DESTINATARIOS: "reales",
      ...env,
    }),
    { logger, db: bd.db as never },
  );
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db as never, "2026-03-15");
  claves = await crearClaves();
  app = await crear({});
  enPruebas = await crear({ CORREO_DESTINATARIOS: "" });
});
afterAll(() => bd.cerrar());

type Quien = { sub?: string; permiso?: string; suplantacion?: object };
const llamar = async (
  method: "GET" | "POST",
  url: string,
  payload?: object,
  { sub = "3", permiso = "EsUsuarioCalidad", suplantacion }: Quien = {},
  en = app,
) => {
  const res = await en.inject({
    method,
    url,
    headers: {
      [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
      "x-confirmar-actuar": "1",
      "sec-fetch-site": "same-origin",
    },
    ...(payload && { payload }),
  });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const cola = async () =>
  (
    await sql<{ fila: Record<string, unknown> }>`SELECT to_jsonb(c) AS fila
      FROM correos_legacy.tbcorreosenviados c ORDER BY idcorreo`.execute(bd.db)
  ).rows.map((r) => r.fila);
/** Un envío a mano, con su clave. */
const enviar = (url: string, correo: object, en = app, quien?: Quien) =>
  llamar("POST", `${url}/correo`, { intento: randomUUID(), ...correo }, quien, en);
/** Las que añade `hacer`. */
const nuevas = async (hacer: () => Promise<unknown>) => {
  const antes = (await cola()).length;
  await hacer();
  return (await cola()).slice(antes);
};
const correoDe = async (id: number) =>
  (
    await sql<{ c: string }>`SELECT correousuario AS c
      FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${id}`.execute(bd.db)
  ).rows[0]?.c ?? "";
const deCalidad = async () =>
  (
    await sql<{
      c: string;
    }>`SELECT correousuario AS c FROM lanzadera_legacy.tbusuariosaplicaciones u
      WHERE correousuario LIKE '%@%' AND EXISTS (
        SELECT 1 FROM lanzadera_legacy.tbusuariosaplicacionespermisos p
        WHERE p.correousuario = u.correousuario AND lower(p.esusuariocalidad) = 'sí')
      ORDER BY u.id`.execute(bd.db)
  ).rows.map((r) => r.c);
/** Una NC de cada clase, con acciones o sin ellas. */
const buscar = async (tabla: string, clave: string, acciones: string, extra = sql`true`) => {
  const con = async (tiene: boolean) => {
    const { rows } = await sql<{ id: number }>`SELECT n.${sql.ref(clave)} AS id
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} n
      WHERE n.borrado = 0 AND ${extra} AND ${sql.lit(tiene)} = EXISTS (
        SELECT 1 FROM ${sql.table(`noconformidades_legacy.${acciones}`)} a
        WHERE a.${sql.ref(clave)} = n.${sql.ref(clave)})
      ORDER BY 1 LIMIT 1`.execute(bd.db);
    return Number(rows[0]?.id);
  };
  return con;
};
const proyecto = async (tiene: boolean) =>
  (await buscar("tbnoconformidades", "idnoconformidad", "tbncaccioncorrectivas"))(tiene);
const auditoria = async (tiene: boolean, requiere: string) =>
  (
    await buscar(
      "tbnoconformidadesauditoria",
      "id",
      "tbncauditoriaaccioncorrectivas",
      sql`lower(n.requiereaccioncorrectiva) = lower(${requiere})`,
    )
  )(tiene);

describe("enviar una no conformidad", () => {
  it("de proyecto: se propone al jefe de proyecto y se pone en la cola lo que se deja escrito", async () => {
    const propuesta = await llamar("GET", "/api/nc-proyecto/4/correo");
    expect(propuesta).toEqual({
      estado: 200,
      cuerpo: {
        para: await correoDe(1),
        copia: "",
        asunto: "Informe de NC de proyecto NC0004",
        aviso: null,
      },
    });
    const correo = {
      para: "prueba01@ejemplo.invalid ; prueba02@ejemplo.invalid;",
      copia: "prueba03@ejemplo.invalid",
      asunto: " Otro asunto ",
    };
    const [fila, ...mas] = await nuevas(async () =>
      expect(await enviar("/api/nc-proyecto/4", correo)).toEqual({
        estado: 200,
        cuerpo: { enCola: true, aviso: null },
      }),
    );
    expect(mas).toEqual([]);
    expect(fila).toEqual({
      idcorreo: expect.any(Number),
      aplicacion: "NoConformidades",
      originador: "prueba03",
      destinatarios: "prueba01@ejemplo.invalid;prueba02@ejemplo.invalid",
      destinatariosconcopia: "prueba03@ejemplo.invalid",
      destinatariosconcopiaoculta: OCULTA,
      asunto: "Otro asunto",
      cuerpo: expect.stringMatching(/^<!DOCTYPE html>[\s\S]*NC0004[\s\S]*<\/html>\n$/),
      cuerpohtml: 0,
      fechagrabacion: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/),
      fechaenvio: null,
      urladjunto: null,
      observaciones: null,
      ndpd: null,
      npedido: null,
      nfactura: null,
      idedicion: null,
    });
  });

  it("de auditoría: no se propone a nadie", async () => {
    const id = await auditoria(true, "Sí");
    const { cuerpo } = await llamar("GET", `/api/nc-auditoria/${id}/correo`);
    expect(cuerpo).toMatchObject({ para: "", copia: "" });
    expect(cuerpo.asunto).toMatch(
      /^Informe de (NO CONFORMIDAD|OBSERVACIÓN|OPORTUNIDAD DE MEJORA) de auditoría \d{4}_\w+ \d\d$/,
    );
  });

  it("sin destinatarios, sin asunto o con una dirección mal escrita, nada va a la cola", async () => {
    const [bien, asunto] = ["prueba01@ejemplo.invalid", "Asunto"];
    const mala = "Escriba direcciones de correo válidas, separadas por punto y coma";
    for (const [correo, campos] of [
      [{ para: "", copia: " ", asunto }, { para: "No hay destinatarios" }],
      [{ para: bien, copia: "", asunto: " " }, { asunto: "El asunto está vacío" }],
      [
        { para: bien, copia: "", asunto: "a".repeat(256) },
        { asunto: "No puede pasar de 255 caracteres" },
      ],
      [
        { para: "nadie", copia: "otro", asunto },
        { para: mala, copia: mala },
      ],
    ] as const) {
      const filas = await nuevas(async () => {
        const { estado, cuerpo } = await enviar("/api/nc-proyecto/4", correo);
        expect([estado, cuerpo.campos]).toEqual([400, campos]);
      });
      expect(filas).toEqual([]);
    }
  });
});

describe("el aviso de alta", () => {
  it("con acciones, a Calidad y con copia a quien la da de alta", async () => {
    const id = await proyecto(true);
    const [fila] = await nuevas(async () =>
      expect((await llamar("POST", `/api/nc-proyecto/${id}/aviso-alta`)).cuerpo).toEqual({
        enCola: true,
        aviso: null,
      }),
    );
    expect(String(fila?.destinatarios).split(";").toSorted()).toEqual(
      (await deCalidad()).toSorted(),
    );
    expect(fila).toMatchObject({
      aplicacion: "NoConformidades",
      destinatariosconcopia: await correoDe(3),
      destinatariosconcopiaoculta: OCULTA,
      asunto: expect.stringMatching(
        /^Alta de No Conformidad de proyecto NC\d+\(No Conformidades\)$/,
      ),
    });
    expect(fila?.cuerpo).toContain(
      "correo enviado por No Conformidades en nombre de: Persona Prueba03",
    );
  });

  it("sin acciones no se manda, y se dice, como en el Access", async () => {
    const id = await proyecto(false);
    const filas = await nuevas(async () =>
      expect((await llamar("POST", `/api/nc-proyecto/${id}/aviso-alta`)).cuerpo).toEqual({
        enCola: false,
        aviso: "No se va a mandar el correo a Calidad al no haber acciones registradas.",
      }),
    );
    expect(filas).toEqual([]);
  });

  it("una de auditoría que no requiere acciones avisa sin tenerlas", async () => {
    const id = await auditoria(false, "No");
    const [fila] = await nuevas(() => llamar("POST", `/api/nc-auditoria/${id}/aviso-alta`));
    expect(fila?.asunto).toMatch(/^Alta de .+ de auditoría \d{4}_\w+ \d\d\(No Conformidades\)$/);
  });
});

it("en pruebas, solo a quien lo manda y sin copia, con el aviso; y los errores no se mandan", async () => {
  const { cuerpo } = await llamar("GET", "/api/nc-proyecto/4/correo", undefined, {}, enPruebas);
  const propio = await correoDe(3);
  expect(cuerpo.aviso).toBe(
    `EN PRUEBAS: el correo no se enviará a estos destinatarios; se enviará a ${propio}.`,
  );
  const correo = {
    para: "prueba01@ejemplo.invalid",
    copia: "prueba02@ejemplo.invalid",
    asunto: "x",
  };
  const [fila] = await nuevas(() => enviar("/api/nc-proyecto/4", correo, enPruebas));
  expect(fila).toMatchObject({
    destinatarios: propio,
    destinatariosconcopia: null,
    destinatariosconcopiaoculta: null,
  });
  expect(fila?.cuerpo).toContain("AVISO DE PERIODO DE PRUEBAS");
});

it("403 a un técnico, 404 si no existe y 400 si el identificador no vale", async () => {
  const tecnico = { sub: "1", permiso: "EsUsuarioTecnico" };
  for (const raiz of ["/api/nc-proyecto", "/api/nc-auditoria"]) {
    for (const [metodo, ruta] of [
      ["GET", "correo"],
      ["POST", "correo"],
      ["POST", "aviso-alta"],
    ] as const) {
      expect((await llamar(metodo, `${raiz}/4/${ruta}`, undefined, tecnico)).estado).toBe(403);
      expect((await llamar(metodo, `${raiz}/999999/${ruta}`)).estado).toBe(404);
      expect((await llamar(metodo, `${raiz}/x/${ruta}`)).estado).toBe(400);
    }
  }
});

it("un error inesperado se avisa, y la persona recibe el de siempre", async () => {
  await sql`ALTER TABLE noconformidades_legacy.tbtiposncproyectos RENAME TO otra`.execute(bd.db);
  try {
    const antes = (await cola()).length;
    expect(await llamar("GET", "/api/tipos")).toEqual({
      estado: 500,
      cuerpo: {
        error: expect.stringMatching(
          /^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/,
        ),
      },
    });
    await expect.poll(async () => (await cola()).length, { timeout: 5_000 }).toBe(antes + 1);
    await llamar("GET", "/api/tipos", undefined, {}, enPruebas);
  } finally {
    await sql`ALTER TABLE noconformidades_legacy.otra RENAME TO tbtiposncproyectos`.execute(bd.db);
  }
  const fila = (await cola()).at(-1);
  expect(fila).toMatchObject({
    aplicacion: "NC",
    originador: "prueba03",
    destinatarios: ERRORES,
    destinatariosconcopiaoculta: null,
    asunto: "Error en NO CONFORMIDADES Persona Prueba03",
  });
  // Con qué buscarlo, y nada de lo que diga el error: puede traer datos o la conexión.
  expect(fila?.cuerpo).toMatch(
    /^PANTALLA DEL ERROR: GET \/api\/tipos\r\nTIPO: \w+ 42P01\r\nPETICIÓN: \S+\. El detalle está en el registro del servidor\.$/,
  );
});

it("repetir un envío o un aviso no pone otra fila; si falla, sí se puede repetir", async () => {
  const correo = {
    para: "prueba01@ejemplo.invalid",
    copia: "",
    asunto: "x",
    intento: randomUUID(),
  };
  // Sin avisos de error: el del fallo se encola sin esperarlo y se contaría aquí.
  const otraApp = await crear({ CORREO_ERRORES: "" });
  const mandar = () => llamar("POST", "/api/nc-proyecto/4/correo", correo, {}, otraApp);
  // Sin la cola falla, y se dice: con la misma clave se puede repetir.
  await sql`ALTER TABLE correos_legacy.tbcorreosenviados RENAME TO otra`.execute(bd.db);
  try {
    expect((await mandar()).estado).toBe(500);
  } finally {
    await sql`ALTER TABLE correos_legacy.otra RENAME TO tbcorreosenviados`.execute(bd.db);
  }
  const filas = await nuevas(async () => {
    const respuestas = [...(await Promise.all([mandar(), mandar()])), await mandar()];
    expect(respuestas.map((r) => r.estado)).toEqual([200, 200, 200]);
  });
  expect(filas).toHaveLength(1);
  expect((await enviar("/api/nc-proyecto/4", { ...correo, intento: "no" })).estado).toBe(400);
  // Con algo corregido es otro correo, aunque la ventana sea la misma; volver al primero no lo repite.
  const corregidos = [
    { ...correo, para: "prueba02@ejemplo.invalid" },
    { ...correo, copia: "prueba02@ejemplo.invalid" },
    { ...correo, asunto: "y" },
  ];
  const otros = await nuevas(async () => {
    for (const c of [...corregidos, ...corregidos, correo]) {
      const res = await llamar("POST", "/api/nc-proyecto/4/correo", c, {}, otraApp);
      expect(res.estado).toBe(200);
    }
  });
  expect(otros).toMatchObject([
    { destinatarios: "prueba02@ejemplo.invalid" },
    { destinatariosconcopia: "prueba02@ejemplo.invalid" },
    { asunto: "y" },
  ]);

  const id = await proyecto(true);
  const avisar = () => llamar("POST", `/api/nc-proyecto/${id}/aviso-alta`, undefined, {}, otraApp);
  expect(await nuevas(() => Promise.all([avisar(), avisar()]))).toHaveLength(1);
  expect(await nuevas(avisar)).toEqual([]);
});

it("actuando como otra persona, firma quien actúa de verdad", async () => {
  const quien = {
    sub: "4",
    suplantacion: { actor_id_lanzadera: "3", actor_nombre: "Persona Prueba03", modo: "actuar" },
  };
  const correo = { para: "prueba01@ejemplo.invalid", copia: "", asunto: "x" };
  const [fila] = await nuevas(async () =>
    expect((await enviar("/api/nc-proyecto/4", correo, app, quien)).estado).toBe(200),
  );
  expect(fila).toMatchObject({ originador: "prueba03" });
});

it.each([
  ["falta", undefined, true],
  ["está mal escrito", "Reales", true],
  ["dice «reales»", "reales", false],
])("si el ajuste de los destinatarios %s", (_caso, valor, enPruebas) => {
  const { correo } = loadConfig({ NODE_ENV: "test", CORREO_DESTINATARIOS: valor });
  expect(correo.enPruebas).toBe(enPruebas);
});

it("la página es la del correo, escapada, sin guiones y sin guardarse", async () => {
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET descripcion = '<script>x</script>'
    WHERE idnoconformidad = 5`.execute(bd.db);
  const pedir = async (url: string, permiso = "EsUsuarioTecnico") =>
    app.inject({
      url,
      headers: { [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }) },
    });
  const res = await pedir("/api/nc-proyecto/5/pagina");
  expect(res.statusCode).toBe(200);
  expect(res.headers).toMatchObject({
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    "cache-control": "no-store",
  });
  expect(res.body).toContain("&lt;script&gt;x&lt;/script&gt;");
  expect(res.body).not.toContain("<script");
  expect((await pedir("/api/nc-proyecto/99999/pagina")).statusCode).toBe(404);
  expect((await pedir("/api/nc-proyecto/x/pagina")).statusCode).toBe(400);
  expect((await pedir("/api/nc-auditoria/1/pagina")).statusCode).toBe(403);
  expect((await pedir("/api/nc-auditoria/1/pagina", "EsUsuarioCalidad")).statusCode).toBe(200);
});
