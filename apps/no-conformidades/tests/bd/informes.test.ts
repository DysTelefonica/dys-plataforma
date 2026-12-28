import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { leerDocx, plantillaDePrueba } from "../docx.js";
import { type BdTemporal, crearBd } from "./pg.js";

const HOY = hoyEnMadrid();
/** DD/MM/AAAA, a tantos días de hoy. */
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10)
    .split("-")
    .reverse()
    .join("/");

let bd: BdTemporal;
let claves: Claves;
let raiz: string;
let app: FastifyInstance;
const lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  level: "INFO",
  stdout: sink,
  stderr: sink,
});
const crear = (PLANTILLAS_FS_RAIZ: string | undefined) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), PLANTILLAS_FS_RAIZ }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  // La 9: sin expediente, sin vehículo y con lo guardado sin poner al día.
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET idexpediente = NULL,
    expediente = 'Escrito a mano', juridica = 'Jurídica escrita', vehiculo = 'n/a',
    fechacierre = NULL, fprevcierre = NULL WHERE idnoconformidad = 9`.execute(bd.db);
  // La 16, vinculada a la 7, imprime lo suyo; y la 5 tiene dos tareas pendientes.
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET causayanalisraiz = 'Causa de la 16',
    vehiculo = 'Vehículo de la 16' WHERE idnoconformidad = 16`.execute(bd.db);
  await sql`INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
    (idaccionrealizada, idaccioncorrectiva, naccion, accionrealizada, fechainicio, fechafinprevista)
    SELECT 512, 51, 2, 'Otra tarea', fechainicio, fechafinprevista - interval '40 days'
    FROM noconformidades_legacy.tbncaccionesrealizadas WHERE idaccionrealizada = 511`.execute(
    bd.db,
  );
  claves = await crearClaves();
  raiz = await mkdtemp(join(tmpdir(), "nc-plantillas-"));
  await writeFile(join(raiz, "Plantilla_InformeNC.docx"), await plantillaDePrueba("DE PROYECTO"));
  await writeFile(
    join(raiz, "Plantilla_InformeNCAuditoria.docx"),
    await plantillaDePrueba("DE AUDITORÍA"),
  );
  app = await crear(raiz);
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
  await rm(raiz, { recursive: true, force: true });
});

