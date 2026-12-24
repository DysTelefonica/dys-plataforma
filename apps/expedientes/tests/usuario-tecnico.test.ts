import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { ajustarIdentidades } from "../src/server/identidades.js";
import { createLogger } from "../src/server/logging/index.js";
import { CLAVE_BLOQUEO_USUARIO_TECNICO } from "../src/server/usuario-tecnico.js";
import {
  MENSAJES_USUARIO_TECNICO as M,
  preguntaCorreoExistente,
} from "../src/shared/usuario-tecnico.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  crearApp,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta de un usuario técnico desde la ficha (odd/tasks/exp-104.md S1-S4): `UsuarioRegistrado_Alta` del legacy
 * (`modUsuarioRegistradoHelper.bas:160-240, :419-534`) sobre `lanzadera_legacy.tbusuariosaplicaciones` y
 * `tbusuariosaplicacionespermisos`. El fixture (`sembrarLanzadera`) cubre cada regla con su caso feliz, sus tristes y
 * sus límites; cada prueba parte de él.
 */

const RUTA = "/api/usuarios-tecnicos";
const U = sql.table("lanzadera_legacy.tbusuariosaplicaciones");
const P = sql.table("lanzadera_legacy.tbusuariosaplicacionespermisos");

let bd: BdTemporal;
let app: FastifyInstance;
let ahora = new Date("2026-12-21T09:30:20Z");
let tramitadora: { cookie: string };
let tramitadoraId = 0;
let tramitadoraNombre = "";

/** Correos del fixture (los que muestran un caso de la regla de «existente»). */
const P0001 = "prueba.p0001@telefonica.com"; // activa, sin fila de permisos
const P0002 = "prueba.p0002@telefonica.com"; // activa, con fila de permisos sin técnico y con otras banderas
const P0003 = "prueba.p0003@telefonica.com"; // activa, ya es técnica
const P0004 = "prueba.p0004@telefonica.com"; // activa, técnico NULL
const P0005 = "prueba.p0005@telefonica.com"; // de baja
const P0006_GUARDADO = "Prueba.P0006@Telefonica.com"; // guardado con mayúsculas

async function sembrarLanzadera() {
  await sql`TRUNCATE lanzadera_legacy.tbusuariosaplicacionespermisos,
    lanzadera_legacy.tbusuariosaplicaciones RESTART IDENTITY`.execute(bd.db);
  await sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion <> 19`.execute(bd.db);
  await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion) VALUES (20)`.execute(bd.db);
  // Filas con ids explícitos (como las cargadas del legacy): después se realinea la identidad.
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
    (id, correousuario, nombre, usuariored, matricula, fechaalta, activado, esadministrador, telefono, observaciones, fechabaja)
    VALUES
    (1, ${P0001}, 'Prueba 0001 Uat', 'prueba.p0001', 'M-0001', '2025-01-10 08:00:00', -1, 'No', '600000001', 'Fixture ana', NULL),
    (2, ${P0002}, 'Prueba 0002 Uat', 'prueba.p0002', 'M-0002', '2025-01-11 08:00:00', -1, 'Sí', '600000002', NULL, NULL),
    (3, ${P0003}, 'Prueba 0003 Uat', 'prueba.p0003', 'M-0003', '2025-01-12 08:00:00', -1, 'No', NULL, NULL, NULL),
    (4, ${P0004}, 'Prueba 0004 Uat', 'prueba.p0004', 'M-0004', '2025-01-13 08:00:00', -1, 'No', NULL, NULL, NULL),
    (5, ${P0005}, 'Prueba 0005 Uat', 'prueba.p0005', 'M-0005', '2025-01-14 08:00:00', 0, 'No', NULL, NULL, '2026-01-15 09:00:00'),
    (6, ${P0006_GUARDADO}, 'Prueba 0006 Uat', 'prueba.p0006', 'M-0006', '2025-01-15 08:00:00', -1, 'No', NULL, NULL, NULL),
    (7, 'prueba.p0007@telefonica.com', 'Numerador Uno Uat', 'T-AUT-012', 'T-AUT-007', NULL, -1, 'No', NULL, NULL, NULL),
    (8, 'prueba.p0008@telefonica.com', 'Numerador Baja Uat', 'T-AUT-ABC', 'T-AUT-020', NULL, 0, 'No', NULL, NULL, '2026-02-01 09:00:00'),
    (9, 'prueba.p0009@telefonica.com', 'Ruido Uno Uat', 'XT-AUT-099', 'T-AUT-12X', NULL, -1, 'No', NULL, NULL, NULL),
    (10, 'prueba.p0010@telefonica.com', 'Ruido Dos Uat', 'T-AUT-', 'T-AUT-9999999999', NULL, -1, 'No', NULL, NULL, NULL),
    (11, 'prueba.p0011@telefonica.com', 'Ruido Tres Uat', NULL, NULL, NULL, -1, 'No', NULL, NULL, NULL)`.execute(
    bd.db,
  );
  await ajustarIdentidades(bd.db, "lanzadera_legacy");
  await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
    (correousuario, idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
     esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos)
    VALUES
    (${P0003}, 19, 'No', 'No', 'No', 'No', 'Sí', 'No', 'No'),
    (${P0002}, 19, 'Sí', 'Sí', 'No', 'Sí', 'No', 'Sí', 'Sí'),
    (${P0002}, 20, 'No', 'No', 'No', 'No', 'No', 'No', 'No'),
    (${P0004}, 19, 'No', 'No', 'No', 'No', NULL, 'No', 'No')`.execute(bd.db);
}

