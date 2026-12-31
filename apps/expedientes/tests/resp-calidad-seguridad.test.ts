import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { cargarFamiliaE2E } from "../src/server/e2e-json/index.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { ID_LANZADERA_BASE, PERSONAS, sembrar } from "../src/server/seed-datos.js";
import { CUERPO_VACIO } from "../src/shared/alta.js";
import type { Ficha } from "../src/shared/ficha.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

const EXP = 8101;
const EXP_DERIVADO_BASE = 8102;
const U1 = 81001;
const U2 = 81002;
const U3 = 81003;
const U_INEXISTENTE = 89999;

const AHORA = () => new Date("2026-12-14T10:00:00Z");

describe("migración 0022: réplica de tbexpedientesrespcalidad y tbexpedientesrespseguridad", () => {
  it("crea ambas tablas con columnas, CHECK (0, -1), UNIQUE, identity PK, FK CASCADE y FK a Lanzadera", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0021_replica_retirar_fk_copias")).error).toBeUndefined();
      const subida = await migrator.migrateTo("0022_replica_resp_calidad_seguridad");
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toContain(
        "0022_replica_resp_calidad_seguridad",
      );

      for (const [tabla, pk] of [
        ["tbexpedientesrespcalidad", "idexpedienterespcalidad"],
        ["tbexpedientesrespseguridad", "idexpedienterespseguridad"],
      ] as const) {
        const cols = (
          await sql<{
            column_name: string;
            data_type: string;
            is_nullable: string;
            is_identity: string;
            identity_generation: string | null;
          }>`
            SELECT column_name, data_type, is_nullable, is_identity, identity_generation
            FROM information_schema.columns
            WHERE table_schema = 'expedientes_legacy' AND table_name = ${tabla}
            ORDER BY ordinal_position`.execute(bd.db)
        ).rows;
        expect(cols).toEqual([
          {
            column_name: pk,
            data_type: "integer",
            is_nullable: "NO",
            is_identity: "YES",
            identity_generation: "BY DEFAULT",
          },
          {
            column_name: "idexpediente",
            data_type: "integer",
            is_nullable: "NO",
            is_identity: "NO",
            identity_generation: null,
          },
          {
            column_name: "idusuario",
            data_type: "integer",
            is_nullable: "NO",
            is_identity: "NO",
            identity_generation: null,
          },
          {
            column_name: "esprincipal",
            data_type: "smallint",
            is_nullable: "NO",
            is_identity: "NO",
            identity_generation: null,
          },
        ]);
      }

      // Insertar usuario en Lanzadera y expediente
      await sql`
        INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
        VALUES (1001, 'prueba1001@ejemplo.invalid', 'Persona Prueba01')`.execute(bd.db);
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo)
        VALUES (501, 'Exp DDL')`.execute(bd.db);

      for (const tabla of ["tbexpedientesrespcalidad", "tbexpedientesrespseguridad"] as const) {
        const fq = `expedientes_legacy.${tabla}`;
        // CHECK (esprincipal IN (0, -1)): rechaza 1 y NULL
        await expect(
          sql`INSERT INTO ${sql.table(fq)} (idexpediente, idusuario, esprincipal)
              VALUES (501, 1001, 1)`.execute(bd.db),
        ).rejects.toMatchObject({ code: "23514" });

        // FK a lanzadera_legacy.tbusuariosaplicaciones(id): rechaza usuario inexistente
        await expect(
          sql`INSERT INTO ${sql.table(fq)} (idexpediente, idusuario, esprincipal)
              VALUES (501, 99999, -1)`.execute(bd.db),
        ).rejects.toMatchObject({ code: "23503" });

        // Inserción válida con identity PK automática y esprincipal = -1
        await sql`INSERT INTO ${sql.table(fq)} (idexpediente, idusuario, esprincipal)
          VALUES (501, 1001, -1)`.execute(bd.db);

        // UNIQUE (idexpediente, idusuario)
        await expect(
          sql`INSERT INTO ${sql.table(fq)} (idexpediente, idusuario, esprincipal)
              VALUES (501, 1001, 0)`.execute(bd.db),
        ).rejects.toMatchObject({ code: "23505" });
      }

      // ON DELETE CASCADE desde tbexpedientes
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = 501`.execute(
        bd.db,
      );
      for (const tabla of ["tbexpedientesrespcalidad", "tbexpedientesrespseguridad"] as const) {
        const n = (
          await sql<{
            n: string;
          }>`SELECT count(*) AS n FROM ${sql.table(`expedientes_legacy.${tabla}`)}`.execute(bd.db)
        ).rows[0]?.n;
        expect(Number(n)).toBe(0);
      }

      // down() retira ambas tablas y up() vuelve a crearlas
      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]?.migrationName).toBe("0022_replica_resp_calidad_seguridad");
      const restantes = (
        await sql<{ table_name: string }>`
          SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'expedientes_legacy'
            AND table_name IN ('tbexpedientesrespcalidad', 'tbexpedientesrespseguridad')`.execute(
          bd.db,
        )
      ).rows;
      expect(restantes).toEqual([]);
      expect((await migrator.migrateUp()).error).toBeUndefined();
    } finally {
      await bd.cerrar();
    }
  }, 120_000);
});

