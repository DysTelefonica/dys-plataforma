import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import type { Ficha } from "../src/shared/ficha.js";
import { ADMIN1, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
/** Un expediente con datos en todas las pestañas, y otro de cada tipo. */
let id: number;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  const { rows } = await sql<{ id: number }>`
    SELECT e.idexpediente AS id FROM expedientes_legacy.tbexpedientes e
    WHERE EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteshitos h WHERE h.idexpediente = e.idexpediente)
      AND EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesmodificados m WHERE m.idexpediente = e.idexpediente)
      AND (SELECT count(*) FROM expedientes_legacy.tbexpedientessuministradores s WHERE s.idexpediente = e.idexpediente) >= 2
    ORDER BY e.idexpediente LIMIT 1`.execute(bd.db);
  const primero = rows[0];
  if (!primero) throw new Error("la semilla no tiene un expediente con todas las pestañas");
  id = primero.id;
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const get = (url: string, headers: { cookie: string } = cookie) =>
  app.inject({ method: "GET", url, headers });
const ficha = async (quien = id, headers = cookie): Promise<Ficha> => {
  const res = await get(`/api/expedientes/${quien}`, headers);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const valor = (campos: Ficha["general"], clave: string) =>
  campos.find((c) => c.clave === clave)?.valor;
const legacy = async () =>
  (
    await sql<Record<string, unknown>>`
      SELECT to_jsonb(e) AS fila FROM expedientes_legacy.tbexpedientes e WHERE idexpediente = ${id}`.execute(
      bd.db,
    )
  ).rows[0]?.fila as Record<string, string | number | null>;
const fechaLegacy = (v: string | number | null | undefined) =>
  v == null ? null : String(v).slice(0, 10);

describe("GET /api/expedientes/:id: acceso y errores", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: `/api/expedientes/${id}` });
    expect(res.statusCode).toBe(401);
  });

  it("un id desconocido responde 404", async () => {
    const res = await get("/api/expedientes/999999");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Expediente no encontrado." });
  });

  it.each(["abc", "12abc", "1.5", "-3", "99999999999"])("el id %s responde 400", async (malo) => {
    const res = await get(`/api/expedientes/${malo}`);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "El identificador del expediente no es válido." });
  });

  // DELETE es Eliminar (tests/eliminar.test.ts) y PUT es Registrar (tests/registrar.test.ts); el resto no existe.
  it("no hay otras escrituras sobre la ficha: POST y PATCH responden 404", async () => {
    for (const method of ["POST", "PATCH"] as const) {
      const res = await app.inject({ method, url: `/api/expedientes/${id}`, headers: cookie });
      expect(res.statusCode, method).toBe(404);
    }
  });
});

describe("GET /api/expedientes/:id: cabecera", () => {
  it("trae codigo, titulo, estado y tipo como la bandeja", async () => {
    const f = await ficha();
    const bandeja = await get(`/api/expedientes?size=200&sort=codigo`);
    const fila = bandeja.json().items.find((x: { id: number }) => x.id === id);
    expect(f).toMatchObject({
      id,
      codigo: fila.codigo,
      titulo: fila.titulo,
      estado: fila.estado,
      tipo: fila.tipo,
    });
  });
});

