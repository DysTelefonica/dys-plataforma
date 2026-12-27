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
      ...env,
    }),
    { logger, db: bd.db as never },
  );
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db as never, "2026-03-15");
  claves = await crearClaves();
  app = await crear({});
  enPruebas = await crear({ CORREO_EN_PRUEBAS: "1" });
});
afterAll(() => bd.cerrar());

type Quien = { sub?: string; permiso?: string };
const llamar = async (
  method: "GET" | "POST",
  url: string,
  payload?: object,
  { sub = "3", permiso = "EsUsuarioCalidad" }: Quien = {},
  en = app,
) => {
  const res = await en.inject({
    method,
    url,
    headers: {
      [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub }),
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
      expect(await llamar("POST", "/api/nc-proyecto/4/correo", correo)).toEqual({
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
        const { estado, cuerpo } = await llamar("POST", "/api/nc-proyecto/4/correo", correo);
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
  const [fila] = await nuevas(() =>
    llamar("POST", "/api/nc-proyecto/4/correo", correo, {}, enPruebas),
  );
  expect(fila).toMatchObject({ destinatarios: propio, destinatariosconcopia: null });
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
      cuerpo: { error: "Se ha producido un error interno." },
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
  expect(fila?.cuerpo).toMatch(/^PANTALLA DEL ERROR: GET \/api\/tipos\r\nDETALLE: /);
});
