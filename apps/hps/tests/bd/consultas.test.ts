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

type ConDb = (db: Kysely<Database>) => Promise<void>;
const conDatos = async (sembrar: ConDb, comprobar: ConDb) => {
  const db = createDb<Database>(bd.url, logger);
  try {
    await sembrar(db);
    await comprobar(db);
  } finally {
    await db.destroy();
  }
};
const conCaducidades = (comprobar: ConDb) => conDatos(sembrarCaducidades, comprobar);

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

/** Active staff for the state query, next to the seeded persons 1 to 3 (all of them removed by `HOY`). */
const sembrarEstado = async (db: Kysely<Database>) => {
  await sql`
    INSERT INTO hpst_legacy.tbusuarios
      (id, dni, nombre, apellido_1, idexpediente, idempresausuario, idempresahps, f_curso, referenciabaja, f_baja)
    VALUES
      (921, 'E-CURSO', 'Persona', 'Prueba21', 203, 10, 11, '2029-01-01', 'REF-21', NULL),
      (922, 'E-SIN-CURSO', 'Persona', 'Prueba22', NULL, 11, 11, NULL, NULL, NULL),
      (923, 'E-SIN-HPS', 'Persona', 'Prueba23', NULL, 10, NULL, NULL, NULL, NULL),
      (924, 'E-DE-BAJA', 'Persona', 'Prueba24', NULL, NULL, NULL, NULL, NULL, '2030-01-01')`.execute(
    db,
  );
  await sql`
    INSERT INTO hpst_legacy.tbhps (idusuario, tipohps, f_concesion, f_caducidad, grado) VALUES
      (921, 'Nacional', '2028-01-01', '2030-12-12', 'Reservado'),
      (921, 'OTAN', '2025-03-10', '2030-03-10 23:59', 'Confidencial'),
      (921, 'UE', NULL, '2031-01-01', 'Reservado'),
      (921, 'ESA', '2025-03-11', '2030-03-11', 'Confidencial'),
      (922, 'Nacional', '2028-01-01', '2031-01-01', 'Secreto'),
      (924, 'Nacional', '2028-01-01', '2031-01-01', 'Secreto')`.execute(db);
};

const dnis = (r: { filas: Record<string, unknown>[] }) => r.filas.map((f) => f.dni);

it("preset estado combina el estado con otro filtro y devuelve las columnas del listado", async () => {
  await conDatos(sembrarEstado, async (db) => {
    const activos = await ejecutarConsulta(db, "estado", { estado: "Activo" }, HOY);
    expect(dnis(activos)).toEqual(["E-CURSO", "E-SIN-CURSO"]);
    expect(activos.filas[1]).toMatchObject({ requiereCurso: "Sí", semaforo: "Rojo" });

    const { titulo, columnas, filas } = await ejecutarConsulta(
      db,
      "estado",
      { estado: "Activo", empresausuario: "empresa prueba01 s.a.", operador: "Y" },
      HOY,
    );
    expect(titulo).toBe(
      "Personal activo por estado · Estado: Activo · Empresa del usuario: empresa prueba01 s.a. · Operador: Y",
    );
    expect(filas).toHaveLength(1);
    expect(columnas.map((c) => [c.etiqueta, filas[0]?.[c.id]])).toEqual([
      ["ID", 921],
      ["DNI", "E-CURSO"],
      ["Usuario", "Persona Prueba21"],
      ["Empresa usuario", "Empresa Prueba01 S.A."],
      ["Empresa tramitadora", "Empresa Prueba02 S.L."],
      ["Expediente", "EXP-2026-0019"],
      ["HPS Nacional", "Activo sin Solicitud"],
      ["HPS OTAN", "Caducada con Renovación<>No Sin Solicitud"],
      ["HPS UE", "Pendiente de Renovación"],
      ["HPS ESA", "A punto de Caducar con Renovación<>No Sin Solicitud"],
      ["Requiere curso", "No"],
      ["Semáforo", "Verde"],
      ["Referencia baja", "REF-21"],
    ]);
  });
});

