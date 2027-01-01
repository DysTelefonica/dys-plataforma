import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { createDb } from "../src/server/db.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { sembrar } from "../src/server/seed-datos.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { ADMIN1, limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Eliminar un expediente con la comprobación de uso en las otras aplicaciones (EXP-130,
 * odd/tasks/eliminar-dependencias.md S1-S4, L1 y L2), fixture primero: un caso por tabla y columna de la lista, con
 * los literales de los mensajes copiados a propósito (el prefijo de cada aplicación del Access es el de
 * `ExpedienteOperaciones.MotivoEliminarNoOK`, :2203-2264). Los datos son sintéticos y viven en el rango 9.400.000;
 * cada fila se limpia por el id que se capturó al crearla y un guardián final comprueba que no queda ninguna.
 */

const BASE = 9_400_000;
const X = BASE + 1; // el expediente que se elimina, con CodExp y CodS4H
const SIN_CODIGOS = BASE + 2; // sin CodExp ni CodS4H (nulo y vacío): ninguna comparación por código puede acertar
const OTRO = BASE + 3; // control: otro expediente, sus filas nunca cuentan para X
const EMPRESA = BASE + 9;
const COD_EXP = "EXP/DEP-1";
const COD_S4H = "S4H-DEP-1";
const RUTA = "/api/expedientes";

const RESUMEN = "Este expediente se usa en otras aplicaciones y no se puede eliminar: ";
const PREFIJO = {
  agedys: "Este expediente está vinculado a los DPDs: ",
  riesgos: "Este expediente tiene Gestiones de Riesgo asociadas: ",
  hps: "Este expediente está en uso por usuarios de HPS: ",
  nc: "Este expediente tiene No Conformidades asociadas: ",
  e2e: "Este expediente tiene en E2E: ",
};
const NO_COMPROBABLE = (aplicacion: string) =>
  `No se ha podido comprobar si el expediente se usa en ${aplicacion}. No se ha eliminado nada; inténtelo más tarde o avise al administrador.`;

type Fila = { tabla: string; pk: string; id: number };
/** Lo que se ha insertado y hay que retirar, con el id capturado al insertarlo. */
let creadas: Fila[] = [];

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let stderr: string[];

const logger = () =>
  createLogger({
    serviceName: "expedientes-web",
    environment: "test",
    stdout: { write: () => {} },
    stderr: { write: (l) => stderr.push(l) },
  });

async function arrancar(db = bd.db) {
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  return buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-21T10:00:00Z"),
    logger: logger(),
  });
}

/** Inserta una fila y anota su id para retirarla. */
async function poner(
  base: BdTemporal,
  tabla: string,
  pk: string,
  id: number,
  columnas: Record<string, unknown>,
) {
  const nombres = Object.keys(columnas);
  await sql`INSERT INTO ${sql.table(tabla)} (${sql.join([pk, ...nombres].map((c) => sql.ref(c)))})
    VALUES (${sql.join([id, ...nombres.map((n) => columnas[n])])})`.execute(base.db);
  if (base === bd) creadas.push({ tabla, pk, id });
}

type Caso = {
  /** Lo que cubre: tabla y columna (o condición). */
  nombre: string;
  poner: (idExpediente: number) => Promise<void>;
  aplicacion: string;
  /** Texto exacto del rechazo. */
  mensaje: string;
};

let n = 0;
const sig = () => BASE + 1000 + ++n;
const una = (aplicacion: string, filas = "1 fila") => `${RESUMEN}${aplicacion} (${filas}).`;
/** El rechazo por E2E: el recuento y, como el Access, los enlaces y las exportaciones por separado. */
const e2eVivo = (filas: string, ...lineas: string[]) =>
  [una("Automatización", filas), PREFIJO.e2e, ...lineas].join("\n");
const ENLACE_ACTIVO = "1 enlace E2E activo";
const PENDIENTE = "1 exportación E2E pendiente";

const A = "agedys_legacy";
const R = "gestion_riesgos_legacy";
const H = "hpst_legacy";
const N = "noconformidades_legacy";
const S = "solicitudes_hps_legacy";
const C = "condor_legacy";
const E = "expedientes_legacy";

/** Una solicitud de Condor con las columnas NOT NULL del DDL; el código de solicitud es único. */
const ponerSolicitudCondor = (idexpediente: number) => {
  const id = sig();
  return poner(bd, `${C}.tbsolicitudes`, "idsolicitud", id, {
    idexpediente,
    tiposolicitud: "T",
    codigosolicitud: `COND-DEP-${id}`,
    fechacreacion: "2026-12-01 10:00:00",
    usuariocreacion: "sintetico",
  });
};
/** Una petición a suministrador de Condor con las columnas NOT NULL del DDL. */
const ponerPeticionCondor = (idexpediente: number) =>
  poner(bd, `${C}.tbpeticionessub`, "idpeticionsub", sig(), {
    idexpediente,
    idsuministrador: EMPRESA,
    tipopeticion: "T",
    estado: "E",
    fechacreacion: "2026-12-01 10:00:00",
    usuariocreacion: "sintetico",
  });