const instantanea = async () => ({
  usuarios: (await sql`SELECT * FROM ${U} ORDER BY id`.execute(bd.db)).rows,
  permisos: (await sql`SELECT * FROM ${P} ORDER BY correousuario, idaplicacion`.execute(bd.db))
    .rows,
  altas: Number(
    (
      await sql<{ n: string }>`SELECT count(*) AS n FROM expedientes.auditoria
        WHERE detalle ? 'operacion'`.execute(bd.db)
    ).rows[0]?.n,
  ),
});

const alta = (cuerpo: unknown, headers: Record<string, string> = tramitadora, url = RUTA) =>
  app.inject({ method: "POST", url, headers, payload: cuerpo as object });
const existente = (correo: string, headers: Record<string, string> = tramitadora) =>
  app.inject({
    method: "GET",
    url: `${RUTA}/existente?correo=${encodeURIComponent(correo)}`,
    headers,
  });

/** Rechazo: estado y mensaje exactos, y ninguna de las dos tablas (ni la auditoría de altas) cambia. */
async function rechazado(
  cuerpo: unknown,
  estado: number,
  mensaje: string | RegExp,
  headers: Record<string, string> = tramitadora,
) {
  const antes = await instantanea();
  const res = await alta(cuerpo, headers);
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toEqual(antes);
  return res;
}

const fila = async (correo: string) =>
  (
    await sql<
      Record<string, unknown>
    >`SELECT *, to_char(fechaalta, 'YYYY-MM-DD HH24:MI:SS') AS alta_txt
      FROM ${U} WHERE correousuario = ${correo}`.execute(bd.db)
  ).rows[0];
const permisos = async (correo: string) =>
  (
    await sql<Record<string, unknown>>`SELECT * FROM ${P} WHERE correousuario = ${correo}
      ORDER BY idaplicacion`.execute(bd.db)
  ).rows;

beforeAll(async () => {
  bd = await crearBd();
  app = await crearApp(bd, { ahora: () => ahora });
  const tramitadora1 = await bd.db
    .selectFrom("expedientes.usuarios")
    .select(["id", "nombre"])
    .where("email", "=", TRAMITADORA)
    .executeTakeFirstOrThrow();
  tramitadoraId = tramitadora1.id;
  tramitadoraNombre = tramitadora1.nombre;
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  await sembrarLanzadera();
  ahora = new Date("2026-12-21T09:30:20Z");
  tramitadora = await sesionDe(app, TRAMITADORA);
});

