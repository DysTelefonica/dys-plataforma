import { MAX_FILAS_EXPORTACION } from "@dys/excel";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { ejecutarConsulta } from "../../src/server/consultas.js";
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

/** 00:30 on 2030-03-11 in Madrid (still the 10th in UTC): expiry is compared by local day. */
const HOY = new Date("2030-03-10T23:30:00Z");

/** Adds staff around `HOY`; the seeded staff all expired before 2030 with `renovacion = 'No'`. */
const sembrarCaducidades = async (db: Kysely<Database>) => {
  await sql`
    INSERT INTO hpst_legacy.tbusuarios (id, dni, nombre, f_baja) VALUES
      (901, 'AYER', 'Persona', NULL), (902, 'HOY', 'Persona', NULL),
      (903, 'LIMITE', 'Persona', NULL), (904, 'DESPUES', 'Persona', NULL),
      (905, 'BAJA-PERSONA', 'Persona', '2029-01-01'), (906, 'BAJA-OTRA-HPS', 'Persona', NULL),
      (907, 'BAJA-ESTA-HPS', 'Persona', NULL)`.execute(db);
  await sql`
    INSERT INTO hpst_legacy.tbhps (idusuario, tipohps, f_caducidad, grado, renovacion, f_baja) VALUES
      (901, 'Nacional', '2030-03-10', 'Reservado', 'Sí', NULL),
      (901, 'OTAN', '2030-03-01', 'Confidencial', 'Sí', NULL),
      (902, 'Nacional', '2030-03-11', 'Reservado', 'Sí', NULL),
      (903, 'Nacional', '2030-12-11 18:00', 'Reservado', 'Sí', NULL),
      (904, 'Nacional', '2030-12-12', 'Reservado', 'Sí', NULL),
      (905, 'Nacional', '2030-05-01', 'Reservado', 'Sí', NULL),
      (905, 'OTAN', '2030-02-01', 'Confidencial', 'Sí', NULL),
      (906, 'Nacional', '2030-05-01', 'Reservado', 'Sí', NULL),
      (906, 'OTAN', '2030-02-01', 'Confidencial', 'Sí', '2030-01-01'),
      (907, 'Nacional', '2030-05-01', 'Reservado', 'Sí', '2030-01-01')`.execute(db);
  await sql`
    INSERT INTO hpst_legacy.tbusuariossubcontratas (idsubcontrata, dni, nombre) VALUES
      (911, 'S-AYER', 'Persona'), (912, 'S-HOY', 'Persona'),
      (913, 'S-LIMITE', 'Persona'), (914, 'S-DESPUES', 'Persona')`.execute(db);
  await sql`
    INSERT INTO hpst_legacy.tbhpssubcontratas (idsubcontrata, tipohps, f_caducidad, grado) VALUES
      (911, 'Nacional', '2030-03-10', 'Reservado'), (912, 'Nacional', '2030-03-11', 'Reservado'),
      (913, 'Nacional', '2030-12-11 18:00', 'Reservado'), (914, 'Nacional', '2030-12-12', 'Reservado')`.execute(
    db,
  );
};

const conCaducidades = async (comprobar: (db: Kysely<Database>) => Promise<void>) => {
  const db = createDb<Database>(bd.url, logger);
  try {
    await sembrarCaducidades(db);
    await comprobar(db);
  } finally {
    await db.destroy();
  }
};

const dniYDias = (r: { filas: Record<string, unknown>[] }) => r.filas.map((f) => [f.dni, f.dias]);

it("caducidades próximas van de hoy a 9 meses, ambos incluidos, y excluyen a las personas de baja", async () => {
  await conCaducidades(async (db) => {
    const activo = await ejecutarConsulta(db, "caducidades", {}, HOY);
    expect(dniYDias(activo)).toEqual([
      ["HOY", 0],
      ["LIMITE", 275],
    ]);
    expect(activo.titulo).toBe("Caducidades próximas · 9 meses");
    const subcontratas = await ejecutarConsulta(
      db,
      "caducidades",
      { poblacion: "subcontratas" },
      HOY,
    );
    expect(dniYDias(subcontratas)).toEqual([
      ["S-HOY", 0],
      ["S-LIMITE", 275],
    ]);
    const unMes = await ejecutarConsulta(db, "caducidades", { meses: "1" }, HOY);
    expect(unMes.titulo).toBe("Caducidades próximas · 1 mes");
    expect(dniYDias(unMes)).toEqual([["HOY", 0]]);
  });
});