describe("responsables múltiples de Calidad y Seguridad (S7–S11, API, sync, búsqueda, ficha y exportación)", () => {
  let bd: BdTemporal;
  let app: FastifyInstance;
  let cookieTramitadora: { cookie: string };
  let cookieConsulta: { cookie: string };
  let cookieAdmin: { cookie: string };
  let avisosE2E: number[];

  beforeAll(async () => {
    bd = await crearBd();
    await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
    await sql`
      INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
      VALUES
        (${U1}, 'prueba01@ejemplo.invalid', 'Persona Prueba01'),
        (${U2}, 'prueba02@ejemplo.invalid', 'Persona Prueba02'),
        (${U3}, 'prueba03@ejemplo.invalid', 'Persona Prueba03')`.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
      VALUES
        (8101, ${U1}, 'Calidad'),
        (8102, ${U2}, 'Calidad'),
        (8103, ${U3}, 'Calidad'),
        (8104, ${U1}, 'Seguridad'),
        (8105, ${U2}, 'Seguridad'),
        (8106, ${U3}, 'Seguridad')`.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, codexp, codexplargo, nemotecnico, esexpediente, esam, eslote, esbasado,
         estado, ambito, postagedo, aplicaestado, agedysaplica, agedysgenerico, hpsaplica, pecal,
         contratistaprincipal, idresponsablecalidad, idresponsableseguridad, ordinale2e)
      VALUES
        (${EXP}, 'Expediente Prueba Multi', '26/8101', 'EXP-2026-8101', 'PM26-8101',
         'Sí', 'No', 'No', 'No', 'Oferta', 'DEFENSA', 'Sí', 'Sí', 'No', 'No', 'No', 'No',
         '', NULL, NULL, 8101),
        (${EXP_DERIVADO_BASE}, 'Expediente Prueba Sync', '26/8102', 'EXP-2026-8102', 'PS26-8102',
         'Sí', 'No', 'No', 'No', 'Oferta', 'DEFENSA', 'Sí', 'Sí', 'No', 'No', 'No', 'No',
         '', ${U1}, ${U1}, 8102)`.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientesrespcalidad (idexpediente, idusuario, esprincipal)
      VALUES (${EXP_DERIVADO_BASE}, ${U1}, -1)`.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientesrespseguridad (idexpediente, idusuario, esprincipal)
      VALUES (${EXP_DERIVADO_BASE}, ${U1}, -1)`.execute(bd.db);
  });

  afterAll(async () => {
    await bd.cerrar();
  });

  beforeEach(async () => {
    await limpiarEstado(bd.db);
    await sql`DELETE FROM expedientes_legacy.tbexpedientesrespcalidad WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`DELETE FROM expedientes_legacy.tbexpedientesrespseguridad WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET idresponsablecalidad = NULL, idresponsableseguridad = NULL
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    await sql`DELETE FROM expedientes_legacy.tbultimocambio WHERE idexpediente = ${EXP}`.execute(
      bd.db,
    );

    avisosE2E = [];
    app = await buildApp({
      commit: "test",
      db: bd.db,
      sessionSecret: SESSION_SECRET,
      ahora: AHORA,
      avisoCambioE2E: {
        avisar: async ({ expediente }) => {
          avisosE2E.push(expediente);
        },
      },
    });
    cookieTramitadora = await sesionDe(app, TRAMITADORA);
    cookieConsulta = await sesionDe(app, CONSULTA);
    cookieAdmin = await sesionDe(app, ADMIN1);
  });

  afterEach(async () => {
    await app.close();
  });

  const cabeceraResp = async (expId = EXP) =>
    (
      await sql<{ idresponsablecalidad: number | null; idresponsableseguridad: number | null }>`
        SELECT idresponsablecalidad, idresponsableseguridad
        FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${expId}`.execute(bd.db)
    ).rows[0] as { idresponsablecalidad: number | null; idresponsableseguridad: number | null };

  const filasTabla = async (tipo: "calidad" | "seguridad", expId = EXP) => {
    const tabla = tipo === "calidad" ? "tbexpedientesrespcalidad" : "tbexpedientesrespseguridad";
    const pk = tipo === "calidad" ? "idexpedienterespcalidad" : "idexpedienterespseguridad";
    return (
      await sql<{ id: number; idusuario: number; esprincipal: number }>`
        SELECT ${sql.id(pk)} AS id, idusuario, esprincipal
        FROM ${sql.table(`expedientes_legacy.${tabla}`)}
        WHERE idexpediente = ${expId}
        ORDER BY ${sql.id(pk)} ASC`.execute(bd.db)
    ).rows;
  };

  describe.each([
    ["calidad", "idresponsablecalidad"],
    ["seguridad", "idresponsableseguridad"],
  ] as const)("reglas S7–S11 y validaciones para %s", (tipo, colLegacy) => {
    const base = `/api/expedientes/${EXP}/entidades/${tipo}`;

    it("S7–S11: ciclo completo de alta, promoción, confirmación y baja sincronizando tbexpedientes", async () => {
      // S7: el primero entra automáticamente como principal (-1) aunque se pase esPrincipal: false
      const r1 = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U1, esPrincipal: false },
      });
      expect(r1.statusCode, r1.body).toBe(201);
      const id1 = (r1.json() as { id: number }).id;
      expect(await filasTabla(tipo)).toEqual([{ id: id1, idusuario: U1, esprincipal: -1 }]);
      expect((await cabeceraResp())[colLegacy]).toBe(U1);
      expect(avisosE2E).toContain(EXP);

      // Duplicado -> 409
      const dup = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U1, esPrincipal: false },
      });
      expect(dup.statusCode).toBe(409);
      expect(dup.json()).toEqual({
        error: `Ese usuario ya es responsable de ${tipo} de este expediente.`,
      });

      // S8: a partir del 2.º, omitir esPrincipal -> 400
      const sinFlag = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U2 },
      });
      expect(sinFlag.statusCode).toBe(400);
      expect(sinFlag.json()).toEqual({
        error: `Hay que indicar si el nuevo responsable de ${tipo} es principal o no.`,
      });

      // S9 en alta: intentar añadir U2 como principal sin confirmación -> 409 con requiereConfirmacion
      const sinConfirm = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U2, esPrincipal: true },
      });
      expect(sinConfirm.statusCode).toBe(409);
      expect(sinConfirm.json()).toEqual({
        error:
          "Ya hay un responsable principal: Persona Prueba01. ¿Quieres que este pase a ser el principal?",
        requiereConfirmacion: true,
        nombrePrincipalActual: "Persona Prueba01",
      });
      // Estado intacto tras rechazo
      expect(await filasTabla(tipo)).toEqual([{ id: id1, idusuario: U1, esprincipal: -1 }]);

      // Añadir U2 como secundario (esPrincipal: false) -> 201, U1 sigue principal
      const r2 = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U2, esPrincipal: false },
      });
      expect(r2.statusCode, r2.body).toBe(201);
      const id2 = (r2.json() as { id: number }).id;
      expect(await filasTabla(tipo)).toEqual([
        { id: id1, idusuario: U1, esprincipal: -1 },
        { id: id2, idusuario: U2, esprincipal: 0 },
      ]);
      expect((await cabeceraResp())[colLegacy]).toBe(U1);

      // S9 en alta con confirmación: añadir U3 como nuevo principal -> U1 pasa a 0, U3 pasa a -1
      const r3 = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U3, esPrincipal: true, confirmarCambioPrincipal: true },
      });
      expect(r3.statusCode, r3.body).toBe(201);
      const id3 = (r3.json() as { id: number }).id;
      expect(await filasTabla(tipo)).toEqual([
        { id: id1, idusuario: U1, esprincipal: 0 },
        { id: id2, idusuario: U2, esprincipal: 0 },
        { id: id3, idusuario: U3, esprincipal: -1 },
      ]);
      expect((await cabeceraResp())[colLegacy]).toBe(U3);

      // S9 en PATCH promover: promover U2 sin confirmación -> 409 con nombre de U3
      const promoSinConfirm = await app.inject({
        method: "PATCH",
        url: `${base}/${id2}/principal`,
        headers: cookieTramitadora,
        payload: {},
      });
      expect(promoSinConfirm.statusCode).toBe(409);
      expect(promoSinConfirm.json()).toEqual({
        error:
          "Ya hay un responsable principal: Persona Prueba03. ¿Quieres que este pase a ser el principal?",
        requiereConfirmacion: true,
        nombrePrincipalActual: "Persona Prueba03",
      });

      // S9 en PATCH promover con confirmación -> U2 pasa a -1, U3 pasa a 0, tbexpedientes = U2
      const promoOk = await app.inject({
        method: "PATCH",
        url: `${base}/${id2}/principal`,
        headers: cookieTramitadora,
        payload: { confirmarCambioPrincipal: true },
      });
      expect(promoOk.statusCode, promoOk.body).toBe(204);
      expect(await filasTabla(tipo)).toEqual([
        { id: id1, idusuario: U1, esprincipal: 0 },
        { id: id2, idusuario: U2, esprincipal: -1 },
        { id: id3, idusuario: U3, esprincipal: 0 },
      ]);
      expect((await cabeceraResp())[colLegacy]).toBe(U2);

      // S11: borrar el principal (U2) promociona al de menor PK (id1 -> U1) y actualiza tbexpedientes
      const delPrincipal = await app.inject({
        method: "DELETE",
        url: `${base}/${id2}`,
        headers: cookieTramitadora,
      });
      expect(delPrincipal.statusCode, delPrincipal.body).toBe(204);
      expect(await filasTabla(tipo)).toEqual([
        { id: id1, idusuario: U1, esprincipal: -1 },
        { id: id3, idusuario: U3, esprincipal: 0 },
      ]);
      expect((await cabeceraResp())[colLegacy]).toBe(U1);

      // Borrar el secundario (U3) mantiene a U1 como principal
      const delSec = await app.inject({
        method: "DELETE",
        url: `${base}/${id3}`,
        headers: cookieTramitadora,
      });
      expect(delSec.statusCode).toBe(204);
      expect(await filasTabla(tipo)).toEqual([{ id: id1, idusuario: U1, esprincipal: -1 }]);
      expect((await cabeceraResp())[colLegacy]).toBe(U1);

      // S11 + S10: borrar el último deja tbexpedientes en NULL
      const delUltimo = await app.inject({
        method: "DELETE",
        url: `${base}/${id1}`,
        headers: cookieTramitadora,
      });
      expect(delUltimo.statusCode).toBe(204);
      expect(await filasTabla(tipo)).toEqual([]);
      expect((await cabeceraResp())[colLegacy]).toBeNull();
    });

    it("rechaza usuario inexistente en Lanzadera y perfil Consulta (403)", async () => {
      const noExiste = await app.inject({
        method: "POST",
        url: base,
        headers: cookieTramitadora,
        payload: { idUsuario: U_INEXISTENTE },
      });
      expect([400, 409]).toContain(noExiste.statusCode);
      expect(noExiste.json()).toEqual({
        error: `El usuario indicado como responsable de ${tipo} no existe en la lista de usuarios.`,
      });

      const p403 = await app.inject({
        method: "POST",
        url: base,
        headers: cookieConsulta,
        payload: { idUsuario: U1 },
      });
      expect(p403.statusCode).toBe(403);

      const patch403 = await app.inject({
        method: "PATCH",
        url: `${base}/1/principal`,
        headers: cookieConsulta,
        payload: { confirmarCambioPrincipal: true },
      });
      expect(patch403.statusCode).toBe(403);

      const del403 = await app.inject({
        method: "DELETE",
        url: `${base}/1`,
        headers: cookieConsulta,
      });
      expect(del403.statusCode).toBe(403);
    });
  });

  it("sincroniza tbexpedientesrespcalidad y tbexpedientesrespseguridad desde alta.ts y registrar.ts", async () => {
    // Alta con calidad = U1 y seguridad = U2
    const altaRes = await app.inject({
      method: "POST",
      url: "/api/expedientes",
      headers: cookieTramitadora,
      payload: {
        ...CUERPO_VACIO,
        tipoAlta: "individual",
        idexpedientepadre: null,
        ambito: "DEFENSA",
        aplicaestado: "Sí",
        agedys: "no",
        hpsaplica: "No",
        codexp: "26/8199",
        codexplargo: "EXP-2026-8199",
        titulo: "Expediente Prueba Alta Sync",
        nemotecnico: "PAS26-8199",
        idresponsablecalidad: U1,
        idresponsableseguridad: U2,
      },
    });
    expect(altaRes.statusCode, altaRes.body).toBe(201);
    const nuevoId = (altaRes.json() as { id: number }).id;

    try {
      expect(await filasTabla("calidad", nuevoId)).toMatchObject([
        { idusuario: U1, esprincipal: -1 },
      ]);
      expect(await filasTabla("seguridad", nuevoId)).toMatchObject([
        { idusuario: U2, esprincipal: -1 },
      ]);

      // Registrar cambiando calidad a U3 y borrando seguridad (null)
      const regRes = await app.inject({
        method: "PUT",
        url: `/api/expedientes/${nuevoId}`,
        headers: cookieTramitadora,
        payload: {
          ...CUERPO_VACIO,
          ambito: "DEFENSA",
          aplicaestado: "Sí",
          agedys: "no",
          hpsaplica: "No",
          codexp: "26/8199",
          codexplargo: "EXP-2026-8199",
          titulo: "Expediente Prueba Alta Sync",
          nemotecnico: "PAS26-8199",
          idresponsablecalidad: U3,
          idresponsableseguridad: null,
        },
      });
      expect(regRes.statusCode, regRes.body).toBe(200);
      expect(await filasTabla("calidad", nuevoId)).toMatchObject([
        { idusuario: U1, esprincipal: 0 },
        { idusuario: U3, esprincipal: -1 },
      ]);
      expect(await filasTabla("seguridad", nuevoId)).toEqual([]);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${nuevoId}`.execute(
        bd.db,
      );
    }
  });

  it("búsqueda, ficha, exportación Excel muestran todos los responsables y E2E JSON sigue siendo solo principal", async () => {
    // Calidad: U1 (principal) + U2 (secundario)
    await app.inject({
      method: "POST",
      url: `/api/expedientes/${EXP}/entidades/calidad`,
      headers: cookieTramitadora,
      payload: { idUsuario: U1 },
    });
    await app.inject({
      method: "POST",
      url: `/api/expedientes/${EXP}/entidades/calidad`,
      headers: cookieTramitadora,
      payload: { idUsuario: U2, esPrincipal: false },
    });
    // Seguridad: U2 (principal) + U3 (secundario)
    await app.inject({
      method: "POST",
      url: `/api/expedientes/${EXP}/entidades/seguridad`,
      headers: cookieTramitadora,
      payload: { idUsuario: U2 },
    });
    await app.inject({
      method: "POST",
      url: `/api/expedientes/${EXP}/entidades/seguridad`,
      headers: cookieTramitadora,
      payload: { idUsuario: U3, esPrincipal: false },
    });

    // Búsqueda por responsable SECUNDARIO de calidad (Persona Prueba02)
    const busqCal = await app.inject({
      method: "GET",
      url: "/api/busqueda?calidad=Persona%20Prueba02",
      headers: cookieAdmin,
    });
    expect(busqCal.statusCode, busqCal.body).toBe(200);
    expect(
      (busqCal.json().nodos as { id: number; coincide: boolean }[])
        .filter((n) => n.coincide)
        .map((n) => n.id),
    ).toContain(EXP);

    // Búsqueda por responsable SECUNDARIO de seguridad (Persona Prueba03)
    const busqSeg = await app.inject({
      method: "GET",
      url: "/api/busqueda?tecnico=Persona%20Prueba03",
      headers: cookieAdmin,
    });
    expect(busqSeg.statusCode, busqSeg.body).toBe(200);
    expect(
      (busqSeg.json().nodos as { id: number; coincide: boolean }[])
        .filter((n) => n.coincide)
        .map((n) => n.id),
    ).toContain(EXP);

    // Ficha devuelve arrays responsablesCalidad / responsablesSeguridad y texto unido en General
    const fichaRes = await app.inject({
      method: "GET",
      url: `/api/expedientes/${EXP}`,
      headers: cookieTramitadora,
    });
    expect(fichaRes.statusCode, fichaRes.body).toBe(200);
    const f = fichaRes.json() as Ficha;
    expect(f.entidades.responsablesCalidad).toMatchObject([
      { idUsuario: U1, nombre: "Persona Prueba01", esPrincipal: true },
      { idUsuario: U2, nombre: "Persona Prueba02", esPrincipal: false },
    ]);
    expect(f.entidades.responsablesSeguridad).toMatchObject([
      { idUsuario: U2, nombre: "Persona Prueba02", esPrincipal: true },
      { idUsuario: U3, nombre: "Persona Prueba03", esPrincipal: false },
    ]);
    expect(f.general.find((c) => c.clave === "responsablecalidad")?.valor).toBe(
      "Persona Prueba01|Persona Prueba02",
    );
    expect(f.general.find((c) => c.clave === "responsableseguridad")?.valor).toBe(
      "Persona Prueba02|Persona Prueba03",
    );

    // Exportación Excel muestra todos los responsables (principal primero, luego PK)
    const xlsxRes = await app.inject({
      method: "GET",
      url: "/api/expedientes/exportar.xlsx?q=EXP-2026-8101",
      headers: cookieTramitadora,
    });
    expect(xlsxRes.statusCode).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.rawPayload as unknown as ExcelJS.Buffer);
    const hoja = wb.getWorksheet("Expedientes");
    if (!hoja) throw new Error("falta la hoja Expedientes");
    const cabeceras = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1) as string[];
    const fila = Object.fromEntries(
      cabeceras.map((cab, i) => [cab, hoja.getRow(2).getCell(i + 1).value]),
    );
    expect(fila.Calidad).toBe("Persona Prueba01|Persona Prueba02");
    expect(fila.Seguridad).toBe("Persona Prueba02|Persona Prueba03");

    // E2E JSON sigue siendo solo el principal
    const familia = await cargarFamiliaE2E(bd.db, [EXP]);
    expect(familia[0]?.responsableCalidad).toEqual({
      correousuario: "prueba01@ejemplo.invalid",
      nombre: "Persona Prueba01",
    });
    expect(familia[0]?.responsableSeguridad).toEqual({
      correousuario: "prueba02@ejemplo.invalid",
      nombre: "Persona Prueba02",
    });
  });

  it("sembrar() puebla tbexpedientesrespcalidad y tbexpedientesrespseguridad con secundarios cuando existen usuarios en Lanzadera", async () => {
    const bdSeed = await crearBd();
    try {
      for (const p of PERSONAS) {
        await sql`
          INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
          VALUES (${p.idLanzadera}, ${p.correo}, ${p.nombre})`.execute(bdSeed.db);
      }
      await sembrar(bdSeed.db);
      const calPrincipales = (
        await sql<{ n: string }>`
          SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesrespcalidad WHERE esprincipal = -1`.execute(
          bdSeed.db,
        )
      ).rows[0]?.n;
      const calSecundarios = (
        await sql<{ n: string }>`
          SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesrespcalidad WHERE esprincipal = 0`.execute(
          bdSeed.db,
        )
      ).rows[0]?.n;
      const segPrincipales = (
        await sql<{ n: string }>`
          SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesrespseguridad WHERE esprincipal = -1`.execute(
          bdSeed.db,
        )
      ).rows[0]?.n;
      const segSecundarios = (
        await sql<{ n: string }>`
          SELECT count(*) AS n FROM expedientes_legacy.tbexpedientesrespseguridad WHERE esprincipal = 0`.execute(
          bdSeed.db,
        )
      ).rows[0]?.n;

      expect(Number(calPrincipales)).toBeGreaterThan(0);
      expect(Number(calSecundarios)).toBeGreaterThan(0);
      expect(Number(segPrincipales)).toBeGreaterThan(0);
      expect(Number(segSecundarios)).toBeGreaterThan(0);
      expect(ID_LANZADERA_BASE).toBeGreaterThan(0);
    } finally {
      await bdSeed.cerrar();
    }
  }, 60_000);
});