const CASOS: Caso[] = [
  {
    nombre: "agedys tbproyectos.idexpediente (Access: DPDs)",
    aplicacion: "AGEDYS",
    mensaje: `${una("AGEDYS")}\n${PREFIJO.agedys}\nDPD-DEP-1`,
    poner: (id) =>
      poner(bd, `${A}.tbproyectos`, "id_proyectos", sig(), {
        codproyectos: "DPD-DEP-1",
        idexpediente: id,
      }),
  },
  {
    nombre: "agedys tbfacturascliente.idexpediente",
    aplicacion: "AGEDYS",
    mensaje: una("AGEDYS"),
    // La clave es el número de factura (texto): se anota con un id numérico propio en `codexp` no, con el número.
    poner: async (id) => {
      const numero = `F-DEP-${sig()}`;
      await sql`INSERT INTO agedys_legacy.tbfacturascliente (nfactura, idexpediente)
        VALUES (${numero}, ${id})`.execute(bd.db);
      facturas.push(numero);
    },
  },
  {
    nombre: "agedys tbgtvcontratosexpedientes.idexpediente",
    aplicacion: "AGEDYS",
    mensaje: una("AGEDYS"),
    poner: (id) =>
      poner(bd, `${A}.tbgtvcontratosexpedientes`, "id", sig(), {
        idgtvcontrato: sig(),
        idexpediente: id,
      }),
  },
];
const facturas: string[] = [];

/** Casos con el id de la fila en el mensaje (riesgos lista `IDProyecto`). */
const casosConId: {
  nombre: string;
  aplicacion: string;
  soloRecuento?: boolean;
  poner: (id: number) => Promise<number>;
}[] = [
  {
    nombre: "riesgos tbproyectos.proyecto = CodExp, sin distinguir mayúsculas",
    aplicacion: "Gestión de Riesgos",
    poner: async () => {
      const id = sig();
      await poner(bd, `${R}.tbproyectos`, "idproyecto", id, {
        proyecto: COD_EXP.toLowerCase(),
        idexpediente: null,
      });
      return id;
    },
  },
  {
    nombre: "riesgos tbproyectos.proyecto = CodS4H, sin distinguir mayúsculas",
    aplicacion: "Gestión de Riesgos",
    poner: async () => {
      const id = sig();
      await poner(bd, `${R}.tbproyectos`, "idproyecto", id, {
        proyecto: COD_S4H.toLowerCase(),
        idexpediente: null,
      });
      return id;
    },
  },
  {
    nombre: "riesgos tbproyectos.idexpediente (columna que el Access no mira)",
    aplicacion: "Gestión de Riesgos",
    soloRecuento: true,
    poner: async () => {
      const id = sig();
      await poner(bd, `${R}.tbproyectos`, "idproyecto", id, { idexpediente: X });
      return id;
    },
  },
];

const CASOS_SIN_LISTA: Caso[] = [
  {
    nombre: "hpst tbusuarios.idexpediente (Access: usuarios de HPS)",
    aplicacion: "HPS",
    mensaje: `${una("HPS")}\n${PREFIJO.hps}\nUsuaria Hps 01`,
    poner: (id) =>
      poner(bd, `${H}.tbusuarios`, "id", sig(), {
        nombre: "Usuaria",
        apellido_1: "Hps",
        apellido_2: "01",
        idexpediente: id,
      }),
  },
  {
    nombre: "hpst tbusuarioshistoricos.idexpediente",
    aplicacion: "HPS",
    mensaje: una("HPS"),
    poner: (id) => poner(bd, `${H}.tbusuarioshistoricos`, "id", sig(), { idexpediente: id }),
  },
  {
    nombre: "hpst tbusuariossubcontratas.idexpediente",
    aplicacion: "HPS",
    mensaje: una("HPS"),
    poner: (id) =>
      poner(bd, `${H}.tbusuariossubcontratas`, "idsubcontrata", sig(), { idexpediente: id }),
  },
  {
    nombre:
      "noconformidades tbnoconformidades.expediente = CodExp, sin distinguir mayúsculas (Access)",
    aplicacion: "No Conformidades",
    mensaje: `${una("No Conformidades")}\n${PREFIJO.nc}\nNC-DEP-1`,
    poner: (_id) =>
      poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
        codigonoconformidad: "NC-DEP-1",
        expediente: COD_EXP.toLowerCase(),
      }),
  },
  {
    nombre: "noconformidades tbnoconformidades.expediente = CodS4H (Access)",
    aplicacion: "No Conformidades",
    mensaje: `${una("No Conformidades")}\n${PREFIJO.nc}\nNC-DEP-2`,
    poner: (_id) =>
      poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
        codigonoconformidad: "NC-DEP-2",
        expediente: COD_S4H,
      }),
  },
  {
    nombre: "noconformidades tbnoconformidades.idexpediente (columna que el Access no mira)",
    aplicacion: "No Conformidades",
    mensaje: una("No Conformidades"),
    poner: (id) =>
      poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
        codigonoconformidad: "NC-DEP-3",
        expediente: "OTRO/CODIGO",
        idexpediente: id,
      }),
  },
  {
    nombre: "solicitudes_hps tbsolicitudes.idexpediente",
    aplicacion: "Solicitudes HPS",
    mensaje: una("Solicitudes HPS"),
    poner: (id) =>
      poner(bd, `${S}.tbsolicitudes`, "idsolicitud", sig(), {
        idexpediente: id,
        idempresausuario: EMPRESA,
        idempresatramitadora: EMPRESA,
      }),
  },
  {
    nombre: "condor tbsolicitudes.idexpediente",
    aplicacion: "Condor",
    mensaje: una("Condor"),
    poner: (id) => ponerSolicitudCondor(id),
  },
  {
    nombre: "condor tbpeticionessub.idexpediente",
    aplicacion: "Condor",
    mensaje: una("Condor"),
    poner: (id) => ponerPeticionCondor(id),
  },
  {
    nombre: "expedientes tbe2eenlaces: enlace activo (fechabaja nula)",
    aplicacion: "Automatización",
    mensaje: e2eVivo("1 fila", ENLACE_ACTIVO),
    poner: (id) =>
      poner(bd, `${E}.tbe2eenlaces`, "idenlace", sig(), {
        idexpediente: id,
        fechaalta: "2026-12-01 10:00:00",
        idusuarioalta: 1,
      }),
  },
  {
    nombre: "expedientes tbe2ecola: fila pendiente de importar (estadoimportacion Pendiente)",
    aplicacion: "Automatización",
    mensaje: e2eVivo("1 fila", PENDIENTE),
    poner: (id) =>
      poner(bd, `${E}.tbe2ecola`, "idcola", sig(), {
        idexpediente: id,
        ordinale2e: sig(),
        fechadeteccion: "2026-12-01 10:00:00",
        tipoorigen: "Manual",
        estado: "Pendiente",
        estadoimportacion: "Pendiente",
      }),
  },
];

