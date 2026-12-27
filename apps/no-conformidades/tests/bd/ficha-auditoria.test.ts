import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { fichaNcAuditoriaSchema } from "../../src/shared/ficha-auditoria.js";
import { historialSchema } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son del código del Access. Las reglas comunes con proyecto están en ficha-proyecto.test.ts.
const HOY = hoyEnMadrid();
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  // Además de la semilla (NC 1 a 5): una con lo mínimo, borrada; y lo que en proyecto lleva el mismo número.
  await sql`INSERT INTO noconformidades_legacy.tbnoconformidadesauditoria
    (id, causaraiz, requierecontroleficacia, borrado) VALUES (10, '', '', -1)`.execute(bd.db);
  await sql`UPDATE noconformidades_legacy.tbncauditoriaaccionesrealizadas
    SET responsable = CASE idaccionrealizada WHEN 111 THEN 'PRUEBA03' ELSE 'Alguien de fuera' END
    WHERE idaccionrealizada IN (111, 112)`.execute(bd.db);
  await sql`INSERT INTO noconformidades_legacy.tblogauditoria
    (idlog, idnc, idac, idar, usuario, fecha, titulo, linea) VALUES
    (1, 1, NULL, NULL, 'prueba03', ${`${dia(-3)}T10:00:00`}, 'De la NC', E'Uno\r\n\r\nDos'),
    (2, NULL, 11, NULL, NULL, NULL, 'De la acción', NULL),
    (3, NULL, NULL, 111, NULL, NULL, 'De la tarea', NULL)`.execute(bd.db);
  await sql`INSERT INTO noconformidades_legacy.tblog (idlog, idnc, titulo)
    VALUES (900, 1, 'De una NC de proyecto')`.execute(bd.db);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

const CALIDAD = { EsUsuarioCalidad: true };
const pedir = async (ruta: string, permisos: object = CALIDAD) =>
  app.inject({
    url: `/api/nc-auditoria/${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, permisos) },
  });
const ficha = async (id: number) => {
  const res = await pedir(`${id}`);
  expect([res.statusCode, res.json()]).toEqual([200, expect.anything()]);
  return fichaNcAuditoriaSchema.strict().parse(res.json());
};

describe("la ficha de una NC de auditoría", () => {
  it("trae cada dato de cada pestaña", async () => {
    const nc = await ficha(1);
    expect(nc).toMatchObject({
      id: 1,
      auditoria: `${dia(-200).slice(0, 4)}_Interna`,
      numero: "1",
      estado: "ENEJECUCION",
      general: {
        tipo: "NC",
        puntoNorma: "Punto de prueba 1",
        responsable: "Persona Prueba02",
        descripcion: "Descripción de prueba de la NC de auditoría 1.",
        causa: "Causa de prueba.",
        apertura: dia(-190),
        cierrePrevisto: dia(20),
        cierre: null,
        requiereAccion: "Sí",
        motivoNoAccion: "",
        requiereControl: "No",
        motivoNoRequiere: "Motivo de prueba.",
      },
      eficacia: null,
      notas: "Nota de prueba de la NC de auditoría 1.",
      motivoBorrado: null,
    });
    expect(nc.acciones).toHaveLength(1);
    expect(nc.acciones[0]).toMatchObject({
      id: 11,
      responsable: "Persona Prueba02",
      estado: "ACTIVA",
      // La de su última tarea terminada, aunque le quede otra; en proyecto, no (ACAuditoria.cls:478).
      finReal: dia(-95),
      cambios: 1,
    });
    // Se guarda el nombre, pero puede haber un usuario de red (ARAuditoria.cls:40-60).
    expect(nc.acciones[0]?.tareas.map((t) => [t.id, t.responsable, t.estado, t.cambios])).toEqual([
      [111, "Persona Prueba03", "FINALIZADA", 1],
      [112, "Alguien de fuera", "ACTIVA", 0],
    ]);
    expect(nc.replanificaciones).toEqual([
      expect.objectContaining({ id: 1, numeroAccion: 1, numeroTarea: 2, despues: dia(20) }),
    ]);
    // El de la NC y el de su tarea, no el de la auditoría (constructor.bas:5365-5450).
    expect(nc.documentos.map((d) => d.id)).toEqual([2, 3]);
    expect(nc.acciones[0]?.tareas[0]?.documentos.map((d) => d.id)).toEqual([3]);
  });

  it("con control de eficacia, trae su resultado", async () => {
    expect((await ficha(4)).eficacia).toEqual({
      prevista: dia(-20),
      control: "Control de eficacia de prueba.",
      fecha: dia(-20),
      resultado: "Resultado de prueba.",
      conforme: "Sí",
    });
  });

  it("sin acción correctiva, dice el motivo, no hay control y se cierra el día en que se abre", async () => {
    const nc = await ficha(2);
    expect(nc.general).toMatchObject({
      requiereAccion: "No",
      motivoNoAccion: "Motivo de prueba.",
      cierre: dia(-190),
    });
    expect([nc.estado, nc.acciones, nc.eficacia]).toEqual(["Cerrada", [], null]);
  });

  it("dice lo que falta por completar (NCAuditoria.cls:688-838)", async () => {
    expect((await ficha(5)).porCompletar).toEqual(["acciones"]);
    expect((await ficha(3)).porCompletar).toEqual(["acciones"]);
    expect((await ficha(2)).porCompletar).toEqual([]);
    await sql`UPDATE noconformidades_legacy.tbnoconformidadesauditoria SET puntonorma = ''
      WHERE id = 5`.execute(bd.db);
    expect((await ficha(5)).porCompletar).toEqual(["general", "acciones"]);
  });

  it("deja vacío lo que no hay, también sin auditoría ni tipo", async () => {
    expect(await ficha(10)).toMatchObject({
      auditoria: "",
      numero: "",
      estado: "BORRADA",
      general: { tipo: "", apertura: null, requiereAccion: "", motivoNoRequiere: "" },
      eficacia: { prevista: null, control: "" },
      motivoBorrado: "",
    });
  });
});

it("cada histórico es el suyo, de la tabla de auditorías", async () => {
  const leer = async (ruta: string) =>
    historialSchema.parse((await pedir(`${ruta}/historial`)).json());
  expect(await leer("1")).toEqual([
    {
      id: 1,
      titulo: "De la NC",
      fecha: `${dia(-3)}T10:00:00`,
      usuario: "Persona Prueba03",
      lineas: ["Uno", "Dos"],
    },
  ]);
  expect((await leer("acciones/11")).map((e) => e.id)).toEqual([2]);
  expect((await leer("tareas/111")).map((e) => e.id)).toEqual([3]);
});

it.each(["1", "1/historial", "acciones/11/historial", "tareas/111/historial"])(
  "%s: solo Calidad y administradores, 400 y 404 según el identificador",
  async (r) => {
    expect((await app.inject({ url: `/api/nc-auditoria/${r}` })).statusCode).toBe(401);
    expect((await pedir(r, { EsUsuarioTecnico: true })).statusCode).toBe(403);
    expect((await pedir(r, { EsUsuarioAdministrador: true })).statusCode).toBe(200);
    expect((await pedir(r.replace(/\d+/, "algo"))).statusCode).toBe(400);
    expect((await pedir(r.replace(/\d+/, "9999"))).statusCode).toBe(404);
  },
);