const TECNICO = { EsUsuarioTecnico: true };
const CALIDAD = { EsUsuarioCalidad: true };
const pedir = async (ruta: string, permisos: object = CALIDAD, otra = app) =>
  otra.inject({
    url: `/api/${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
  });
async function informe(ruta: string, permisos?: object) {
  const res = await pedir(ruta, permisos);
  expect([res.statusCode, res.headers["content-type"]]).toEqual([
    200,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ]);
  const docx = await leerDocx(res.rawPayload);
  return { res, ...docx, titulos: docx.cuerpo.filter((x) => typeof x === "string") };
}

describe("de una de proyecto", () => {
  it("lleva lo del Access, con las tareas en su orden y las fechas calculadas", async () => {
    const ficha = (await pedir("nc-proyecto/4")).json();
    const { res, cuerpo, cabecera } = await informe("nc-proyecto/4/informe.docx", TECNICO);
    expect(res.headers["content-disposition"]).toMatch(
      new RegExp(`^attachment; filename="Informe_NC_${HOY.replaceAll("-", "_")}_\\d{6}\\.docx"$`),
    );
    expect(cabecera).toContain("DE PROYECTO");
    const vehiculo = ficha.general.vehiculo ? [["Vehículo", ficha.general.vehiculo]] : [];
    const principales = [
      ["NC", "NC0004"],
      ["EXP", ficha.general.expediente],
      ["Jurídica", ficha.general.juridica],
      ...vehiculo,
      ["F.Apertura", dia(-120)],
      ["F.P.Cierre", dia(60)],
      ["F.Cierre", ""],
    ];
    expect(cuerpo.slice(0, 3)).toEqual([
      "NO CONFORMIDAD NC0004",
      [principales.map(([r]) => r), principales.map(([, v]) => v)],
      [
        ["Descripción", ficha.general.descripcion],
        ["Causa", ficha.general.causa],
        ["Notas", "Nota de prueba de la NC 4."],
        ["C.Eficacia", ""],
      ],
    ]);
    expect(cuerpo.slice(3)).toEqual([
      [["Acciones Correctivas"]],
      [["Nº:1      Acción correctiva de prueba 1"]],
      [
        ["Tarea", "Fecha Inicio", "F. Fin Prevista", "Fecha Fin Real"],
        ["Tarea de prueba 1", dia(-110), dia(-60), dia(-65)],
        ["Tarea de prueba 2", dia(-60), dia(30), ""],
      ],
      [["Nº:2      Acción correctiva de prueba 2"]],
      [
        ["Tarea", "Fecha Inicio", "F. Fin Prevista", "Fecha Fin Real"],
        ["Tarea de prueba 1", dia(-80), dia(60), ""],
        ["Tarea de prueba 2", "", "", ""],
      ],
    ]);
  });

  it("sin su expediente, lo escrito en la NC; «N/A» no es un vehículo; el cierre, el calculado", async () => {
    const { cuerpo } = await informe("nc-proyecto/9/informe.docx");
    expect(cuerpo[1]).toEqual([
      ["NC", "EXP", "Jurídica", "F.Apertura", "F.P.Cierre", "F.Cierre"],
      ["NC0009", "Escrito a mano", "Jurídica escrita", dia(-200), dia(-120), dia(-120)],
    ]);
  });

  it("sin control de eficacia, dice por qué; las borradas también tienen informe", async () => {
    const { cuerpo } = await informe("nc-proyecto/15/informe.docx");
    expect(cuerpo[2]?.at(-1)).toEqual(["Motivo C.Eficacia No Requerida", "Motivo de prueba."]);
  });

  it("una vinculada imprime lo suyo, no lo de la original", async () => {
    const { cuerpo } = await informe("nc-proyecto/16/informe.docx");
    expect(cuerpo[1]).toEqual([
      expect.arrayContaining(["Vehículo"]),
      expect.arrayContaining(["Vehículo de la 16"]),
    ]);
    expect(cuerpo[2]).toContainEqual(["Causa", "Causa de la 16"]);
  });
});

describe("de toda la lista", () => {
  it.each([
    ["nc-proyecto", "informe.docx?estado=Cerrada", (c: string) => `NO CONFORMIDAD ${c}`],
    ["nc-proyecto", "informe.docx?sort=codigo&dir=asc", (c: string) => `NO CONFORMIDAD ${c}`],
  ])(
    "%s/%s: las de la pantalla, en su orden y cada una en su página",
    async (base, ruta, titulo) => {
      const [, consulta] = ruta.split("?");
      const { items } = (await pedir(`${base}?${consulta}&size=200`)).json();
      const { titulos, paginas } = await informe(`${base}/${ruta}`, TECNICO);
      expect(titulos).toEqual(items.map((i: { codigo: string }) => titulo(i.codigo)));
      expect(paginas).toBe(items.length);
    },
  );

  it("de las tareas en seguimiento, una vez cada NC, en el orden en que salen", async () => {
    const { items } = (
      await pedir("seguimiento/proyecto/tareas?estado=PENDIENTES&size=200")
    ).json();
    const ncs = items.map((i: { nc: string }) => i.nc);
    expect(ncs.length).toBeGreaterThan(new Set(ncs).size);
    const { titulos } = await informe(
      "seguimiento/proyecto/tareas/informe.docx?estado=PENDIENTES",
      TECNICO,
    );
    expect(titulos).toEqual([...new Set(ncs)].map((c) => `NO CONFORMIDAD ${c}`));
  });

  it("de las que están por revisar, en su orden", async () => {
    const { items } = (await pedir("seguimiento/proyecto/revision?size=200")).json();
    const { titulos } = await informe("seguimiento/proyecto/revision/informe.docx", TECNICO);
    expect(titulos).toEqual(items.map((i: { nc: string }) => `NO CONFORMIDAD ${i.nc}`));
  });

  it("sin ninguna, lo dice como el Access", async () => {
    const res = await pedir("nc-proyecto/informe.docx?codigo=NOEXISTE");
    expect([res.statusCode, res.json()]).toEqual([400, { error: "No hay elementos en la lista" }]);
  });
});

describe("de auditoría", () => {
  it("lleva sus columnas; sin acción correctiva, el motivo y no el apartado", async () => {
    const ficha = (await pedir("nc-auditoria/2")).json();
    const { cuerpo, cabecera } = await informe("nc-auditoria/2/informe.docx");
    expect(cabecera).toContain("DE AUDITORÍA");
    expect(cuerpo).toEqual([
      "OBSERVACIÓN 01",
      [
        ["Auditoría", "Tipo", "Pto. Norma", "Req. AC", "F.Apertura", "F.P.Cierre", "F.Cierre"],
        [
          ficha.auditoria,
          "OB",
          ficha.general.puntoNorma,
          "No",
          dia(-190),
          expect.any(String),
          expect.any(String),
        ],
      ],
      [
        ["Descripción", ficha.general.descripcion],
        ["Causa", ficha.general.causa],
        ["Resp. Implant.", ficha.general.responsable],
        ["Notas", ""],
        ["C.Eficacia", ""],
        ["Motivo No AC", "Motivo de prueba."],
        ["Motivo C.Eficacia No Requerida", "Motivo de prueba."],
      ],
    ]);
  });

  it("con acción correctiva, sus tareas", async () => {
    const { cuerpo } = await informe("nc-auditoria/1/informe.docx");
    expect(cuerpo[0]).toBe("NO CONFORMIDAD 01");
    expect(cuerpo.at(-1)).toEqual([
      ["Tarea", "Fecha Inicio", "F. Fin Prevista", "Fecha Fin Real"],
      ["Tarea de prueba 1", dia(-180), dia(-90), dia(-95)],
      ["Tarea de prueba 2", dia(-90), dia(20), ""],
    ]);
  });

  it("toda la lista, en el orden de la pantalla", async () => {
    const { items } = (await pedir("nc-auditoria?size=200")).json();
    const { cuerpo } = await informe("nc-auditoria/informe.docx");
    const auditorias = cuerpo.flatMap((x) =>
      Array.isArray(x) && x[0]?.[0] === "Auditoría" ? [[x[1]?.[0], x[1]?.[1]]] : [],
    );
    expect(auditorias).toEqual(
      items.map((i: { auditoria: string; tipo: string }) => [i.auditoria, i.tipo]),
    );
  });

  it.each(["nc-auditoria/1/informe.docx", "nc-auditoria/informe.docx"])(
    "%s: a un técnico, 403",
    async (ruta) => {
      expect((await pedir(ruta, TECNICO)).statusCode).toBe(403);
    },
  );
});

it.each([
  ["nc-proyecto/999/informe.docx", 404],
  ["nc-proyecto/x/informe.docx", 400],
  ["nc-proyecto/informe.docx?otro=1", 400],
  ["nc-auditoria/999/informe.docx", 404],
])("%s: %i, con su motivo", async (ruta, estado) => {
  const res = await pedir(ruta);
  expect([res.statusCode, res.json()]).toEqual([estado, { error: expect.any(String) }]);
});

it("sin las plantillas, 503 y el resto de la aplicación funciona", async () => {
  for (const carpeta of [undefined, join(raiz, "no-montada")]) {
    const otra = await crear(carpeta);
    const res = await pedir("nc-proyecto/4/informe.docx", CALIDAD, otra);
    expect([res.statusCode, res.json().error]).toEqual([
      503,
      expect.stringContaining("faltan sus plantillas"),
    ]);
    expect((await pedir("nc-proyecto/4", CALIDAD, otra)).statusCode).toBe(200);
    await otra.close();
  }
});

it("queda anotado quién lo saca, sin lo que dice", async () => {
  lineas.length = 0;
  await informe("nc-proyecto/4/informe.docx");
  const anotada = lineas.filter((l) => l.includes("nc_proyecto.export_docx"));
  expect(anotada).toHaveLength(1);
  expect(anotada[0]).toContain('"row_count":1');
  expect(anotada[0]).not.toContain("prueba de la NC");
});