const TABLAS_FIXTURE: [string, string][] = [
  [`${A}.tbproyectos`, "id_proyectos"],
  [`${A}.tbgtvcontratosexpedientes`, "id"],
  [`${R}.tbproyectos`, "idproyecto"],
  [`${H}.tbusuarios`, "id"],
  [`${H}.tbusuarioshistoricos`, "id"],
  [`${H}.tbusuariossubcontratas`, "idsubcontrata"],
  [`${N}.tbnoconformidades`, "idnoconformidad"],
  [`${S}.tbsolicitudes`, "idsolicitud"],
  [`${C}.tbsolicitudes`, "idsolicitud"],
  [`${C}.tbpeticionessub`, "idpeticionsub"],
  [`${E}.tbe2eenlaces`, "idenlace"],
  [`${E}.tbe2ecola`, "idcola"],
];

/** Filas de cada tabla de la lista con el id de expediente de la fixture o un código de la fixture: el guardián. */
async function residuos(base = bd): Promise<number> {
  let total = 0;
  for (const [tabla, pk] of TABLAS_FIXTURE) {
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n FROM ${sql.table(tabla)}
      WHERE ${sql.ref(pk)} > ${BASE} AND ${sql.ref(pk)} < ${BASE + 10_000}`.execute(base.db);
    total += rows[0]?.n ?? 0;
  }
  const f = await sql<{ n: number }>`SELECT count(*)::int AS n FROM agedys_legacy.tbfacturascliente
    WHERE nfactura LIKE 'F-DEP-%'`.execute(base.db);
  return total + (f.rows[0]?.n ?? 0);
}

async function retirarCreadas() {
  for (const f of creadas) {
    await sql`DELETE FROM ${sql.table(f.tabla)} WHERE ${sql.ref(f.pk)} = ${f.id}`.execute(bd.db);
  }
  creadas = [];
  for (const nf of facturas.splice(0)) {
    await sql`DELETE FROM agedys_legacy.tbfacturascliente WHERE nfactura = ${nf}`.execute(bd.db);
  }
}

const TABLAS_12 = [
  "tbexpedientesconentidades",
  "tbexpedientessuministradores",
  "tbexpedienteshitos",
  "tbexpedientesanualidades",
  "tbexpedientesmodificados",
  "tbexpedientesresponsables",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientes",
];

/** Una fila en una tabla propia del expediente, para ver que no se borra si se rechaza. */
async function llenar(id: number) {
  await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion)
    VALUES (${id}, 'Hito DEP')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados (idexpediente, nmodificado)
    VALUES (${id}, 'M-DEP')`.execute(bd.db);
}

async function filasDe(id: number, base = bd) {
  const salida: Record<string, number> = {};
  for (const t of TABLAS_12) {
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ${id}`.execute(base.db);
    salida[t] = rows[0]?.n ?? 0;
  }
  return salida;
}

async function sembrarExpedientes(base: BdTemporal) {
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
    (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${EMPRESA}, 'Empresa DEP', 'B99940009', 'DEP', 'No')
    ON CONFLICT DO NOTHING`.execute(base.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, titulo, codexp, cods4h, contratistaprincipal)
    VALUES (${X}, 'Se elimina', ${COD_EXP}, ${COD_S4H}, 'No'),
           (${SIN_CODIGOS}, 'Sin códigos', NULL, '', 'No'),
           (${OTRO}, 'Control', 'EXP/DEP-OTRO', 'S4H-DEP-OTRO', 'No')`.execute(base.db);
  for (const id of [X, SIN_CODIGOS, OTRO]) {
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion)
      VALUES (${id}, 'Hito DEP')`.execute(base.db);
  }
}

const eliminar = (id: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url: `${RUTA}/${id}`, headers });
const existe = async (id: number, base = bd) => (await filasDe(id, base)).tbexpedientes === 1;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  // Guardián final: no queda ni una fila de la fixture en ninguna tabla de otra aplicación.
  await retirarCreadas();
  expect(await residuos()).toBe(0);
  await bd.cerrar();
});
beforeEach(async () => {
  stderr = [];
  await limpiarEstado(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente IN (${X}, ${SIN_CODIGOS}, ${OTRO})`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente IN (${X}, ${SIN_CODIGOS}, ${OTRO})`.execute(
    bd.db,
  );
  await sembrarExpedientes(bd);
  app = await arrancar();
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
  await retirarCreadas();
});

describe("S2 y S3: un caso por tabla y columna de la lista", () => {
  it.each([...CASOS, ...CASOS_SIN_LISTA])(
    "$nombre: bloquea con 409 y el recuento, y no borra nada",
    async (caso) => {
      await caso.poner(X);
      await llenar(X);
      const antes = await filasDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: caso.mensaje });
      expect(await filasDe(X)).toEqual(antes);
      expect(await existe(X)).toBe(true);
    },
  );

  it.each(casosConId)(
    "$nombre: bloquea con 409 y lista el IDProyecto (solo el recuento si el Access no mira esa columna)",
    async (caso) => {
      const idFila = await caso.poner(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({
        error: caso.soloRecuento
          ? una(caso.aplicacion)
          : `${una(caso.aplicacion)}\n${PREFIJO.riesgos}\n${idFila}`,
      });
      expect(await existe(X)).toBe(true);
    },
  );

  it("las filas de otro expediente (control) no bloquean, y al eliminar no se toca ninguna fila ajena", async () => {
    await poner(bd, `${A}.tbproyectos`, "id_proyectos", sig(), {
      codproyectos: "DPD-CTRL",
      idexpediente: OTRO,
    });
    await poner(bd, `${H}.tbusuarios`, "id", sig(), { nombre: "Otra", idexpediente: OTRO });
    await poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
      codigonoconformidad: "NC-CTRL",
      expediente: "EXP/DEP-OTRO",
      idexpediente: OTRO,
    });
    await ponerSolicitudCondor(OTRO);
    await ponerPeticionCondor(OTRO);
    const res = await eliminar(X);
    expect(res.statusCode, res.body).toBe(200);
    expect(await existe(X)).toBe(false);
    const { rows } = await sql<{ n: number }>`SELECT (
      (SELECT count(*) FROM agedys_legacy.tbproyectos WHERE idexpediente = ${OTRO}) +
      (SELECT count(*) FROM hpst_legacy.tbusuarios WHERE idexpediente = ${OTRO}) +
      (SELECT count(*) FROM noconformidades_legacy.tbnoconformidades WHERE idexpediente = ${OTRO}) +
      (SELECT count(*) FROM condor_legacy.tbsolicitudes WHERE idexpediente = ${OTRO}) +
      (SELECT count(*) FROM condor_legacy.tbpeticionessub WHERE idexpediente = ${OTRO})
    )::int AS n`.execute(bd.db);
    expect(rows[0]?.n).toBe(5);
  });

  describe("E2E (L4: bloquea solo lo vivo; el histórico no impide eliminar y se conserva)", () => {
    const ENLACE = { fechaalta: "2026-11-01 10:00:00", idusuarioalta: 1 };
    const enlace = (id: number, fechabaja: string | null) =>
      poner(bd, `${E}.tbe2eenlaces`, "idenlace", sig(), {
        idexpediente: id,
        ...ENLACE,
        fechabaja,
        motivobaja: fechabaja ? "Baja DEP" : null,
      });
    const cola = (id: number, estadoimportacion: string) =>
      poner(bd, `${E}.tbe2ecola`, "idcola", sig(), {
        idexpediente: id,
        ordinale2e: sig(),
        fechadeteccion: "2026-11-01 10:00:00",
        tipoorigen: "Auto",
        estado: "Enviado",
        estadoimportacion,
      });
    /** Todas las filas de E2E del expediente, tal cual, para comprobar que no cambia ni una. */
    const e2eDe = async (id: number) => ({
      enlaces: (
        await sql`SELECT * FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente = ${id} ORDER BY idenlace`.execute(
          bd.db,
        )
      ).rows,
      cola: (
        await sql`SELECT * FROM expedientes_legacy.tbe2ecola WHERE idexpediente = ${id} ORDER BY idcola`.execute(
          bd.db,
        )
      ).rows,
    });

    it.each(["Procesado", "Fallido"])(
      "un enlace de baja y una fila de la cola «%s» se eliminan (200) y su histórico sigue igual",
      async (terminal) => {
        await enlace(X, "2026-11-02 10:00:00");
        await cola(X, terminal);
        const historico = await e2eDe(X);
        expect(historico.enlaces).toHaveLength(1);
        expect(historico.cola).toHaveLength(1);
        const res = await eliminar(X);
        expect(res.statusCode, res.body).toBe(200);
        expect(await existe(X)).toBe(false);
        expect(await e2eDe(X)).toEqual(historico);
      },
    );

    it("varias filas muertas (enlaces de baja y colas Procesado y Fallido a la vez) se eliminan y no se toca ninguna", async () => {
      await enlace(X, "2026-10-02 10:00:00");
      await enlace(X, "2026-11-02 10:00:00");
      await cola(X, "Procesado");
      await cola(X, "Fallido");
      const historico = await e2eDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(200);
      expect(await e2eDe(X)).toEqual(historico);
    });

    it("un enlace activo (sin fecha de baja) bloquea con 409 y no cambia nada", async () => {
      await enlace(X, null);
      await llenar(X);
      const antes = await filasDe(X);
      const e2e = await e2eDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: e2eVivo("1 fila", ENLACE_ACTIVO) });
      expect(await filasDe(X)).toEqual(antes);
      expect(await e2eDe(X)).toEqual(e2e);
    });

    // La lista de terminales es exacta (L5): cualquier otro valor bloquea, también «Error», la forma de otro caso
    // o un valor con espacios. `estado` ('Pendiente'/'Enviado') no interviene: una cola «Enviado» pendiente bloquea.
    it.each(["Pendiente", "Error", "Reintento", "", "procesado", "FALLIDO", "Procesado "])(
      "una fila de la cola con estado de importación «%s» (no terminal) bloquea con 409 y no cambia nada",
      async (pendiente) => {
        await cola(X, pendiente);
        await llenar(X);
        const antes = await filasDe(X);
        const e2e = await e2eDe(X);
        const res = await eliminar(X);
        expect(res.statusCode, res.body).toBe(409);
        expect(res.json()).toEqual({ error: e2eVivo("1 fila", PENDIENTE) });
        expect(await filasDe(X)).toEqual(antes);
        expect(await e2eDe(X)).toEqual(e2e);
      },
    );

    it("una fila de la cola con estado de importación nulo bloquea con 409 y no cambia nada", async () => {
      // `estadoimportacion` es NOT NULL en la réplica y en el Access: se suelta un instante para sembrar el nulo
      // (en el Access la columna fue nullable hasta su `Required`) y se restablece antes de salir.
      await sql`ALTER TABLE expedientes_legacy.tbe2ecola ALTER COLUMN estadoimportacion DROP NOT NULL`.execute(
        bd.db,
      );
      const id = sig();
      try {
        await sql`INSERT INTO expedientes_legacy.tbe2ecola
          (idcola, idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
          VALUES (${id}, ${X}, ${sig()}, '2026-11-01 10:00:00', 'Auto', 'Enviado', NULL)`.execute(
          bd.db,
        );
        await llenar(X);
        const antes = await filasDe(X);
        const e2e = await e2eDe(X);
        expect(e2e.cola).toHaveLength(1);
        const res = await eliminar(X);
        expect(res.statusCode, res.body).toBe(409);
        expect(res.json()).toEqual({ error: e2eVivo("1 fila", PENDIENTE) });
        expect(await filasDe(X)).toEqual(antes);
        expect(await e2eDe(X)).toEqual(e2e);
      } finally {
        await sql`DELETE FROM expedientes_legacy.tbe2ecola WHERE idcola = ${id}`.execute(bd.db);
        await sql`ALTER TABLE expedientes_legacy.tbe2ecola ALTER COLUMN estadoimportacion SET NOT NULL`.execute(
          bd.db,
        );
      }
    });

    it("mezcla: un enlace de baja y uno activo bloquean y el recuento es solo el de lo vivo", async () => {
      await enlace(X, "2026-11-02 10:00:00");
      await enlace(X, null);
      const e2e = await e2eDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: e2eVivo("1 fila", ENLACE_ACTIVO) });
      expect(await e2eDe(X)).toEqual(e2e);
      expect(await existe(X)).toBe(true);
    });

    it("mezcla: enlace de baja, cola Procesado, cola Fallido, enlace activo y cola pendiente: cuenta solo los dos vivos", async () => {
      await enlace(X, "2026-11-02 10:00:00");
      await cola(X, "Procesado");
      await cola(X, "Fallido");
      await enlace(X, null);
      await cola(X, "Pendiente");
      const e2e = await e2eDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({ error: e2eVivo("2 filas", ENLACE_ACTIVO, PENDIENTE) });
      expect(await e2eDe(X)).toEqual(e2e);
      expect(await existe(X)).toBe(true);
    });

    it("con derivados y con varias filas vivas, el 409 dice los derivados y después el recuento de cada cosa, y no cambia nada", async () => {
      await enlace(X, null);
      await cola(X, "Pendiente");
      await cola(X, "Error");
      await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = ${X}
        WHERE idexpediente = ${OTRO}`.execute(bd.db);
      await llenar(X);
      const antes = await filasDe(X);
      const e2e = await e2eDe(X);
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toEqual({
        error: `De este elemento derivan otros expedientes (Lotes o Basados). Elimínelos primero.\n${e2eVivo("3 filas", ENLACE_ACTIVO, "2 exportaciones E2E pendientes")}`,
      });
      expect(await filasDe(X)).toEqual(antes);
      expect(await e2eDe(X)).toEqual(e2e);
    });

    it("el histórico de otro expediente no se mira: un enlace activo ajeno no bloquea", async () => {
      await enlace(OTRO, null);
      await cola(OTRO, "Pendiente");
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(200);
    });
  });

  it("límites: un expediente sin CodExp ni CodS4H (nulo o vacío) no acierta con una fila de riesgos o de no conformidades con el código vacío", async () => {
    await poner(bd, `${R}.tbproyectos`, "idproyecto", sig(), {
      proyecto: "",
      idexpediente: null,
    });
    await poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
      codigonoconformidad: "NC-VACIA",
      expediente: "",
    });
    const res = await eliminar(SIN_CODIGOS);
    expect(res.statusCode, res.body).toBe(200);
    expect(await existe(SIN_CODIGOS)).toBe(false);
  });

  it("límites: las filas con proyecto o expediente nulo o distinto no acierten por código (ni por prefijo)", async () => {
    await poner(bd, `${R}.tbproyectos`, "idproyecto", sig(), {
      proyecto: `${COD_EXP}-2`,
      idexpediente: null,
    });
    await poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
      codigonoconformidad: "NC-PREFIJO",
      expediente: ` ${COD_S4H}`,
    });
    const res = await eliminar(X);
    expect(res.statusCode, res.body).toBe(200);
  });

  it("varias aplicaciones a la vez: el mensaje las nombra todas con sus filas, en el orden del Access, y lista los elementos del Access", async () => {
    await poner(bd, `${A}.tbproyectos`, "id_proyectos", sig(), {
      codproyectos: "DPD-DEP-A",
      idexpediente: X,
    });
    await poner(bd, `${A}.tbproyectos`, "id_proyectos", sig(), {
      codproyectos: "DPD-DEP-B",
      idexpediente: X,
    });
    await poner(bd, `${A}.tbgtvcontratosexpedientes`, "id", sig(), {
      idgtvcontrato: sig(),
      idexpediente: X,
    });
    const riesgo = sig();
    // La misma fila acierta por CodExp y por id: cuenta una vez.
    await poner(bd, `${R}.tbproyectos`, "idproyecto", riesgo, {
      proyecto: COD_EXP,
      idexpediente: X,
    });
    await poner(bd, `${H}.tbusuarioshistoricos`, "id", sig(), { idexpediente: X });
    await poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
      codigonoconformidad: "NC-DEP-9",
      expediente: COD_S4H,
    });
    await poner(bd, `${N}.tbnoconformidades`, "idnoconformidad", sig(), {
      codigonoconformidad: "NC-DEP-8",
      expediente: COD_EXP,
    });
    await poner(bd, `${S}.tbsolicitudes`, "idsolicitud", sig(), {
      idexpediente: X,
      idempresausuario: EMPRESA,
      idempresatramitadora: EMPRESA,
    });
    await ponerSolicitudCondor(X);
    await ponerPeticionCondor(X);
    await poner(bd, `${E}.tbe2eenlaces`, "idenlace", sig(), {
      idexpediente: X,
      fechaalta: "2026-12-01 10:00:00",
      idusuarioalta: 1,
    });
    const antes = await filasDe(X);
    const res = await eliminar(X);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({
      error: [
        `${RESUMEN}AGEDYS (3 filas), Gestión de Riesgos (1 fila), HPS (1 fila), No Conformidades (2 filas), Solicitudes HPS (1 fila), Condor (2 filas) y Automatización (1 fila).`,
        PREFIJO.agedys,
        "DPD-DEP-A",
        "DPD-DEP-B",
        PREFIJO.riesgos,
        String(riesgo),
        PREFIJO.nc,
        "NC-DEP-8",
        "NC-DEP-9",
        PREFIJO.e2e,
        ENLACE_ACTIVO,
      ].join("\n"),
    });
    expect(await filasDe(X)).toEqual(antes);
  });

  it("un expediente con anualidades propias y sin más usos se elimina (200), y sus anualidades también", async () => {
    // Las anualidades propias son las de `expedientes_legacy`; ninguna otra aplicación usa el expediente.
    const propias = (id: number) =>
      sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientesanualidades
        WHERE idexpediente = ${id}`
        .execute(bd.db)
        .then((r) => r.rows[0]?.n);
    await sql`INSERT INTO expedientes_legacy.tbexpedientesanualidades (idexpediente, "año")
      VALUES (${X}, 2025), (${X}, 2026), (${OTRO}, 2026)`.execute(bd.db);
    expect(await propias(X)).toBe(2);
    try {
      const res = await eliminar(X);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({ id: X, idpadre: null });
      expect(await existe(X)).toBe(false);
      expect(await propias(X)).toBe(0);
      // Las anualidades de otro expediente no se tocan.
      expect(await propias(OTRO)).toBe(1);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientesanualidades
        WHERE idexpediente IN (${X}, ${OTRO})`.execute(bd.db);
    }
  });

  it("un expediente libre se elimina (200) con la comprobación real en marcha", async () => {
    const res = await eliminar(X);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: X, idpadre: null });
    expect(await existe(X)).toBe(false);
    expect(await existe(OTRO)).toBe(true);
  });
});

describe("permisos: con o sin uso, 401 y 403 no revelan ni cambian nada", () => {
  it("sin sesión 401, técnico 403 y «Ver como» 403; las filas de otras aplicaciones y el expediente quedan", async () => {
    await poner(bd, `${A}.tbproyectos`, "id_proyectos", sig(), {
      codproyectos: "DPD-DEP-P",
      idexpediente: X,
    });
    const sin = await eliminar(X, { "sec-fetch-site": "same-origin" });
    expect(sin.statusCode).toBe(401);

    const tecnico = await sesionDe(app, "consulta03@ejemplo.invalid");
    const t = await eliminar(X, tecnico);
    expect(t.statusCode).toBe(403);
    expect(t.json()).toEqual({
      error: "Solo las personas tramitadoras pueden eliminar expedientes.",
    });

    // «Ver como» una tramitadora: lectura sola.
    const admin1 = await sesionDe(app, ADMIN1);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin1,
      payload: { sujetoId: id, motivo: "Revisar la eliminación con dependencias", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    const ver = await eliminar(X, admin1);
    expect(ver.statusCode).toBe(403);
    expect(ver.json().error).toMatch(/^Solo lectura/);

    expect(await existe(X)).toBe(true);
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM agedys_legacy.tbproyectos WHERE idexpediente = ${X}`.execute(bd.db);
    expect(rows[0]?.n).toBe(1);
  });
});