describe("GET /api/expedientes/:id: General", () => {
  it("lista los campos del legacy en el orden del formulario, con etiquetas en castellano", async () => {
    const { general } = await ficha();
    expect(general.map((c) => c.etiqueta)).toEqual([
      "Ámbito",
      "Aplica estado",
      "AGEDYS",
      "Aplica HPS",
      "Código",
      "Código largo",
      "Importe de licitación",
      "Importe de contratación",
      "Título",
      "Clasificación",
      "N.º de lote",
      "Tarea S4H",
      "Nemotécnico",
      "Órgano de contratación",
      "Ejército",
      "Oficina de programa",
      "Responsable de calidad",
      "Código S4H",
      "N.º de pedido",
      "Responsable de seguridad",
      "Código de proyecto",
      "Tipo",
      "Código de actividad",
      "Acceso a SharePoint",
      "Objeto del contrato",
      "Observaciones",
    ]);
  });

  it("los valores son los de expedientes_legacy", async () => {
    const { general } = await ficha();
    const e = await legacy();
    expect(valor(general, "ambito")).toBe(e.ambito);
    expect(valor(general, "codexp")).toBe(e.codexp);
    expect(valor(general, "codexplargo")).toBe(e.codexplargo);
    expect(valor(general, "titulo")).toBe(e.titulo);
    expect(valor(general, "importelicitacion")).toBe(e.importelicitacion);
    expect(valor(general, "importecontratacion")).toBe(e.importecontratacion);
    expect(valor(general, "nemotecnico")).toBe(e.nemotecnico);
    expect(valor(general, "codproyecto")).toBe(e.codproyecto);
    expect(valor(general, "cods4h")).toBe(e.cods4h);
    expect(valor(general, "npedido")).toBe(e.npedido);
    expect(valor(general, "tipo")).toBe(e.tipo);
    expect(valor(general, "hpsaplica")).toBe(e.hpsaplica);
    expect(valor(general, "aplicaestado")).toBe(e.aplicaestado);
    expect(valor(general, "ordinal")).toBe(e.ordinal);
    expect(valor(general, "accesosharepoint")).toBe(e.accesosharepoint);
  });

  it("resuelve los catálogos a su nombre y los importes salen como euros", async () => {
    const { general } = await ficha();
    const { rows } = await sql<{ g: string; o: string; of: string; ej: string }>`
      SELECT g.gradoclasificacion AS g, o.organocontratacion AS o,
             f.oficinaprograma AS of, j.ejercito AS ej
      FROM expedientes_legacy.tbexpedientes e
      JOIN expedientes_legacy.tbgradosclasificacion g ON g.idgradoclasificacion = e.idgradoclasificacion
      JOIN expedientes_legacy.tborganoscontratacion o ON o.idorganocontratacion = e.idorganocontratacion
      JOIN expedientes_legacy.tboficinasprograma f ON f.idoficinaprograma = e.idoficinaprograma
      JOIN expedientes_legacy.tbejercitos j ON j.idejercito = e.idejercito
      WHERE e.idexpediente = ${id}`.execute(bd.db);
    expect(valor(general, "clasificacion")).toBe(rows[0]?.g);
    expect(valor(general, "organo")).toBe(rows[0]?.o);
    expect(valor(general, "oficina")).toBe(rows[0]?.of);
    expect(valor(general, "ejercito")).toBe(rows[0]?.ej);
    expect(general.find((c) => c.clave === "importelicitacion")?.tipo).toBe("euros");
    expect(general.find((c) => c.clave === "titulo")?.tipo).toBe("largo");
  });

  it("un responsable de calidad guardado con el id de la Lanzadera sale con el nombre de esa persona", async () => {
    const persona = (
      await sql<{ lanzadera: number; nombre: string }>`
        SELECT id_lanzadera AS lanzadera, nombre FROM expedientes.usuarios
        WHERE email = ${ADMIN1}`.execute(bd.db)
    ).rows[0];
    const antes = (await legacy())?.idresponsablecalidad ?? null;
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = ${persona?.lanzadera}
      WHERE idexpediente = ${id}`.execute(bd.db);
    try {
      expect(valor((await ficha()).general, "responsablecalidad")).toBe(persona?.nombre);
    } finally {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET idresponsablecalidad = ${antes}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  });

  it("los responsables salen con su nombre", async () => {
    const { general } = await ficha();
    const { rows } = await sql<{ c: string | null; s: string | null }>`
      SELECT uc.nombre AS c, us.nombre AS s
      FROM expedientes_legacy.tbexpedientes e
      LEFT JOIN expedientes.usuarios uc ON uc.id_lanzadera = e.idresponsablecalidad
      LEFT JOIN expedientes.usuarios us ON us.id_lanzadera = e.idresponsableseguridad
      WHERE e.idexpediente = ${id}`.execute(bd.db);
    expect(valor(general, "responsablecalidad")).toBe(rows[0]?.c);
    expect(valor(general, "responsableseguridad")).toBe(rows[0]?.s);
  });
});

describe("GET /api/expedientes/:id: Fechas", () => {
  it("lista las fechas del legacy en el orden del formulario", async () => {
    const { fechas } = await ficha();
    expect(fechas.map((c) => c.etiqueta)).toEqual([
      "Inicio de licitación",
      "Preoferta",
      "Pérdida",
      "Oferta",
      "Desestimación",
      "Meses de garantía",
      "Inicio de contrato",
      "Fin de contrato",
      "Fin de garantía",
      "Adjudicación",
      "Firma del contrato",
      "Recepción",
    ]);
  });

  it("son fechas ISO (sin hora) con los valores de expedientes_legacy", async () => {
    const { fechas } = await ficha();
    const e = await legacy();
    for (const clave of [
      "fechainiciolicitacion",
      "fechapreoferta",
      "fechaperdida",
      "fechaoferta",
      "fechadesestimada",
      "fechainiciocontrato",
      "fechafincontrato",
      "fechafingarantia",
      "fechaadjudicacion",
      "fechafirmacontrato",
      "fechacertificacion",
    ]) {
      const campo = fechas.find((c) => c.clave === clave);
      expect(campo?.tipo, clave).toBe("fecha");
      expect(campo?.valor, clave).toBe(fechaLegacy(e[clave]));
    }
    expect(valor(fechas, "garantiameses")).toBe(e.garantiameses);
  });
});

describe("GET /api/expedientes/:id: Entidades", () => {
  it("trae las listas del expediente por su nombre", async () => {
    const { entidades } = await ficha();
    const lista = async (consulta: ReturnType<typeof sql<{ n: string }>>) =>
      (await consulta.execute(bd.db)).rows.map((r) => r.n);
    expect([...entidades.pecal].sort()).toEqual(
      (
        await lista(sql<{ n: string }>`
          SELECT p.pecal AS n FROM expedientes_legacy.tbexpedientespecal x
          JOIN expedientes_legacy.tbpecal p ON p.idpecal = x.idpecal
          WHERE x.idexpediente = ${id}`)
      ).sort(),
    );
    expect([...entidades.cpvs].sort()).toEqual(
      (
        await lista(sql<{ n: string }>`
          SELECT p.cpv AS n FROM expedientes_legacy.tbexpedientescpvs x
          JOIN expedientes_legacy.tbcpv p ON p.idcpv = x.idcpv WHERE x.idexpediente = ${id}`)
      ).sort(),
    );
    expect([...entidades.lugares].sort()).toEqual(
      (
        await lista(sql<{ n: string }>`
          SELECT p.lugarejecucion AS n FROM expedientes_legacy.tbexpedienteslugaresejecucion x
          JOIN expedientes_legacy.tblugaresejecucion p ON p.idlugarejecucion = x.idlugarejecucion
          WHERE x.idexpediente = ${id}`)
      ).sort(),
    );
    expect([...entidades.comerciales].sort()).toEqual(
      (
        await lista(sql<{ n: string }>`
          SELECT p.comercial AS n FROM expedientes_legacy.tbexpedientescomerciales x
          JOIN expedientes_legacy.tbcomerciales p ON p.idcomercial = x.idcomercial
          WHERE x.idexpediente = ${id}`)
      ).sort(),
    );
    expect(entidades.racs.map((r) => r.nombre).sort()).toEqual(
      (
        await lista(sql<{ n: string }>`
          SELECT p.rac AS n FROM expedientes_legacy.tbexpedientesracs x
          JOIN expedientes_legacy.tbracs p ON p.idrac = x.idrac WHERE x.idexpediente = ${id}`)
      ).sort(),
    );
    expect(entidades.cpvs.length).toBeGreaterThan(0);
    expect(entidades.racs.every((r) => r.correo?.includes("@"))).toBe(true);
  });

  it("los responsables traen nombre, jefe de proyecto y avisos", async () => {
    const { entidades } = await ficha();
    const { rows } = await sql<{
      idusuario: number;
      esjefeproyecto: string;
      correosiempre: string;
      nombre: string;
    }>`
      SELECT r.idusuario, r.esjefeproyecto, r.correosiempre, u.nombre
      FROM expedientes_legacy.tbexpedientesresponsables r
      JOIN expedientes.usuarios u ON u.id_lanzadera = r.idusuario
      WHERE r.idexpediente = ${id} ORDER BY r.idexpedienteresponsable`.execute(bd.db);
    expect(entidades.responsables).toEqual(
      rows.map((r) => ({
        id: r.idusuario,
        nombre: r.nombre,
        jefeProyecto: r.esjefeproyecto === "Sí",
        avisos: r.correosiempre === "Sí",
      })),
    );
    expect(entidades.responsables.some((r) => r.jefeProyecto)).toBe(true);
  });

  it("las anualidades suman las cuatro bases en el presupuesto", async () => {
    const { entidades } = await ficha();
    const { rows } = await sql<{ a: number; t: number; i: number }>`
      SELECT "año" AS a, biiva + biipsi + biigic + biexenta AS t, biiva AS i
      FROM expedientes_legacy.tbexpedientesanualidades
      WHERE idexpediente = ${id} ORDER BY "año"`.execute(bd.db);
    expect(rows.length).toBeGreaterThan(0);
    expect(entidades.anualidades.map((a) => [a.anio, a.presupuesto, a.biiva])).toEqual(
      rows.map((r) => [r.a, Math.round(r.t * 100) / 100, r.i]),
    );
  });
});

describe("GET /api/expedientes/:id: Suministradores", () => {
  it("es un árbol: los subcontratistas cuelgan del contratista principal", async () => {
    const { suministradores } = await ficha();
    const { rows } = await sql<{ n: string }>`
      SELECT count(*) AS n FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${id}`.execute(bd.db);
    const aplanar = (nodos: Ficha["suministradores"]["nodos"]): Ficha["suministradores"]["nodos"] =>
      nodos.flatMap((n) => [n, ...aplanar(n.hijos)]);
    const todos = aplanar(suministradores.nodos);
    expect(todos).toHaveLength(Number(rows[0]?.n));
    expect(suministradores.nodos).toHaveLength(1);
    const [raiz] = suministradores.nodos;
    expect(raiz?.principal).toBe(true);
    expect(raiz?.hijos.length).toBe(todos.length - 1);
    expect(raiz?.hijos.every((h) => !h.principal && h.hijos.length === 0)).toBe(true);
    expect(raiz?.socios).toEqual([]);
  });

  it("cada nodo trae el suministrador de tbsuministradores", async () => {
    const { suministradores } = await ficha();
    const [raiz] = suministradores.nodos;
    const { rows } = await sql<{ nombre: string; cif: string; nemotecnico: string }>`
      SELECT s.nombre, s.cif, s.nemotecnico
      FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
      WHERE x.idexpedientesuministrador = ${raiz?.id}`.execute(bd.db);
    expect(raiz).toMatchObject(rows[0] ?? {});
    const propia = await sql<{ propia: boolean }>`
      SELECT lower(s.consorciopropio) = 'sí' AS propia
      FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
      WHERE x.idexpedientesuministrador = ${raiz?.id}`.execute(bd.db);
    expect(raiz?.empresaPropia).toBe(propia.rows[0]?.propia ?? false);
  });

  it("el órgano de contratación es la raíz del árbol", async () => {
    const { suministradores, general } = await ficha();
    expect(suministradores.organo).toBe(valor(general, "organo"));
  });

  it("con varios contratistas principales (UTE) cada uno nombra a sus socios", async () => {
    // Un segundo contratista principal en un expediente nuevo, creado y retirado en la prueba.
    const nuevo = await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbexpedientes (titulo, codexp) VALUES ('UTE de prueba', 'UTE/1')
      RETURNING idexpediente AS id`.execute(bd.db);
    const ute = nuevo.rows[0]?.id as number;
    try {
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientessuministradores
          (idexpediente, idsuministrador, contratistaprincipal, subcontratista)
        VALUES (${ute}, 1, 'Sí', 'No'), (${ute}, 2, 'Sí', 'No')`.execute(bd.db);
      const { suministradores } = await ficha(ute);
      const nombres = (
        await sql<{ nombre: string }>`
          SELECT nombre FROM expedientes_legacy.tbsuministradores
          WHERE idsuministrador IN (1, 2) ORDER BY idsuministrador`.execute(bd.db)
      ).rows.map((r) => r.nombre);
      expect(suministradores.nodos.map((n) => n.nombre)).toEqual(nombres);
      expect(suministradores.nodos[0]?.socios).toEqual([nombres[1]]);
      expect(suministradores.nodos[1]?.socios).toEqual([nombres[0]]);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${ute}`.execute(
        bd.db,
      );
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${ute}`.execute(
        bd.db,
      );
    }
  });
});

describe("GET /api/expedientes/:id: Suministradores y participaciones", () => {
  it("una raíz sin contratistaprincipal es una participación y no forma UTE", async () => {
    const nuevo = await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbexpedientes (titulo, codexp) VALUES ('HPS de prueba', 'HPS/1')
      RETURNING idexpediente AS id`.execute(bd.db);
    const exp = nuevo.rows[0]?.id as number;
    try {
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientessuministradores
          (idexpediente, idsuministrador, contratistaprincipal, subcontratista)
        VALUES (${exp}, 1, 'Sí', 'No'), (${exp}, 2, 'No', 'Sí'), (${exp}, 3, 'sí', 'No')`.execute(
        bd.db,
      );
      const { suministradores } = await ficha(exp);
      const [a, participacion, b] = suministradores.nodos;
      expect(suministradores.nodos).toHaveLength(3);
      expect([a?.principal, participacion?.principal, b?.principal]).toEqual([true, false, true]);
      expect(participacion?.socios).toEqual([]);
      expect(a?.socios).toEqual([b?.nombre]);
      expect(b?.socios).toEqual([a?.nombre]);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${exp}`.execute(
        bd.db,
      );
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${exp}`.execute(
        bd.db,
      );
    }
  });
});

describe("GET /api/expedientes/:id: ciclo en idpadre", () => {
  it("un ciclo de dos filas no cuelga la ficha y cada relación sale una sola vez", async () => {
    const nuevo = await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbexpedientes (titulo, codexp) VALUES ('Ciclo de prueba', 'CIC/1')
      RETURNING idexpediente AS id`.execute(bd.db);
    const exp = nuevo.rows[0]?.id as number;
    try {
      const filas = await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbexpedientessuministradores
          (idexpediente, idsuministrador, contratistaprincipal, subcontratista)
        VALUES (${exp}, 1, 'Sí', 'No'), (${exp}, 2, 'No', 'Sí')
        RETURNING idexpedientesuministrador AS id`.execute(bd.db);
      const [a, b] = filas.rows.map((r) => r.id) as [number, number];
      await sql`UPDATE expedientes_legacy.tbexpedientessuministradores SET idpadre = ${b} WHERE idexpedientesuministrador = ${a}`.execute(
        bd.db,
      );
      await sql`UPDATE expedientes_legacy.tbexpedientessuministradores SET idpadre = ${a} WHERE idexpedientesuministrador = ${b}`.execute(
        bd.db,
      );
      const respuesta = await app.inject({
        method: "GET",
        url: `/api/expedientes/${exp}`,
        headers: cookie,
      });
      expect(respuesta.statusCode).toBe(200);
      const { suministradores } = respuesta.json<Ficha>();
      const aplanar = (nodos: Ficha["suministradores"]["nodos"]): number[] =>
        nodos.flatMap((n) => [n.id, ...aplanar(n.hijos)]);
      expect(aplanar(suministradores.nodos).sort()).toEqual([a, b].sort());
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${exp}`.execute(
        bd.db,
      );
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${exp}`.execute(
        bd.db,
      );
    }
  });
});

describe("GET /api/expedientes/:id: Hitos y Modificados", () => {
  it("los hitos salen por fecha con su descripción, fechas e importe", async () => {
    const { hitos } = await ficha();
    const { rows } = await sql<{
      id: number;
      descripcion: string;
      fecha: string;
      instante: string;
      fin: string;
      importe: number;
    }>`
      SELECT idhitoexpediente AS id, descripcion, to_char(fechahito, 'YYYY-MM-DD') AS fecha,
             to_char(fechahito, 'YYYY-MM-DD"T"HH24:MI:SS') AS instante,
             to_char(fechagarantiahito, 'YYYY-MM-DD') AS fin, importe
      FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${id}
      ORDER BY fechahito, idhitoexpediente`.execute(bd.db);
    expect(hitos.length).toBeGreaterThan(0);
    expect(hitos).toEqual(
      rows.map((h) => ({
        id: h.id,
        descripcion: h.descripcion,
        fecha: h.fecha,
        instante: h.instante,
        finGarantia: h.fin,
        importe: h.importe,
      })),
    );
  });

  it("los modificados salen con número, fechas y descripción", async () => {
    const { modificados } = await ficha();
    const { rows } = await sql<{
      idexpedientemodificado: number;
      nmodificado: string;
      fechafirmamodificado: Date;
      fechafinmodificado: Date;
      descripcion: string;
    }>`
      SELECT * FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${id}
      ORDER BY fechafirmamodificado, idexpedientemodificado`.execute(bd.db);
    expect(modificados.length).toBeGreaterThan(0);
    expect(modificados.map((m) => [m.id, m.numero, m.descripcion])).toEqual(
      rows.map((m) => [m.idexpedientemodificado, m.nmodificado, m.descripcion]),
    );
    expect(modificados.every((m) => /^\d{4}-\d{2}-\d{2}$/.test(m.firma ?? ""))).toBe(true);
  });

  it("un expediente sin hijas devuelve listas vacías", async () => {
    const { rows } = await sql<{ id: number }>`
      SELECT e.idexpediente AS id FROM expedientes_legacy.tbexpedientes e
      WHERE NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedienteshitos h WHERE h.idexpediente = e.idexpediente)
        AND NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesmodificados m WHERE m.idexpediente = e.idexpediente)
      ORDER BY e.idexpediente LIMIT 1`.execute(bd.db);
    const f = await ficha(rows[0]?.id);
    expect(f.hitos).toEqual([]);
    expect(f.modificados).toEqual([]);
  });
});

describe("GET /api/expedientes/:id: suplantación", () => {
  it("quien ve como otra persona obtiene lo mismo y queda auditado", async () => {
    const admin1 = await sesionDe(app, ADMIN1);
    const sujeto = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id;
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin1,
      payload: { sujetoId: sujeto, motivo: "Incidencia: revisar su ficha", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const propia = await ficha();
    const vista = await ficha(id, admin1);
    expect(vista).toEqual(propia);
    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .selectAll()
      .where("metodo", "=", "GET")
      .execute();
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      ruta: `/api/expedientes/${id}`,
      resultado: 200,
      sujeto_id: sujeto,
    });
  });
});

describe("GET /api/expedientes/:id: ids para la edición", () => {
  const COLUMNAS = [
    "idgradoclasificacion",
    "idorganocontratacion",
    "idejercito",
    "idoficinaprograma",
    "idresponsablecalidad",
    "idresponsableseguridad",
    "agedysaplica",
    "agedysgenerico",
    "postagedo",
    "aplicaestado",
    "garantiameses",
    "ordinal",
  ] as const;

  it("trae los ids de los combos y los valores crudos de la cabecera, como están en la base", async () => {
    const { rows } = await sql<{ id: number }>`
      SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
      WHERE idgradoclasificacion IS NOT NULL AND idorganocontratacion IS NOT NULL
        AND idejercito IS NOT NULL AND idoficinaprograma IS NOT NULL
        AND idresponsablecalidad IS NOT NULL AND idresponsableseguridad IS NOT NULL
        AND agedysaplica IS NOT NULL AND agedysgenerico IS NOT NULL AND postagedo IS NOT NULL
        AND aplicaestado IS NOT NULL AND garantiameses IS NOT NULL
      ORDER BY idexpediente LIMIT 1`.execute(bd.db);
    const completo = rows[0]?.id;
    if (!completo) throw new Error("la semilla no tiene un expediente con todos los ids");
    const fila = (
      await sql<Record<string, unknown>>`
        SELECT to_jsonb(e) AS fila FROM expedientes_legacy.tbexpedientes e
        WHERE idexpediente = ${completo}`.execute(bd.db)
    ).rows[0]?.fila as Record<string, string | number | null>;
    const { edicion } = await ficha(completo);
    expect(edicion).toEqual(Object.fromEntries(COLUMNAS.map((c) => [c, fila[c]])));
    for (const c of COLUMNAS) expect(edicion[c], c).not.toBeNull();
  });

  it("un dato sin valor sale como null", async () => {
    const antes = await legacy();
    try {
      await sql`
        UPDATE expedientes_legacy.tbexpedientes
        SET idejercito = NULL, idresponsablecalidad = NULL, agedysgenerico = NULL,
            garantiameses = NULL, ordinal = NULL
        WHERE idexpediente = ${id}`.execute(bd.db);
      const { edicion } = await ficha();
      expect(edicion).toMatchObject({
        idejercito: null,
        idresponsablecalidad: null,
        agedysgenerico: null,
        garantiameses: null,
        ordinal: null,
      });
    } finally {
      await sql`
        UPDATE expedientes_legacy.tbexpedientes
        SET idejercito = ${antes.idejercito}, idresponsablecalidad = ${antes.idresponsablecalidad},
            agedysgenerico = ${antes.agedysgenerico}, garantiameses = ${antes.garantiameses},
            ordinal = ${antes.ordinal}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  });

  it("no cambia los campos que ya devolvía la ficha", async () => {
    const { edicion: _edicion, ...resto } = await ficha();
    expect(Object.keys(resto)).toEqual([
      "id",
      "codigo",
      "titulo",
      "estado",
      "tipo",
      "general",
      "fechas",
      "entidades",
      "suministradores",
      "hitos",
      "modificados",
    ]);
    expect(resto.general.map((c) => c.clave)).toContain("aplicaestado");
  });
});