it("preset estado sin filtros lista a todo el personal activo; un estado inválido es un 400", async () => {
  await conDatos(sembrarEstado, async (db) => {
    const todos = await ejecutarConsulta(db, "estado", {}, HOY);
    expect(todos.titulo).toBe("Personal activo por estado · Todo el personal");
    expect(dnis(todos)).toEqual([
      ...["00000003C", "00000004D", "00000005E"],
      ...["E-CURSO", "E-SIN-CURSO", "E-SIN-HPS", "E-DE-BAJA"],
    ]);
  });
  expect(await pedir("estado?estado=Otro", await pase())).toMatchObject({
    estado: 400,
    cuerpo: { error: "La petición no es válida." },
  });
});

it("preset estado se exporta por la ruta común, con los mismos filtros y errores", async () => {
  const headers = await pase();
  const exportar = (filtros: string) =>
    app.inject({ url: `/api/consultas/estado/exportar.xlsx?${filtros}`, headers });
  const libro = await exportar("dni=00000003C");
  expect(libro.statusCode).toBe(200);
  expect(libro.headers["content-disposition"]).toBe(
    'attachment; filename="hps-consulta-estado.xlsx"',
  );
  expect(libro.rawPayload.subarray(0, 2).toString("ascii")).toBe("PK");
  expect((await exportar("estado=Otro")).statusCode).toBe(400);
});