describe("S1: serialización con el bloqueo de la fila del expediente", () => {
  it("un enlace E2E que otra transacción inserta mientras tiene la fila bloqueada se ve: la eliminación espera, cuenta después y rechaza", async () => {
    let soltar: () => void = () => {};
    const liberar = new Promise<void>((r) => {
      soltar = r;
    });
    let bloqueada: () => void = () => {};
    const yaBloqueada = new Promise<void>((r) => {
      bloqueada = r;
    });
    // Otra acción de la web sobre el expediente (p. ej. Enlazar a E2E): bloquea su fila y escribe el enlace.
    const otra = bd.db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ${X} FOR UPDATE`.execute(trx);
      const id = sig();
      await sql`INSERT INTO expedientes_legacy.tbe2eenlaces (idenlace, idexpediente, fechaalta, idusuarioalta)
        VALUES (${id}, ${X}, '2026-12-01 10:00:00', 1)`.execute(trx);
      creadas.push({ tabla: `${E}.tbe2eenlaces`, pk: "idenlace", id });
      bloqueada();
      await liberar;
    });
    await yaBloqueada;
    let respuesta: Awaited<ReturnType<typeof eliminar>> | undefined;
    const borrado = eliminar(X).then((r) => {
      respuesta = r;
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(respuesta, "la eliminación debe esperar al bloqueo").toBeUndefined();
    soltar();
    await otra;
    await borrado;
    expect(respuesta?.statusCode, respuesta?.body).toBe(409);
    expect(respuesta?.json()).toEqual({ error: e2eVivo("1 fila", ENLACE_ACTIVO) });
    expect(await existe(X)).toBe(true);
  });
});

describe("falla cerrado: no se puede comprobar el uso en otra aplicación (503)", () => {
  let bd2: BdTemporal;
  let app2: FastifyInstance;
  const ROL = `t_web_${Math.random().toString(16).slice(2, 10)}`;

  const errores = () =>
    stderr
      .map((l) => JSON.parse(l) as StructuredLogEvent)
      .filter((e) => e.event.code === "expediente.baja.uso_no_comprobable");

  async function crear(db = bd2.db) {
    await sembrarUsuarios(bd2.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
    return buildApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      logger: logger(),
    });
  }
  const borrar = (a: FastifyInstance, c: { cookie: string }) =>
    a.inject({ method: "DELETE", url: `${RUTA}/${X}`, headers: c });

  beforeEach(async () => {
    bd2 = await crearBd();
    await sembrar(bd2.db);
    await sembrarExpedientes(bd2);
  });
  afterEach(async () => {
    await app2.close();
    await bd2.cerrar();
    const admin = new pg.Client({ connectionString: inject("pgAdminUrl") });
    await admin.connect();
    await admin.query(`DROP ROLE IF EXISTS ${ROL}`);
    await admin.end();
  });

  it.each([
    ["agedys_legacy.tbfacturascliente", "AGEDYS"],
    ["gestion_riesgos_legacy.tbproyectos", "Gestión de Riesgos"],
    ["hpst_legacy.tbusuarioshistoricos", "HPS"],
    ["noconformidades_legacy.tbnoconformidades", "No Conformidades"],
    ["solicitudes_hps_legacy.tbsolicitudes", "Solicitudes HPS"],
    ["condor_legacy.tbsolicitudes", "Condor"],
    ["condor_legacy.tbpeticionessub", "Condor"],
    ["expedientes_legacy.tbe2ecola", "Automatización"],
  ])("si falta %s, 503 sin borrar nada y un ERROR con su código", async (tabla, aplicacion) => {
    await sql`DROP TABLE ${sql.table(tabla)}`.execute(bd2.db);
    app2 = await crear();
    const c = await sesionDe(app2, TRAMITADORA);
    const antes = await filasDe(X, bd2);
    const res = await borrar(app2, c);
    expect(res.statusCode, res.body).toBe(503);
    expect(res.json()).toEqual({ error: NO_COMPROBABLE(aplicacion) });
    expect(await filasDe(X, bd2)).toEqual(antes);
    expect(await existe(X, bd2)).toBe(true);
    const fallos = errores();
    expect(fallos).toHaveLength(1);
    expect(fallos[0]?.log.level).toBe("ERROR");
    expect(fallos[0]?.details).toMatchObject({ tabla, aplicacion });
    expect(fallos[0]?.error?.code).toBe("42P01");
  });

  it("si falta una tabla, un expediente que ya se sabe en uso también da 503 (la comprobación no se salta) y uno libre también", async () => {
    await sql`INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente)
      VALUES (1, 'DPD-X', ${X})`.execute(bd2.db);
    await sql`DROP TABLE hpst_legacy.tbusuariossubcontratas`.execute(bd2.db);
    app2 = await crear();
    const c = await sesionDe(app2, TRAMITADORA);
    expect((await borrar(app2, c)).statusCode).toBe(503);
    const libre = await app2.inject({
      method: "DELETE",
      url: `${RUTA}/${OTRO}`,
      headers: c,
    });
    expect(libre.statusCode, libre.body).toBe(503);
    expect(await existe(OTRO, bd2)).toBe(true);
  });

  it("si el rol de la web no puede leer una tabla (falta el GRANT SELECT), 503 sin borrar nada; con el GRANT funciona", async () => {
    await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD 'x'`).execute(bd2.db);
    for (const sentencia of [
      `GRANT USAGE ON SCHEMA expedientes, expedientes_legacy, agedys_legacy, gestion_riesgos_legacy, hpst_legacy, noconformidades_legacy, solicitudes_hps_legacy, condor_legacy TO ${ROL}`,
      `GRANT ALL ON ALL TABLES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT ALL ON ALL SEQUENCES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT SELECT ON ALL TABLES IN SCHEMA agedys_legacy, gestion_riesgos_legacy, hpst_legacy, solicitudes_hps_legacy, condor_legacy TO ${ROL}`,
    ]) {
      await sql.raw(sentencia).execute(bd2.db);
    }
    const url = new URL(bd2.url);
    url.username = ROL;
    url.password = "x";
    const dbRol = createDb(url.href);
    app2 = await crear(dbRol);
    try {
      const c = await sesionDe(app2, TRAMITADORA);
      const antes = await filasDe(X, bd2);
      const res = await borrar(app2, c);
      expect(res.statusCode, res.body).toBe(503);
      expect(res.json()).toEqual({ error: NO_COMPROBABLE("No Conformidades") });
      expect(await filasDe(X, bd2)).toEqual(antes);
      expect(errores()).toHaveLength(1);
      expect(errores()[0]?.error?.code).toBe("42501");
      expect(errores()[0]?.details).toMatchObject({
        tabla: "noconformidades_legacy.tbnoconformidades",
      });
      await sql
        .raw(`GRANT SELECT ON noconformidades_legacy.tbnoconformidades TO ${ROL}`)
        .execute(bd2.db);
      const ok = await borrar(app2, c);
      expect(ok.statusCode, ok.body).toBe(200);
    } finally {
      await app2.close();
      await dbRol.destroy();
      app2 = await crear();
    }
  });

  it.each(["condor_legacy.tbsolicitudes", "condor_legacy.tbpeticionessub"])(
    "si el rol de la web no puede leer %s (falta el GRANT SELECT), 503 de Condor sin borrar nada; con el GRANT funciona",
    async (tabla) => {
      await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD 'x'`).execute(bd2.db);
      const otra =
        tabla === "condor_legacy.tbsolicitudes"
          ? "condor_legacy.tbpeticionessub"
          : "condor_legacy.tbsolicitudes";
      for (const sentencia of [
        `GRANT USAGE ON SCHEMA expedientes, expedientes_legacy, agedys_legacy, gestion_riesgos_legacy, hpst_legacy, noconformidades_legacy, solicitudes_hps_legacy, condor_legacy TO ${ROL}`,
        `GRANT ALL ON ALL TABLES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
        `GRANT ALL ON ALL SEQUENCES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
        `GRANT SELECT ON ALL TABLES IN SCHEMA agedys_legacy, gestion_riesgos_legacy, hpst_legacy, noconformidades_legacy, solicitudes_hps_legacy TO ${ROL}`,
        `GRANT SELECT ON ${otra} TO ${ROL}`,
      ]) {
        await sql.raw(sentencia).execute(bd2.db);
      }
      const url = new URL(bd2.url);
      url.username = ROL;
      url.password = "x";
      const dbRol = createDb(url.href);
      app2 = await crear(dbRol);
      try {
        const c = await sesionDe(app2, TRAMITADORA);
        const antes = await filasDe(X, bd2);
        const res = await borrar(app2, c);
        expect(res.statusCode, res.body).toBe(503);
        expect(res.json()).toEqual({ error: NO_COMPROBABLE("Condor") });
        expect(await filasDe(X, bd2)).toEqual(antes);
        expect(errores()).toHaveLength(1);
        expect(errores()[0]?.error?.code).toBe("42501");
        expect(errores()[0]?.details).toMatchObject({ tabla, aplicacion: "Condor" });
        await sql.raw(`GRANT SELECT ON ${tabla} TO ${ROL}`).execute(bd2.db);
        const ok = await borrar(app2, c);
        expect(ok.statusCode, ok.body).toBe(200);
      } finally {
        await app2.close();
        await dbRol.destroy();
        app2 = await crear();
      }
    },
  );
});
