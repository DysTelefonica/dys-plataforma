import { MAX_FILAS_EXPORTACION } from "@dys/excel";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { exportarResultadoXlsx } from "../../src/server/exportar.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd, ejecutar } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
beforeEach(async () => {
  bd = await crearBd(true);
  // Loads the certified synthetic seed (disposable replica only) before any query test.
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterEach(async () => {
  await app.close();
  await bd.cerrar();
});

const pase = async (permisos: Record<string, unknown> = { EsUsuarioCalidad: true }) => ({
  [CABECERA_PASE]: await firmarPase(claves, permisos),
});

const pedir = async (url: string, headers: Record<string, string>) => {
  const res = await app.inject({ url: `/api/consultas/${url}`, headers });
  return { estado: res.statusCode, cuerpo: res.json() };
};

it("preset grado filtra por tipohps y grado certificados (Nacional = Reservado → usuario 1)", async () => {
  const { estado, cuerpo } = await pedir("grado?poblacion=activo&nacional=Reservado", await pase());
  expect(estado).toBe(200);
  expect(cuerpo.filas).toEqual([
    {
      persona: "Prueba03 Uno Persona",
      dni: "00000003C",
      tipohps: "Nacional",
      grado: "Reservado",
      ambito: null,
    },
  ]);
  const { cuerpo: sinFilas } = await pedir("grado?poblacion=activo&nacional=Secreto", await pase());
  expect(sinFilas.filas).toEqual([]);
});

it("preset grado admite varios grados con OR y combina poblaciones", async () => {
  const { cuerpo } = await pedir(
    "grado?poblacion=activo&nacional=Reservado&otan=Confidencial",
    await pase(),
  );
  // Usuario 1 has both matching habilitations; usuario 2 only Nacional Confidencial.
  expect(cuerpo.filas.map((f: { dni: string }) => f.dni).sort()).toEqual([
    "00000003C",
    "00000003C",
  ]);
  const { cuerpo: historico } = await pedir("grado?poblacion=historico", await pase());
  // tbhps only FKs to active staff; historical rows carry no degree columns.
  expect(historico.filas.map((f: { dni: string }) => f.dni).sort()).toEqual([
    "00000006F",
    "00000007G",
  ]);
  const { cuerpo: sub } = await pedir(
    "grado?poblacion=subcontratas&nacional=Reservado",
    await pase(),
  );
  expect(sub.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000008H"]);
  const { cuerpo: sica } = await pedir("grado?poblacion=sica", await pase());
  expect(sica.filas).toEqual([
    {
      persona: "Prueba03 Uno Persona",
      dni: "SICA-PRU-001",
      tipohps: null,
      grado: null,
      ambito: null,
    },
  ]);
});

it("preset grado rechaza grados que no existen en tbhpsgrado y filtra ámbito", async () => {
  const { estado } = await pedir("grado?poblacion=activo&otan=Reservado", await pase());
  expect(estado).toBe(400);
  // `ambito` is not seeded in the synthetic expedientes, so any filter yields no rows.
  const { cuerpo: conAmbito } = await pedir(
    "grado?poblacion=activo&nacional=Reservado&ambito=Nacional",
    await pase(),
  );
  expect(conAmbito.filas).toEqual([]);
});

it("preset caducidades devuelve solo habilitaciones dentro de la ventana, sin f_baja", async () => {
  const { cuerpo } = await pedir("caducidades?poblacion=activo&dias=45", await pase());
  expect(cuerpo.filas).toHaveLength(1);
  expect(cuerpo.filas[0]).toMatchObject({
    dni: "00000003C",
    tipohps: "Nacional",
    grado: "Reservado",
  });
  const { cuerpo: amplia } = await pedir("caducidades?poblacion=activo&dias=2000", await pase());
  expect(amplia.filas).toHaveLength(4);
  const fechas = amplia.filas.map((f: { f_caducidad: string }) => f.f_caducidad);
  expect(fechas).toEqual([...fechas].sort());
  const { cuerpo: sub } = await pedir("caducidades?poblacion=subcontratas&dias=2000", await pase());
  expect(sub.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000008H"]);
});

it("preset persona busca por DNI y por nombre en todas las poblaciones", async () => {
  const { cuerpo } = await pedir("persona?q=00000004D", await pase());
  expect(cuerpo.filas.map((f: { poblacion: string }) => f.poblacion)).toEqual(["Personal activo"]);
  const { cuerpo: porNombre } = await pedir("persona?q=Prueba08", await pase());
  expect(porNombre.filas.map((f: { poblacion: string }) => f.poblacion)).toEqual(["Subcontratas"]);
  // Prueba03 exists both as active staff and as SICA personnel.
  const { cuerpo: ambas } = await pedir("persona?q=Prueba03", await pase());
  // Default `.sort()` is case-sensitive, so "Personal SICA" precedes "Personal activo".
  expect(ambas.filas.map((f: { poblacion: string }) => f.poblacion).sort()).toEqual([
    "Personal SICA",
    "Personal activo",
  ]);
  const { cuerpo: historico } = await pedir("persona?q=00000006F", await pase());
  expect(historico.filas.map((f: { poblacion: string }) => f.poblacion)).toEqual(["Histórico"]);
});

it("preset expediente lista personas del expediente y muestra su cabecera", async () => {
  const { cuerpo } = await pedir("expediente?idexpediente=203", await pase());
  expect(cuerpo.titulo).toContain("EXP-PRU-03");
  expect(cuerpo.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000004D", "00000008H"]);
});

it("preset empresa agrupa por la empresa del usuario (enlace sin FK, por convención)", async () => {
  const { cuerpo } = await pedir("empresa?idempresa=11", await pase());
  expect(cuerpo.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000004D"]);
  expect(cuerpo.filas[0].empresa).toContain("Empresa Prueba");
  const { cuerpo: sub } = await pedir("empresa?idempresa=12", await pase());
  expect(sub.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000008H"]);
});

it("preset cursos clasifica el semáforo con el curso denormalizado", async () => {
  const { cuerpo } = await pedir("cursos?poblacion=activo", await pase());
  const estados = Object.fromEntries(
    cuerpo.filas.map((f: { dni: string; estado: string }) => [f.dni, f.estado]),
  );
  expect(estados["00000003C"]).toBe("Vigente");
  expect(estados["00000004D"]).toBe("Caducado");
  expect(estados["00000005E"]).toBe("Vigente");
  const { cuerpo: soloCaducados } = await pedir(
    "cursos?poblacion=activo&estado=caducado",
    await pase(),
  );
  expect(soloCaducados.filas.map((f: { dni: string }) => f.dni)).toEqual(["00000004D"]);
  const { cuerpo: sub } = await pedir("cursos?poblacion=subcontratas", await pase());
  expect(sub.filas).toHaveLength(1);
  expect(sub.filas[0].estado).toBe("Vigente");
});

it("preset observaciones encuentra por texto y trae la persona", async () => {
  const { cuerpo } = await pedir("observaciones?q=certificado", await pase());
  expect(cuerpo.filas).toHaveLength(1);
  expect(cuerpo.filas[0]).toMatchObject({ dni: "00000003C", tipo: "Curso" });
});

it("preset global encuentra expedientes y personas con la misma palabra", async () => {
  const { cuerpo } = await pedir("global?q=EXP-PRU", await pase());
  expect(cuerpo.filas.filter((f: { tipo: string }) => f.tipo === "Expediente")).toHaveLength(3);
  const { cuerpo: persona } = await pedir("global?q=00000005E", await pase());
  expect(persona.filas[0]).toMatchObject({ tipo: "Personal activo" });
});

it("preset indicadores agrega contadores coherentes con la semilla", async () => {
  const { cuerpo } = await pedir("indicadores", await pase());
  const valores = Object.fromEntries(
    cuerpo.filas.map((f: { indicador: string; valor: number }) => [f.indicador, f.valor]),
  );
  expect(valores["Usuarios HPS activos"]).toBe(3);
  expect(valores.Históricos).toBe(2);
  expect(valores["Personal SICA"]).toBe(1);
  expect(valores.Subcontratas).toBe(1);
  expect(valores["Habilitaciones vigentes"]).toBe(4);
  expect(valores["Caducidades en 90 días"]).toBe(1);
  expect(valores["Expedientes con HPS"]).toBe(3);
  expect(valores.Observaciones).toBe(2);
});

it("las consultas requieren pase con acceso y preset conocido", async () => {
  const { estado: sinPase } = await pedir("indicadores", {});
  expect(sinPase).toBe(401);
  const { estado: presetMalo } = await pedir("inexistente", await pase());
  expect(presetMalo).toBe(400);
});

it("Calidad y Administrador consultan igual; la respuesta no incluye correos", async () => {
  const admin = await pedir("grado?poblacion=activo", await pase({ EsUsuarioAdministrador: true }));
  const calidad = await pedir("grado?poblacion=activo", await pase());
  expect(admin.estado).toBe(200);
  expect(admin.cuerpo.filas).toEqual(calidad.cuerpo.filas);
  expect(JSON.stringify(admin.cuerpo)).not.toContain("@ejemplo.invalid");
});

it("el app sin base de datos no registra la ruta de consultas", async () => {
  const sinBd = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
  });
  const headers = await pase();
  const res = await sinBd.inject({ url: "/api/consultas/indicadores", headers });
  expect(res.statusCode).toBe(404);
  const resExcel = await sinBd.inject({
    url: "/api/consultas/indicadores/exportar.xlsx",
    headers,
  });
  expect(resExcel.statusCode).toBe(404);
  await sinBd.close();
});

it("exportar.xlsx devuelve un libro XLSX válido para Administrador y Calidad", async () => {
  for (const permisos of [{ EsUsuarioCalidad: true }, { EsUsuarioAdministrador: true }]) {
    const res = await app.inject({
      url: "/api/consultas/indicadores/exportar.xlsx",
      headers: await pase(permisos),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="hps-consulta-indicadores.xlsx"',
    );
    // XLSX files are ZIP containers starting with PK\x03\x04.
    expect(res.rawPayload.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(res.rawPayload.length).toBeGreaterThan(500);
  }
});

it("exportar.xlsx exige pase y rechaza presets desconocidos", async () => {
  const sinPase = await app.inject({ url: "/api/consultas/indicadores/exportar.xlsx" });
  expect(sinPase.statusCode).toBe(401);
  const presetMalo = await app.inject({
    url: "/api/consultas/inexistente/exportar.xlsx",
    headers: await pase(),
  });
  expect(presetMalo.statusCode).toBe(400);
});

it("exportarResultadoXlsx rechaza con 400 cuando se supera MAX_FILAS_EXPORTACION", () => {
  let codigo = 0;
  let cuerpo: unknown;
  const reply = {
    code(c: number) {
      codigo = c;
      return this;
    },
    send(payload: unknown) {
      cuerpo = payload;
      return this;
    },
  };
  const filas = Array.from({ length: MAX_FILAS_EXPORTACION + 1 }, (_, i) => ({ id: i }));
  exportarResultadoXlsx(reply as never, "grado", {
    titulo: "Exceso",
    columnas: [{ id: "id", etiqueta: "ID" }],
    filas,
  });
  expect(codigo).toBe(400);
  expect((cuerpo as { error?: string }).error).toMatch(/10\.?000/);
});