it("las caducadas se consultan aparte y excluyen a las personas de baja", async () => {
  await conCaducidades(async (db) => {
    const activo = await ejecutarConsulta(db, "caducidades", { situacion: "caducadas" }, HOY);
    expect(dniYDias(activo)).toEqual([
      ["AYER", -10],
      ["AYER", -1],
    ]);
    expect(activo.titulo).toBe("Habilitaciones caducadas");
    const subcontratas = await ejecutarConsulta(
      db,
      "caducidades",
      { situacion: "caducadas", poblacion: "subcontratas" },
      HOY,
    );
    expect(subcontratas.filas.map((f) => f.dni)).toEqual(["00000008H", "S-AYER"]);
  });
});

it("los indicadores separan a punto de caducar y caducadas, y cuentan personas", async () => {
  await conCaducidades(async (db) => {
    const { filas } = await ejecutarConsulta(db, "indicadores", {}, HOY);
    const valores = Object.fromEntries(filas.map((f) => [f.indicador, f.valor]));
    // HOY, LIMITE, BAJA-PERSONA and BAJA-OTRA-HPS: this indicator only looks at the habilitation.
    expect(valores["Personas con HPS a punto de caducar (9 meses)"]).toBe(4);
    // AYER (two habilitations, one person), BAJA-PERSONA and the three seeded persons.
    expect(valores["Personas con HPS caducada"]).toBe(5);
  });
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

/** People and expedientes that carry the word "clave8" in every searched field. */
const sembrarBusqueda = async () => {
  await sql`
    INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif) VALUES
      (801, 'Empresa Clave8 Usuario', 'A00000801'), (802, 'Empresa Clave8 Tramitadora', 'A00000802')`.execute(
    bd.db,
  );
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, nemotecnico, titulo, codexp, estado) VALUES
      (801, 'EXP-PRU-81 Clave8', 'Ensayo clave8', 'EXP-CLAVE8', 'En curso')`.execute(bd.db);
  for (const [tabla, id] of [
    ["tbusuarios", 801],
    ["tbusuarioshistoricos", 802],
  ] as const)
    await sql`
      INSERT INTO hpst_legacy.${sql.raw(tabla)}
        (id, dni, nombre, apellido_1, apellido_2, correo_e, referenciabaja, idexpediente, idempresausuario, idempresahps)
      VALUES (${id}, 'DNI-CLAVE8', 'Persona clave8', 'Prueba81 Clave8', 'Ficticio CLAVE8',
        'clave8@ejemplo.invalid', 'REF-Clave8', 801, 801, 802)`.execute(bd.db);
  // Lower id than 801 as a number, higher as text; its company and expediente do not exist.
  await sql`
    INSERT INTO hpst_legacy.tbusuarios (id, dni, nombre, apellido_1, idexpediente, idempresausuario, idempresahps)
    VALUES (90, '00000090X', 'Persona', 'Prueba90 clave8', 999, 999, 999)`.execute(bd.db);
  await sql`
    INSERT INTO hpst_legacy.tbusuariossica (id, nombre, apellido_1, apellido_2, correo_e, idempresatramitadora)
    VALUES ('SICA-PRU-801', 'Persona clave8', 'Prueba81 Clave8', 'Ficticio CLAVE8', 'clave8@ejemplo.invalid', 802),
      ('SICA-PRU-802', 'Persona', 'Prueba82', 'Clave8', NULL, 999)`.execute(bd.db);
  await sql`
    INSERT INTO hpst_legacy.tbusuariossubcontratas (idsubcontrata, dni, nombre, apellido1, apellido2, motivo_hps)
    VALUES (801, 'DNI-CLAVE8', 'Persona clave8', 'Prueba81 Clave8', 'Ficticio CLAVE8', 'Soporte')`.execute(
    bd.db,
  );
};

type FilaGlobal = Record<"id" | "persona" | "dni" | "tipo" | "campo" | "valor" | "detalle", string>;
const buscar = async (q: string): Promise<FilaGlobal[]> => {
  const { estado, cuerpo } = await pedir(`global?q=${encodeURIComponent(q)}`, await pase());
  expect(estado).toBe(200);
  return cuerpo.filas;
};

it("preset global da una fila por campo coincidente, por apartado, ID y campo, sin distinguir mayúsculas", async () => {
  await sembrarBusqueda();
  const filas = await buscar("cLaVe8");
  const persona = (tipo: string, id: string) => [
    [tipo, id, "Primer apellido", "Prueba81 Clave8"],
    [tipo, id, "Segundo apellido", "Ficticio CLAVE8"],
    [tipo, id, "Código de expediente", "EXP-CLAVE8"],
    [tipo, id, "Correo", "clave8@ejemplo.invalid"],
    [tipo, id, "DNI", "DNI-CLAVE8"],
    [tipo, id, "Empresa tramitadora", "Empresa Clave8 Tramitadora"],
    [tipo, id, "Empresa del usuario", "Empresa Clave8 Usuario"],
    [tipo, id, "Nombre", "Persona clave8"],
    [tipo, id, "Referencia de baja", "REF-Clave8"],
  ];
  expect(filas.map((f) => [f.tipo, f.id, f.campo, f.valor])).toEqual([
    ["Personal activo", "90", "Primer apellido", "Prueba90 clave8"],
    ...persona("Personal activo", "801"),
    ["Personal SICA", "SICA-PRU-801", "Primer apellido", "Prueba81 Clave8"],
    ["Personal SICA", "SICA-PRU-801", "Segundo apellido", "Ficticio CLAVE8"],
    ["Personal SICA", "SICA-PRU-801", "Correo", "clave8@ejemplo.invalid"],
    ["Personal SICA", "SICA-PRU-801", "Empresa tramitadora", "Empresa Clave8 Tramitadora"],
    ["Personal SICA", "SICA-PRU-801", "Nombre", "Persona clave8"],
    ["Personal SICA", "SICA-PRU-802", "Segundo apellido", "Clave8"],
    ...persona("Histórico", "802"),
    ["Subcontratas", "801", "Primer apellido", "Prueba81 Clave8"],
    ["Subcontratas", "801", "Segundo apellido", "Ficticio CLAVE8"],
    ["Subcontratas", "801", "DNI", "DNI-CLAVE8"],
    ["Subcontratas", "801", "Nombre", "Persona clave8"],
    ["Expediente", "801", "Código de expediente", "EXP-CLAVE8"],
    ["Expediente", "801", "Nemotécnico", "EXP-PRU-81 Clave8"],
    ["Expediente", "801", "Título", "Ensayo clave8"],
  ]);
  const excel = await app.inject({
    url: "/api/consultas/global/exportar.xlsx?q=clave8",
    headers: await pase(),
  });
  expect(excel.statusCode).toBe(200);
});

it("preset global encuentra a quien no tiene empresa ni expediente localizables", async () => {
  await sembrarBusqueda();
  expect(await buscar("00000090X")).toEqual([
    {
      id: "90",
      persona: "Prueba90 clave8 Persona",
      dni: "00000090X",
      tipo: "Personal activo",
      campo: "DNI",
      valor: "00000090X",
      detalle: null,
    },
  ]);
});

it("preset global toma %, _ y la barra invertida como texto literal", async () => {
  await sql`
    INSERT INTO hpst_legacy.tbusuarios (id, dni, nombre, apellido_1) VALUES
      (811, 'L-1', 'Persona', 'Prueba 50%'), (812, 'L-2', 'Persona', 'Prueba 500'),
      (813, 'L-3', 'Persona', 'Prueba_83'), (814, 'L-4', 'Persona', ${"Prueba\\83"}),
      (815, 'L-5', 'Persona', 'PruebaX83')`.execute(bd.db);
  const dnis = async (q: string) => (await buscar(q)).map((f) => f.dni);
  expect(await dnis("%")).toEqual(["L-1"]);
  expect(await dnis("50%")).toEqual(["L-1"]);
  expect(await dnis("prueba_83")).toEqual(["L-3"]);
  expect(await dnis("prueba\\83")).toEqual(["L-4"]);
});

it("preset global sin coincidencias devuelve las columnas y ninguna fila", async () => {
  const { estado, cuerpo } = await pedir("global?q=inexistente", await pase());
  expect(estado).toBe(200);
  expect(cuerpo.filas).toEqual([]);
  expect(cuerpo.columnas.map((c: { etiqueta: string }) => c.etiqueta)).toEqual([
    "ID",
    "Persona",
    "DNI",
    "Tipo",
    "Campo",
    "Valor",
    "Detalle",
  ]);
});

it("preset global conserva subcontratas, expedientes por título y el detalle de cada fila", async () => {
  expect(await buscar("00000008H")).toMatchObject([
    { persona: "Prueba08 Subcontrata Persona", tipo: "Subcontratas", detalle: "Soporte técnico" },
  ]);
  expect(await buscar("comunicaciones seguras")).toMatchObject([
    {
      persona: "EXP-PRU-02",
      dni: "En curso",
      tipo: "Expediente",
      detalle: "Mantenimiento de comunicaciones seguras 02",
    },
  ]);
  expect(await buscar("00000003C")).toMatchObject([{ detalle: "Expediente clasificado" }]);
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