describe("alta de un usuario nuevo", () => {
  it("un 23505 que no es del correo (id de identidad repetido) da 500 y no escribe nada", async () => {
    await sql`SELECT setval('lanzadera_legacy.tbusuariosaplicaciones_id_seq', 1)`.execute(bd.db);
    const antes = await instantanea();
    const r = await alta({
      nombre: "Choque Id Uat",
      correo: "prueba.p0012@telefonica.com",
      matricula: "cid",
    });
    expect(r.statusCode, r.body).toBe(500);
    expect(await instantanea()).toEqual(antes);
  });

  it("si falla el permiso tras insertar el usuario, se deshace todo (usuario y auditoría)", async () => {
    await sql`ALTER TABLE ${P} ADD CONSTRAINT ckprobe CHECK (esusuariotecnico <> 'Sí') NOT VALID`.execute(
      bd.db,
    );
    try {
      const antes = await instantanea();
      const r = await alta({
        nombre: "Fallo Uat",
        correo: "prueba-p0013@telefonica.com",
        matricula: "fal",
      });
      expect(r.statusCode, r.body).toBe(500);
      expect(await instantanea()).toEqual(antes);
    } finally {
      await sql`ALTER TABLE ${P} DROP CONSTRAINT ckprobe`.execute(bd.db);
    }
  });

  it("escribe el usuario y su permiso técnico como el Access, y deja la auditoría con la IP", async () => {
    const res = await alta({
      nombre: "  Nuevo Técnico Uat  ",
      correo: "  Prueba.P0014@Telefonica.COM ",
      matricula: " tec.nuevo ",
    });
    expect(res.statusCode, res.body).toBe(201);
    const id = res.json().id as number;
    expect(res.json()).toEqual({ id, creado: true, matriculaAsignada: null });

    const u = await fila("prueba.p0014@telefonica.com");
    expect(u).toMatchObject({
      id: 12,
      correousuario: "prueba.p0014@telefonica.com",
      nombre: "Nuevo Técnico Uat",
      usuariored: "tec.nuevo",
      matricula: "tec.nuevo",
      alta_txt: "2026-12-21 10:30:20", // hora de Madrid (invierno, UTC+1)
      activado: -1,
      esadministrador: "No",
      usuarioimborrable: 0,
      passwordnuncacaduca: 0,
      mantenerlanzaderaabierta: 0,
      tienequecambiarlacontrasenia: 0,
      permisosasignados: 0,
      paratareasprogramadas: 0,
      observaciones: `Usuario dado de alta desde Expedientes por ${tramitadoraNombre}`,
      password: null,
      telefono: null,
      movil: null,
      fechabaja: null,
      fechaproximocambiocontrasenia: null,
      fechaultimaconexion: null,
      passincialplana: null,
      usuariossid: null,
      jefedelusuario: null,
      permisopruebas: null,
      fechabloqueo: null,
    });
    expect(id).toBe(12);
    expect(await permisos("prueba.p0014@telefonica.com")).toEqual([
      {
        correousuario: "prueba.p0014@telefonica.com",
        idaplicacion: 19,
        esusuarioadministrador: "No",
        esusuariocalidad: "No",
        esusuarioeconomia: "No",
        esusuariosecretaria: "No",
        esusuariotecnico: "Sí",
        esusuariosinacceso: "No",
        esusuariocalidadavisos: "No",
      },
    ]);

    const auditoria = await sql<{
      actor_id: number;
      sujeto_id: number | null;
      suplantacion_id: number | null;
      metodo: string;
      ruta: string;
      ip: string;
      resultado: number;
      detalle: Record<string, unknown>;
    }>`SELECT * FROM expedientes.auditoria WHERE detalle ? 'operacion'`.execute(bd.db);
    expect(auditoria.rows).toHaveLength(1);
    expect(auditoria.rows[0]).toMatchObject({
      actor_id: tramitadoraId,
      sujeto_id: null,
      suplantacion_id: null,
      metodo: "POST",
      ruta: RUTA,
      ip: "127.0.0.1",
      resultado: 201,
      detalle: { operacion: "alta_usuario_tecnico", resultado: "alta", idUsuario: id },
    });
  });

  it("fechaalta es la hora de Madrid también en verano y al cruzar la medianoche", async () => {
    ahora = new Date("2026-07-01T10:30:15Z");
    expect(
      (
        await alta({
          nombre: "Verano Uat",
          correo: "prueba-p0015@telefonica.com",
          matricula: "ver",
        })
      ).statusCode,
    ).toBe(201);
    expect((await fila("prueba-p0015@telefonica.com"))?.alta_txt).toBe("2026-07-01 12:30:15");
    ahora = new Date("2026-12-21T23:30:20Z");
    tramitadora = await sesionDe(app, TRAMITADORA); // la sesión anterior es de otra hora
    expect(
      (await alta({ nombre: "Noche Uat", correo: "prueba-p0016@telefonica.com", matricula: "noc" }))
        .statusCode,
    ).toBe(201);
    expect((await fila("prueba-p0016@telefonica.com"))?.alta_txt).toBe("2026-12-22 00:30:20");
  });

  it("sin matrícula asigna T-AUT-NNN (máximo de matrícula y usuario de red, también de baja, ignorando lo que no encaja) y lo avisa", async () => {
    const res = await alta({ nombre: "Auto Uno Uat", correo: "prueba.p0017@telefonica.com" });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ creado: true, matriculaAsignada: "T-AUT-021" });
    expect(await fila("prueba.p0017@telefonica.com")).toMatchObject({
      matricula: "T-AUT-021",
      usuariored: "T-AUT-021",
    });
    // La matrícula en blanco o solo con espacios también cuenta como vacía; el siguiente es el 022.
    const dos = await alta({
      nombre: "Auto Dos Uat",
      correo: "prueba.p0018@telefonica.com",
      matricula: "   ",
    });
    expect(dos.json().matriculaAsignada).toBe("T-AUT-022");
  });

  it("T-AUT: empieza en 001 sin valores que encajen, y pasa de 999 a 1000 sin perder dígitos", async () => {
    await sql`UPDATE ${U} SET matricula = 'M-' || id, usuariored = 'u' || id`.execute(bd.db);
    const uno = await alta({ nombre: "Primero Uat", correo: "prueba-p0019@telefonica.com" });
    expect(uno.json().matriculaAsignada).toBe("T-AUT-001");
    await sql`UPDATE ${U} SET matricula = 'T-AUT-999' WHERE id = 1`.execute(bd.db);
    const mil = await alta({ nombre: "Mil Uat", correo: "prueba-p0020@telefonica.com" });
    expect(mil.json().matriculaAsignada).toBe("T-AUT-1000");
  });

  it("T-AUT cuenta el usuario de red y no distingue mayúsculas (Jet: Like y UCase)", async () => {
    await sql`UPDATE ${U} SET matricula = 'M-' || id, usuariored = 'u' || id`.execute(bd.db);
    await sql`UPDATE ${U} SET usuariored = 't-aut-0040' WHERE id = 3`.execute(bd.db);
    const res = await alta({ nombre: "Caja Uat", correo: "prueba-p0021@telefonica.com" });
    expect(res.json().matriculaAsignada).toBe("T-AUT-041");
  });

  it("dos altas a la vez sin matrícula reciben matrículas distintas (bloqueo consultivo fijo)", async () => {
    const [a, b] = await Promise.all([
      alta({ nombre: "Paralelo Uno Uat", correo: "prueba.p0022@telefonica.com" }),
      alta({ nombre: "Paralelo Dos Uat", correo: "prueba.p0023@telefonica.com" }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect([a.json().matriculaAsignada, b.json().matriculaAsignada].sort()).toEqual([
      "T-AUT-021",
      "T-AUT-022",
    ]);
  });

  it("el alta espera al bloqueo consultivo fijo: con otra transacción que lo tiene no escribe hasta que lo suelta", async () => {
    const otra = await bd.db.startTransaction().execute();
    await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_USUARIO_TECNICO}))`.execute(
      otra,
    );
    let terminada = false;
    const peticion = alta({ nombre: "Espera Uat", correo: "prueba-p0024@telefonica.com" }).then(
      (r) => {
        terminada = true;
        return r;
      },
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(terminada).toBe(false);
    expect(await fila("prueba-p0024@telefonica.com")).toBeUndefined();
    await otra.commit().execute();
    const res = await peticion;
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json().matriculaAsignada).toBe("T-AUT-021");
  });

  it("dos altas a la vez del mismo correo: una crea y la otra solo da el permiso al ya existente", async () => {
    const cuerpo = {
      nombre: "Gemelo Uat",
      correo: "prueba-p0025@telefonica.com",
      matricula: "gem",
    };
    const [a, b] = await Promise.all([alta(cuerpo), alta(cuerpo)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect([a.json().creado, b.json().creado].sort()).toEqual([false, true]);
    expect(a.json().id).toBe(b.json().id);
    expect(await permisos("prueba-p0025@telefonica.com")).toHaveLength(1);
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${U}
      WHERE correousuario = 'prueba-p0025@telefonica.com'`.execute(bd.db);
    expect(rows[0]?.n).toBe(1);
  });

  it("un choque con el alta de otra aplicación en el mismo instante (23505 por correo) responde 409 con la pregunta del usuario existente, no un 500", async () => {
    // La otra aplicación no toma el bloqueo consultivo: inserta y confirma mientras nuestro INSERT espera el índice.
    const externa = await bd.db.startTransaction().execute();
    await sql`INSERT INTO ${U} (correousuario, nombre, usuariored, matricula, activado)
      VALUES ('prueba-p0026@telefonica.com', 'Carrera Externa Uat', 'carrera.ext', 'CE-1', -1)`.execute(
      externa,
    );
    const antes = await instantanea();
    const peticion = alta({
      nombre: "Carrera Web Uat",
      correo: "prueba-p0026@telefonica.com",
      matricula: "carrera.web",
    });
    for (let i = 0; i < 100; i++) {
      const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE wait_event_type = 'Lock' AND datname = current_database()
          AND query ILIKE '%INSERT INTO "lanzadera_legacy"."tbusuariosaplicaciones"%'`.execute(
        bd.db,
      );
      if ((rows[0]?.n ?? 0) > 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await externa.commit().execute();
    const res = await peticion;
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({
      error: preguntaCorreoExistente("Carrera Externa Uat", "carrera.ext"),
      existente: { nombre: "Carrera Externa Uat", usuarioRed: "carrera.ext" },
    });
    // Solo queda lo de la otra aplicación: ni permiso ni fila nuestra, ni auditoría de alta.
    const despues = await instantanea();
    expect(despues.permisos).toEqual(antes.permisos);
    expect(despues.altas).toBe(antes.altas);
    expect(despues.usuarios).toHaveLength(antes.usuarios.length + 1);
    // Confirmada la pregunta, el mismo envío da el permiso al usuario existente.
    const confirmada = await alta({
      nombre: "Carrera Web Uat",
      correo: "prueba-p0026@telefonica.com",
    });
    expect(confirmada.statusCode, confirmada.body).toBe(200);
    expect(confirmada.json().creado).toBe(false);
    expect((await permisos("prueba-p0026@telefonica.com"))[0]).toMatchObject({
      idaplicacion: 19,
      esusuariotecnico: "Sí",
    });
  });
});

describe("el correo ya existe", () => {
  it("pregunta: el correo se busca sin distinguir mayúsculas ni espacios y también salen los de baja", async () => {
    const libre = await existente("prueba-p0027@telefonica.com");
    expect(libre.statusCode).toBe(200);
    expect(libre.json()).toEqual({ existente: null });
    const ana = await existente("  PRUEBA.P0001@Telefonica.com ");
    expect(ana.json()).toEqual({
      existente: { nombre: "Prueba 0001 Uat", usuarioRed: "prueba.p0001" },
    });
    expect((await existente("PRUEBA.p0006@telefonica.com")).json().existente?.nombre).toBe(
      "Prueba 0006 Uat",
    );
    expect((await existente(P0005)).json().existente?.nombre).toBe("Prueba 0005 Uat");
    expect((await existente("")).json()).toEqual({ existente: null });
    // La pregunta es la del legacy.
    expect(preguntaCorreoExistente("Prueba 0001 Uat", "prueba.p0001")).toBe(
      "El correo ya pertenece a Prueba 0001 Uat (prueba.p0001). ¿Darle el permiso de técnico?",
    );
  });

  it("activo sin fila de permisos: crea solo el permiso técnico y no toca su fila de usuario ni usa lo que se envía", async () => {
    const antes = await instantanea();
    // El nombre y la matrícula enviados chocan con otras personas: en este camino no se comprueban.
    const res = await alta({
      nombre: "Prueba 0002 Uat",
      correo: "PRUEBA.p0001@telefonica.com",
      matricula: "M-0002",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: 1, creado: false, matriculaAsignada: null });
    const despues = await instantanea();
    expect(despues.usuarios).toEqual(antes.usuarios);
    expect(await permisos(P0001)).toEqual([
      {
        correousuario: P0001,
        idaplicacion: 19,
        esusuarioadministrador: "No",
        esusuariocalidad: "No",
        esusuarioeconomia: "No",
        esusuariosecretaria: "No",
        esusuariotecnico: "Sí",
        esusuariosinacceso: "No",
        esusuariocalidadavisos: "No",
      },
    ]);
    expect(despues.permisos).toHaveLength(antes.permisos.length + 1);
    expect(despues.altas).toBe(antes.altas + 1);
  });

  it("con fila de permisos sin técnico: solo cambia esusuariotecnico a «Sí»; las demás banderas y la otra aplicación quedan igual", async () => {
    const antes = await permisos(P0002);
    const res = await alta({ nombre: "Quien sea", correo: P0002 });
    expect(res.statusCode, res.body).toBe(200);
    const despues = await permisos(P0002);
    expect(despues).toEqual([
      {
        correousuario: P0002,
        idaplicacion: 19,
        esusuarioadministrador: "Sí",
        esusuariocalidad: "Sí",
        esusuarioeconomia: "No",
        esusuariosecretaria: "Sí",
        esusuariotecnico: "Sí",
        esusuariosinacceso: "Sí",
        esusuariocalidadavisos: "Sí",
      },
      antes[1], // aplicación 20: intacta (esusuariotecnico «No»)
    ]);
    expect(antes[0]?.esusuariotecnico).toBe("No");
    expect(antes[1]?.esusuariotecnico).toBe("No");
  });

  it("con esusuariotecnico NULL también lo pone a «Sí» y deja el resto", async () => {
    const res = await alta({ nombre: "Quien sea", correo: P0004 });
    expect(res.statusCode, res.body).toBe(200);
    expect(await permisos(P0004)).toEqual([
      expect.objectContaining({
        idaplicacion: 19,
        esusuariotecnico: "Sí",
        esusuariosinacceso: "No",
      }),
    ]);
  });

  it("ya con el permiso: responde 200 sin escribir nada (la fila ni se actualiza)", async () => {
    const xmin = async () =>
      (
        await sql<{ x: string }>`SELECT xmin::text AS x FROM ${P}
          WHERE correousuario = ${P0003}`.execute(bd.db)
      ).rows[0]?.x;
    const antes = await instantanea();
    const xminAntes = await xmin();
    const res = await alta({ nombre: "Quien sea", correo: P0003 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: 3, creado: false, matriculaAsignada: null });
    const despues = await instantanea();
    expect(despues.usuarios).toEqual(antes.usuarios);
    expect(despues.permisos).toEqual(antes.permisos);
    expect(await xmin()).toBe(xminAntes);
  });

  it("guardado con mayúsculas: el permiso se escribe con el correo guardado y no se crea otro usuario", async () => {
    const antes = await instantanea();
    const res = await alta({ nombre: "Quien sea", correo: "  prueba.P0006@telefonica.com" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().id).toBe(6);
    expect(await permisos(P0006_GUARDADO)).toEqual([
      expect.objectContaining({ correousuario: P0006_GUARDADO, esusuariotecnico: "Sí" }),
    ]);
    const despues = await instantanea();
    expect(despues.usuarios).toEqual(antes.usuarios);
    expect(despues.permisos).toHaveLength(antes.permisos.length + 1);
  });

  it("de baja: se rechaza con el mensaje de la Lanzadera y no se escribe nada", async () => {
    await rechazado({ nombre: "Quien sea", correo: P0005 }, 409, M.deBaja);
    expect(M.deBaja).toBe(
      "El usuario está de baja en la Lanzadera; pida al administrador que lo reactive",
    );
    expect(await permisos(P0005)).toEqual([]);
  });
});

describe("validación (en el orden del helper)", () => {
  const ok = { nombre: "Valido Uat", correo: "prueba-p0028@telefonica.com", matricula: "val" };

  it("falta el nombre (solo espacios cuenta como vacío) y va antes que el correo", async () => {
    await rechazado({ ...ok, nombre: "   " }, 400, "Ha de indicar el nombre");
    await rechazado({ nombre: "", correo: "" }, 400, "Ha de indicar el nombre");
  });

  it("falta el correo", async () => {
    await rechazado({ ...ok, correo: "  " }, 400, "Ha de indicar el correo");
  });

  it.each([
    ["sin arroba", "sin.arroba"],
    ["otro dominio", "x@otro.example"],
    ["subdominio", "prueba@mail.telefonica.com"],
    ["con espacio", "a prueba-p0029@telefonica.com"],
    ["dos arrobas", "a@prueba-p0029@telefonica.com"],
    ["parte local vacía", "@telefonica.com"],
    ["dominio con sufijo", "prueba-p0030@telefonica.com.es"],
  ])("formato del correo no válido: %s", async (_caso, correo) => {
    await rechazado({ ...ok, correo }, 400, "Ha de indicar el correo con formato válido");
  });

  it("el formato valida sin distinguir mayúsculas y no exige punto antes de la arroba", async () => {
    const res = await alta({ ...ok, correo: "Prueba-P0031@TELEFONICA.COM" });
    expect(res.statusCode, res.body).toBe(201);
    expect((await fila("prueba-p0031@telefonica.com"))?.correousuario).toBe(
      "prueba-p0031@telefonica.com",
    );
  });

  it("los textos no pueden pasar del tope de varchar(255)", async () => {
    await rechazado({ ...ok, nombre: "n".repeat(256) }, 400, M.nombreLargo);
    await rechazado({ ...ok, matricula: "m".repeat(256) }, 400, M.matriculaLarga);
    await rechazado({ ...ok, correo: `${"c".repeat(241)}@telefonica.com` }, 400, M.correoLargo);
    expect((await alta({ ...ok, nombre: "ñ".repeat(255) })).statusCode).toBe(201);
  });

  it("un cuerpo que no es el esperado se rechaza sin escribir", async () => {
    const antes = await instantanea();
    for (const cuerpo of [{}, { nombre: 1, correo: "a" }, { ...ok, extra: true }, null]) {
      const res = await alta(cuerpo);
      expect(res.statusCode, JSON.stringify(cuerpo)).toBe(400);
    }
    expect(await instantanea()).toEqual(antes);
  });
});

describe("unicidad sobre todas las filas, en este orden", () => {
  const nuevo = { nombre: "Distinto Uat", correo: "prueba-p0032@telefonica.com", matricula: "dis" };

  it("nombre repetido (sin distinguir mayúsculas ni espacios de los extremos; también de una baja)", async () => {
    await rechazado({ ...nuevo, nombre: "  PRUEBA 0001 uat " }, 409, M.nombreRepetido);
    await rechazado({ ...nuevo, nombre: "Prueba 0005 Uat" }, 409, M.nombreRepetido);
    expect(M.nombreRepetido).toBe("Ya existe en la base de datos un nombre idéntico");
  });

  it("matrícula repetida (también la de una baja)", async () => {
    await rechazado({ ...nuevo, matricula: "m-0001" }, 409, M.matriculaRepetida);
    await rechazado({ ...nuevo, matricula: "M-0005" }, 409, M.matriculaRepetida);
    expect(M.matriculaRepetida).toBe("Ya existe en la base de datos una Matricula idéntica");
  });

  it("la matrícula se guarda también como usuario de red: choca con el usuario de red de otra persona", async () => {
    await rechazado({ ...nuevo, matricula: "prueba.p0001" }, 409, M.usuarioRedRepetido);
    await rechazado({ ...nuevo, matricula: "T-AUT-012" }, 409, M.usuarioRedRepetido);
    expect(M.usuarioRedRepetido).toBe("Ya existe en la base de datos un Usuario de Red idéntico");
  });

  it("si chocan varios a la vez gana el primero: nombre, luego matrícula, luego usuario de red", async () => {
    await rechazado(
      { nombre: "Prueba 0001 Uat", correo: nuevo.correo, matricula: "M-0001" },
      409,
      M.nombreRepetido,
    );
    await rechazado({ ...nuevo, matricula: "M-0001" }, 409, M.matriculaRepetida);
    await sql`UPDATE ${U} SET usuariored = 'M-0001', matricula = 'otra' WHERE id = 1`.execute(
      bd.db,
    );
    await rechazado({ ...nuevo, matricula: "M-0001" }, 409, M.usuarioRedRepetido);
  });

  it("la unicidad no se comprueba contra el correo existente: va después de «ya existe»", async () => {
    const res = await alta({ nombre: "Prueba 0001 Uat", correo: P0002, matricula: "M-0001" });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("quién puede", () => {
  const cuerpo = {
    nombre: "Prohibido Uat",
    correo: "prueba-p0033@telefonica.com",
    matricula: "pro",
  };

  it("una persona con permiso de técnico recibe 403 en el alta y en la pregunta, y no se escribe nada", async () => {
    const tecnico = await sesionDe(app, CONSULTA);
    await rechazado(cuerpo, 403, M.soloPerfil, tecnico);
    const q = await existente(P0001, tecnico);
    expect(q.statusCode).toBe(403);
    expect(q.json().error).toBe(M.soloPerfil);
  });

  it("sin sesión recibe 401 y no se escribe nada", async () => {
    await rechazado(cuerpo, 401, "Sesión no iniciada.", {});
    expect((await existente(P0001, {})).statusCode).toBe(401);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const admin = await sesionDe(app, ADMIN1);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: sujeto.id, motivo: "Revisar un alta", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers: admin,
        payload: { motivo: "Dar de alta a un técnico" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return admin;
  }

  it("«Ver como» una tramitadora: 403 de solo lectura y no se escribe nada", async () => {
    const admin = await suplantar("ver");
    await rechazado(cuerpo, 403, "Solo lectura: estás viendo como otra persona", admin);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y audita al actor y al sujeto con la IP", async () => {
    const admin = await suplantar("actuar");
    await rechazado(cuerpo, 428, /X-Confirmar-Actuar/, admin);
    const res = await alta(cuerpo, { ...admin, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(201);
    const admin1 = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", ADMIN1)
      .executeTakeFirstOrThrow();
    const filas = await sql<{
      actor_id: number;
      sujeto_id: number | null;
      resultado: number;
      ip: string;
      detalle: Record<string, unknown>;
    }>`SELECT actor_id, sujeto_id, resultado, ip, detalle FROM expedientes.auditoria
      WHERE detalle ? 'operacion'`.execute(bd.db);
    expect(filas.rows).toEqual([
      {
        actor_id: admin1.id,
        sujeto_id: tramitadoraId,
        resultado: 201,
        ip: "127.0.0.1",
        detalle: { operacion: "alta_usuario_tecnico", resultado: "alta", idUsuario: res.json().id },
      },
    ]);
    // Las observaciones llevan el nombre de quien es el sujeto (con cuya identidad se actúa).
    expect((await fila("prueba-p0033@telefonica.com"))?.observaciones).toBe(
      `Usuario dado de alta desde Expedientes por ${tramitadoraNombre}`,
    );
  });
});

describe("registro ECS (observabilidad-logging)", () => {
  it("cada alta y cada rechazo del helper dejan una auditoría de una línea, sin correo ni nombre en ninguna línea", async () => {
    const lineas: string[] = [];
    const sumidero = { write: (linea: string) => lineas.push(linea) };
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      level: "INFO",
      stdout: sumidero,
      stderr: sumidero,
    });
    const otra = await buildApp({
      commit: "test",
      db: bd.db,
      sessionSecret: SESSION_SECRET,
      ahora: () => ahora,
      logger,
    });
    try {
      const cookie = await sesionDe(otra, TRAMITADORA);
      const enviar = (cuerpo: object) =>
        otra.inject({ method: "POST", url: RUTA, headers: cookie, payload: cuerpo });
      const ok = await enviar({
        nombre: "Log Uat",
        correo: "prueba.p0034@telefonica.com",
        matricula: "log",
      });
      expect(ok.statusCode, ok.body).toBe(201);
      expect((await enviar({ nombre: "", correo: "prueba-p0030@telefonica.com" })).statusCode).toBe(
        400,
      );
      expect((await enviar({ nombre: "Otro", correo: P0005 })).statusCode).toBe(409);
      expect(
        (
          await otra.inject({
            method: "GET",
            url: `${RUTA}/existente?correo=${encodeURIComponent(P0001)}`,
            headers: cookie,
          })
        ).statusCode,
      ).toBe(200);
    } finally {
      await otra.close();
    }

    const eventos = lineas.map((linea) => {
      expect(linea.endsWith("\n")).toBe(true);
      expect(linea.slice(0, -1).includes("\n")).toBe(false);
      return JSON.parse(linea) as {
        event: { category: string; action: string; outcome: string };
        resource?: { type: string; id: string };
        details?: Record<string, unknown>;
      };
    });
    const auditorias = eventos
      .filter((e) => e.event.category === "audit" && e.event.action.startsWith("usuario_tecnico."))
      .map((e) => [e.event.action, e.event.outcome, e.resource?.type, e.details?.status_code]);
    expect(auditorias).toEqual([
      ["usuario_tecnico.alta", "success", "usuario_lanzadera", 201],
      ["usuario_tecnico.rejected", "failure", "usuario_lanzadera", 400],
      ["usuario_tecnico.rejected", "failure", "usuario_lanzadera", 409],
    ]);
    const todo = lineas.join("");
    for (const dato of ["log.uat@", "Log Uat", P0005, P0001, "@telefonica.com"]) {
      expect(todo, dato).not.toContain(dato);
    }
  });
});