/** Suppliers, expedientes and staff for the option lists; the seeded suppliers are 10 to 12. */
const sembrarOpciones = async (db: Kysely<Database>) => {
  await sql`
    INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, tramitadorahps)
    VALUES
      (20, 'Empresa Prueba20', 'P20', NULL, 'Sí'), (21, 'Empresa Prueba21', 'P21', '', 'No'),
      (22, 'Empresa Prueba20', 'P22', 'ep02', 'Sí'), (23, 'Empresa Prueba23', 'P23', 'ep03', 'Sí'),
      (24, NULL, 'P24', NULL, 'Sí')`.execute(db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes (idexpediente) VALUES
      (210), (211), (212), (213)`.execute(db);
  // 211 repeats the seeded chain EP02|EP03 in lower case; 212 has no usable name; 213 has no suppliers.
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpedientesuministrador, idexpediente, idsuministrador)
    VALUES
      (310, 210, 21), (311, 210, 24), (312, 210, 20), (313, 210, 10),
      (314, 211, 23), (315, 211, 22), (316, 212, 24)`.execute(db);
  await sql`
    INSERT INTO hpst_legacy.tbusuarios
      (id, dni, nombre, apellido_1, idempresahps, motivo_hps, cadenacontratistas, referenciabaja)
    VALUES
      (931, 'O-20', 'Persona', 'Prueba31', 20, 'SOPORTE TÉCNICO', 'EP02|EP03', 'REF-31'),
      (932, 'O-22', 'Persona', 'Prueba32', 22, '', 'ep02|ep03', 'REF-31'),
      (933, 'O-21', 'Persona', 'Prueba33', 21, 'Motivo Prueba33 ', 'EP01', 'REF-310'),
      (934, 'O-24', 'Persona', 'Prueba34', 24, NULL, NULL, NULL)`.execute(db);
  await sql`
    INSERT INTO hpst_legacy.tbusuarioshistoricos (id, dni, motivo_hps)
    VALUES (935, 'O-HISTORICO', 'Motivo Prueba35')`.execute(db);
};

it("las opciones del preset estado: jurídicas y motivos en uso, y cadenas de todos los expedientes", async () => {
  await conDatos(sembrarOpciones, async () => {
    const { estado, cuerpo } = await pedir("estado/opciones", await pase());
    expect(estado).toBe(200);
    expect(cuerpo).toEqual({
      // One entry per name; companies that do not process HPS or that nobody uses are left out.
      empresatramitadora: ["Empresa Prueba01 S.A.", "Empresa Prueba02 S.L.", "Empresa Prueba20"],
      motivo: [
        ...["Expediente clasificado", "Motivo Prueba33 "],
        ...["Renovación periódica", "Soporte técnico"],
      ],
      // Short name or, failing that, name; by supplier id inside the chain. Nobody uses the last two.
      cadenacontratistas: ["EP01", "EP01|Empresa Prueba20|Empresa Prueba21", "EP02|EP03"],
    });
    const admin = await pedir("estado/opciones", await pase({ EsUsuarioAdministrador: true }));
    expect(admin.cuerpo).toEqual(cuerpo);
  });
  expect((await pedir("estado/opciones", {})).estado).toBe(401);
  expect((await pedir("estado/opciones", await pase({ EsUsuarioTecnico: true }))).estado).toBe(403);
});

it("preset estado filtra por jurídica, motivo, referencia de baja y cadena, y los combina", async () => {
  await conDatos(sembrarOpciones, async () => {
    const casos: [Record<string, string>, string, string[]][] = [
      // Two companies share the name: both are found.
      [{ empresatramitadora: "Empresa Prueba20" }, "Jurídica que tramita", ["O-20", "O-22"]],
      [{ motivo: "Soporte técnico" }, "Motivo", ["00000004D", "O-20"]],
      [{ motivo: "Motivo Prueba33 " }, "Motivo", ["O-21"]],
      [{ referenciabaja: "REF-31" }, "Referencia de baja", ["O-20", "O-22"]],
      [{ cadenacontratistas: "EP02|EP03" }, "Cadena de contratistas", ["O-20", "O-22"]],
      // Offered although nobody uses it; a chain longer than the stored column is not an error either.
      [
        { cadenacontratistas: "EP01|Empresa Prueba20|Empresa Prueba21" },
        "Cadena de contratistas",
        [],
      ],
      [{ cadenacontratistas: "EP01|".repeat(60) }, "Cadena de contratistas", []],
    ];
    for (const [params, etiqueta, esperados] of casos) {
      const { estado, cuerpo } = await pedir(`estado?${new URLSearchParams(params)}`, await pase());
      expect([params, estado, dnis(cuerpo)]).toEqual([params, 200, esperados]);
      expect(cuerpo.titulo).toBe(
        `Personal activo por estado · ${etiqueta}: ${Object.values(params)[0]}`,
      );
    }
    const juntos = new URLSearchParams({
      ...{ empresatramitadora: "Empresa Prueba20", motivo: "Soporte técnico" },
      ...{ referenciabaja: "REF-31", cadenacontratistas: "EP02|EP03" },
    });
    expect(dnis((await pedir(`estado?${juntos}`, await pase())).cuerpo)).toEqual(["O-20"]);
  });
});

it("«Habilitaciones vigentes» aplica la regla Activo por día de Madrid", async () => {
  await conDatos(sembrarEstado, async (db) => {
    const vigentes = async (hoy: Date) =>
      (await ejecutarConsulta(db, "indicadores", {}, hoy)).filas.find(
        (f) => f.indicador === "Habilitaciones vigentes",
      )?.valor;
    // 921 Nacional, 921 ESA (expires today) and 922. Not: expired yesterday, no concession, removed.
    expect(await vigentes(HOY)).toBe(3);
    // One hour earlier it is still the 10th in Madrid, so 921 OTAN has not expired yet.
    expect(await vigentes(new Date("2030-03-10T22:30:00Z"))).toBe(4);
  });
});

it("persona y observaciones buscan %, _ y \\ como texto literal", async () => {
  const sembrar = async (db: Kysely<Database>) => {
    await sql`
      INSERT INTO hpst_legacy.tbusuarios (id, dni, nombre) VALUES (931, 'LITERAL', 'a%b_c\\d')`.execute(
      db,
    );
    await sql`
      INSERT INTO hpst_legacy.tbobservaciones (idobservacion, id, fecha, observacion)
      VALUES (931, 931, '2030-01-01', 'Avance 50%_x\\y')`.execute(db);
  };
  await conDatos(sembrar, async (db) => {
    for (const preset of ["persona", "observaciones"])
      for (const q of ["%", "_", "\\"])
        expect([preset, q, dnis(await ejecutarConsulta(db, preset, { q }, HOY))]).toEqual([
          preset,
          q,
          ["LITERAL"],
        ]);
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

it("preset indicadores agrega contadores coherentes con la semilla", async () => {
  const { cuerpo } = await pedir("indicadores", await pase());
  const valores = Object.fromEntries(
    cuerpo.filas.map((f: { indicador: string; valor: number }) => [f.indicador, f.valor]),
  );
  expect(valores["Usuarios HPS activos"]).toBe(3);
  expect(valores.Históricos).toBe(2);
  expect(valores["Personal SICA"]).toBe(1);
  expect(valores.Subcontratas).toBe(1);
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
  const opciones = await sinBd.inject({ url: "/api/consultas/estado/opciones", headers });
  expect(opciones.statusCode).toBe(404);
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
