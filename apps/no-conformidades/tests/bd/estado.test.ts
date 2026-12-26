import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calculoAuditoria, calculoProyecto } from "../../src/server/estado.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { EstadoNc } from "../../src/shared/estado.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son del código del Access. «P» es NCProyecto.cls; «A», modNCAuditoriaEstados.bas.
const HOY = "2026-03-15";
const AYER = "2026-03-14";
const MANANA = "2026-03-16";
const ANTES = "2026-01-10";
const APERTURA = "2026-01-02";

type Fila = Record<string, string | number | null>;
/** Una NC y, por cada acción correctiva, sus tareas. */
type Caso = { nc?: Fila; acciones?: Fila[][] };

const ORIGENES = {
  proyecto: {
    calculo: calculoProyecto,
    nc: "tbnoconformidades",
    clave: "idnoconformidad",
    acciones: "tbncaccioncorrectivas",
    tareas: "tbncaccionesrealizadas",
    fija: (id: number): Fila => ({ codigonoconformidad: `NC${id}`, expediente: "EXP-PRUEBA" }),
  },
  auditoria: {
    calculo: calculoAuditoria,
    nc: "tbnoconformidadesauditoria",
    clave: "id",
    acciones: "tbncauditoriaaccioncorrectivas",
    tareas: "tbncauditoriaaccionesrealizadas",
    fija: (): Fila => ({ causaraiz: "Causa de prueba.", requiereaccioncorrectiva: "Sí" }),
  },
};
type Origen = keyof typeof ORIGENES;
const AMBOS = Object.keys(ORIGENES) as Origen[];

let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
});
afterAll(() => bd.cerrar());

const insertar = (tabla: string, fila: Fila) =>
  bd.db
    .withTables<Record<string, Fila>>()
    .insertInto(`noconformidades_legacy.${tabla}`)
    .values(fila)
    .execute();

let ultimo = 1000;
async function crear(origen: Origen, { nc = {}, acciones = [] }: Caso): Promise<number> {
  const o = ORIGENES[origen];
  const id = ++ultimo;
  await insertar(o.nc, {
    [o.clave]: id,
    fechaapertura: APERTURA,
    requierecontroleficacia: "No",
    ...o.fija(id),
    ...nc,
  });
  for (const [i, tareas] of acciones.entries()) {
    const idaccioncorrectiva = id * 10 + i;
    await insertar(o.acciones, {
      idaccioncorrectiva,
      [o.clave]: id,
      accioncorrectiva: `Acción de prueba ${i}`,
    });
    for (const [j, tarea] of tareas.entries()) {
      await insertar(o.tareas, {
        idaccionrealizada: idaccioncorrectiva * 10 + j,
        idaccioncorrectiva,
        ...tarea,
      });
    }
  }
  return id;
}

/** Las fechas, como texto: así no dependen de la zona horaria del equipo. */
async function leer(origen: Origen, id: number, hoy = HOY) {
  return bd.db
    .selectFrom(ORIGENES[origen].calculo(hoy))
    .select(["estado", "abierta"])
    .select(sql<string | null>`fprevcierre::text`.as("fprevcierre"))
    .select(sql<string | null>`fechacierre::text`.as("fechacierre"))
    .where("id", "=", id)
    .executeTakeFirstOrThrow();
}

const sinFechas: Fila = {};
const abierta = (fechafinprevista: string | null): Fila => ({
  fechainicio: ANTES,
  fechafinprevista,
});
const terminada: Fila = { fechainicio: ANTES, fechafinprevista: "2026-02-01", fechafinreal: AYER };
/** Todas las tareas terminadas y control de eficacia descrito. */
const conControl = (nc: Fila): Caso => ({
  nc: { requierecontroleficacia: "Sí", controleficacia: "Control de prueba.", ...nc },
  acciones: [[terminada]],
});

describe.each(AMBOS)("estado de una NC de %s", (origen) => {
  it.each<[string, EstadoNc, Caso]>([
    [
      "borrada gana a todo lo demás (P:488, A:124)",
      "BORRADA",
      { nc: { borrado: -1 }, acciones: [[abierta(AYER)]] },
    ],
    ["sin acciones (P:501, A:128)", "REGISTRADA", {}],
    ["una acción sin tareas (P:507-511, A:130)", "ACSSINTAREAS", { acciones: [[]] }],
    [
      "una acción sin tareas gana a otra con una tarea vencida (P:507-511, A:130)",
      "ACSSINTAREAS",
      { acciones: [[abierta(AYER)], []] },
    ],
    [
      "ninguna tarea tiene fecha de inicio (P:518, A:132)",
      "PLANIFICADA",
      { acciones: [[sinFechas, sinFechas]] },
    ],
    [
      "sin ninguna fecha de inicio, aunque haya vencido (P:518, A:132)",
      "PLANIFICADA",
      { acciones: [[{ fechafinprevista: AYER }]] },
    ],
    [
      "sin ninguna fecha de inicio, aunque haya terminado (P:518, A:132)",
      "PLANIFICADA",
      { acciones: [[{ fechafinreal: AYER }]] },
    ],
    [
      "basta una tarea con fecha de inicio (P:518, A:132)",
      "ENEJECUCION",
      { acciones: [[sinFechas], [abierta(MANANA)]] },
    ],
    [
      "tarea con fin previsto ayer (P:2203, A:238)",
      "ENEJECUCIONFUERADEPLAZO",
      { acciones: [[abierta(AYER)]] },
    ],
    [
      "tarea con fin previsto hoy (P:2203, A:238)",
      "ENEJECUCION",
      { acciones: [[abierta(`${HOY} 00:00:00`)]] },
    ],
    [
      "tarea con fin previsto mañana (P:2203, A:238)",
      "ENEJECUCION",
      { acciones: [[abierta(MANANA)]] },
    ],
    ["tarea sin fin previsto (P:2203, A:238)", "ENEJECUCION", { acciones: [[abierta(null)]] }],
    [
      "una tarea terminada tarde no cuenta como vencida (P:2203, A:238)",
      "ENEJECUCION",
      { acciones: [[terminada], [abierta(MANANA)]] },
    ],
    [
      "con tareas pendientes no se mira el control de eficacia (P:532, A:136)",
      "ENEJECUCION",
      { ...conControl({ fechaprevistacontroleficacia: AYER }), acciones: [[abierta(MANANA)]] },
    ],
    [
      "todo terminado y sin control de eficacia (P:564, A:138)",
      "Cerrada",
      { acciones: [[terminada]] },
    ],
    [
      "requiere control de eficacia, vacío (P:564, A:138)",
      "Cerrada",
      conControl({ requierecontroleficacia: "", fechaprevistacontroleficacia: AYER }),
    ],
    [
      "control de eficacia sin describir, nulo (P:534, A:140)",
      "CERRADAPTECE",
      conControl({ controleficacia: null, fechaprevistacontroleficacia: AYER }),
    ],
    [
      "control de eficacia sin describir, vacío (P:534, A:140)",
      "CERRADAPTECE",
      conControl({ controleficacia: "", fechaprevistacontroleficacia: AYER }),
    ],
    [
      "control de eficacia previsto para ayer (P:540, A:145)",
      "CERRADAPTECECADUCADA",
      conControl({ fechaprevistacontroleficacia: AYER }),
    ],
    [
      "control de eficacia previsto para hoy (P:540, A:145)",
      "CERRADAPTECE",
      conControl({ fechaprevistacontroleficacia: `${HOY} 00:00:00` }),
    ],
    [
      "control de eficacia previsto para mañana (P:540, A:145)",
      "CERRADAPTECE",
      conControl({ fechaprevistacontroleficacia: MANANA }),
    ],
    ["control de eficacia sin fecha prevista (P:546, A:150)", "CERRADAPTECE", conControl({})],
    [
      "control de eficacia no conforme (P:553, A:154)",
      "CERRADACENOCONFORME",
      conControl({ fechacontroleficacia: AYER, conformecontroleficacia: "No" }),
    ],
    [
      "control de eficacia conforme, aunque se hiciera tarde (P:556, A:157)",
      "Cerrada",
      conControl({
        fechaprevistacontroleficacia: ANTES,
        fechacontroleficacia: AYER,
        conformecontroleficacia: "Sí",
      }),
    ],
    [
      "control de eficacia hecho sin decir si es conforme (P:556, A:157)",
      "Cerrada",
      conControl({ fechacontroleficacia: AYER, conformecontroleficacia: null }),
    ],
    [
      "no distingue mayúsculas (Option Compare Database, P:10, A:2)",
      "CERRADACENOCONFORME",
      conControl({
        requierecontroleficacia: "SÍ",
        fechacontroleficacia: AYER,
        conformecontroleficacia: "NO",
      }),
    ],
  ])("%s: %s", async (_regla, estado, caso) => {
    expect((await leer(origen, await crear(origen, caso))).estado).toBe(estado);
  });

  it("depende de la fecha que se le pasa, no de la del servidor", async () => {
    const id = await crear(origen, { acciones: [[abierta(HOY)]] });
    expect((await leer(origen, id, HOY)).estado).toBe("ENEJECUCION");
    expect((await leer(origen, id, MANANA)).estado).toBe("ENEJECUCIONFUERADEPLAZO");
  });

  // constructor.bas:1924-1929 (proyecto) y 1989-1994 (auditoría).
  it.each<[string, boolean, Caso]>([
    ["con una tarea pendiente", true, { acciones: [[terminada], [abierta(MANANA)]] }],
    ["planificada", true, { acciones: [[sinFechas]] }],
    ["con una acción sin tareas y otra pendiente", true, { acciones: [[], [abierta(MANANA)]] }],
    ["borrada", false, { nc: { borrado: -1 }, acciones: [[abierta(MANANA)]] }],
    ["registrada", false, {}],
    ["con acciones sin tareas", false, { acciones: [[]] }],
    ["cerrada pendiente de control de eficacia", false, conControl({})],
  ])("«Abiertas», %s: %s", async (_caso, esperado, caso) => {
    expect((await leer(origen, await crear(origen, caso))).abierta).toBe(esperado);
  });

  // FuncionesGenerales.bas:3583-3591 y 3622-3630; NCProyecto.cls:307 y NCAuditoria.cls:237.
  it.each<[string, string | null, string | null, Caso]>([
    ["sin tareas, ninguna", null, null, { acciones: [[]] }],
    [
      "con una tarea pendiente, solo la prevista: la última de todas",
      MANANA,
      null,
      { acciones: [[terminada], [abierta(MANANA), abierta(ANTES)]] },
    ],
    [
      "todo terminado, el último fin real",
      "2026-02-01",
      AYER,
      { acciones: [[terminada], [{ ...terminada, fechafinreal: ANTES }]] },
    ],
    // SqlPortable.bas:15: solo guarda el día.
    [
      "sin la hora",
      AYER,
      AYER,
      { acciones: [[{ fechafinprevista: `${AYER} 13:30`, fechafinreal: `${AYER} 13:30` }]] },
    ],
  ])("fechas de cierre, %s", async (_caso, fprevcierre, fechacierre, caso) => {
    const id = await crear(origen, {
      ...caso,
      nc: { fprevcierre: "2020-01-01", fechacierre: "2020-01-01" },
    });
    expect(await leer(origen, id)).toMatchObject({ fprevcierre, fechacierre });
  });
});

describe("solo en proyecto", () => {
  it("requiere control de eficacia, nulo: Cerrada (NCProyecto.cls:564)", async () => {
    const id = await crear("proyecto", conControl({ requierecontroleficacia: null }));
    expect((await leer("proyecto", id)).estado).toBe("Cerrada");
  });

  // NCProyecto.cls:508, con la fecha que se recalcula justo antes (NCProyectoOperaciones.cls:1516-1524).
  it.each<[string, EstadoNc, Caso]>([
    ["lo demás terminado", "Cerrada", { acciones: [[terminada], []] }],
    [
      "una fecha de cierre guardada que ya no se sostiene",
      "ACSSINTAREAS",
      { nc: { fechacierre: AYER }, acciones: [[]] },
    ],
  ])("una acción sin tareas y %s: %s", async (_caso, estado, caso) => {
    expect((await leer("proyecto", await crear("proyecto", caso))).estado).toBe(estado);
  });

  it("una NC vinculada tiene el estado de sus propias tareas (Form_FormNCProyectoGeneral.cls:632)", async () => {
    // El alta copia las tareas de la original (FuncionesGenerales.bas:2703-2745) y nada vuelve a sincronizarlas.
    const original = await crear("proyecto", { acciones: [[terminada]] });
    const vinculada = await crear("proyecto", {
      nc: { idncasociada: original },
      acciones: [[abierta(AYER)]],
    });
    expect((await leer("proyecto", original)).estado).toBe("Cerrada");
    expect((await leer("proyecto", vinculada)).estado).toBe("ENEJECUCIONFUERADEPLAZO");
  });
});

describe("solo en auditoría", () => {
  it.each<[string, EstadoNc, Caso]>([
    [
      "no requiere acción correctiva (A:126)",
      "Cerrada",
      { nc: { requiereaccioncorrectiva: "No" } },
    ],
    [
      "borrada que no requiere acción correctiva (A:124)",
      "BORRADA",
      { nc: { requiereaccioncorrectiva: "No", borrado: -1 } },
    ],
    [
      "requiere acción correctiva, nulo (A:126-128)",
      "REGISTRADA",
      { nc: { requiereaccioncorrectiva: null } },
    ],
    [
      "requiere acción correctiva, vacío (A:126-128)",
      "REGISTRADA",
      { nc: { requiereaccioncorrectiva: "" } },
    ],
    [
      "una acción sin tareas y lo demás terminado: aquí no cierra (A:130)",
      "ACSSINTAREAS",
      { acciones: [[terminada], []] },
    ],
  ])("%s: %s", async (_regla, estado, caso) => {
    expect((await leer("auditoria", await crear("auditoria", caso))).estado).toBe(estado);
  });

  it("si no requiere acción correctiva, se cierra el día de apertura; «Abiertas» solo mira las tareas", async () => {
    // NCAuditoria.cls:232 y 296; constructor.bas:1989-1994.
    const id = await crear("auditoria", {
      nc: { requiereaccioncorrectiva: "No" },
      acciones: [[abierta(AYER)]],
    });
    expect(await leer("auditoria", id)).toEqual({
      estado: "Cerrada",
      abierta: true,
      fprevcierre: APERTURA,
      fechacierre: APERTURA,
    });
  });
});

describe("con la semilla", () => {
  let semilla: BdTemporal;
  beforeAll(async () => {
    semilla = await crearBd(true);
    await sembrar(semilla.db, HOY);
  });
  afterAll(() => semilla.cerrar());

  it.each(AMBOS)("da el estado y las fechas escritos a mano en cada NC de %s", async (origen) => {
    const { nc, clave, calculo } = ORIGENES[origen];
    const { rows } = await sql<{ guardado: unknown; calculado: unknown }>`
      SELECT jsonb_build_array(n.${sql.ref(clave)}, n.estado, n.fprevcierre::date, n.fechacierre::date) AS guardado,
        jsonb_build_array(calculo.id, calculo.estado, calculo.fprevcierre, calculo.fechacierre) AS calculado
      FROM ${sql.table(`noconformidades_legacy.${nc}`)} n
      LEFT JOIN ${calculo(HOY)} ON calculo.id = n.${sql.ref(clave)}`.execute(semilla.db);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.calculado)).toEqual(rows.map((r) => r.guardado));
  });

  it("filtra, cuenta y pagina en la base, y no cambia lo guardado", async () => {
    // Un mes después, lo que estaba en plazo ha vencido.
    const consulta = semilla.db
      .selectFrom(calculoProyecto("2026-04-20"))
      .where("estado", "=", "ENEJECUCIONFUERADEPLAZO");
    const total = await consulta.select((eb) => eb.fn.countAll<string>().as("n")).execute();
    const pagina = await consulta.select("id").orderBy("id").limit(2).offset(1).execute();
    expect(total).toEqual([{ n: "5" }]);
    expect(pagina).toEqual([{ id: 5 }, { id: 6 }]);
    const { rows } = await sql`
      SELECT idnoconformidad AS id, estado FROM noconformidades_legacy.tbnoconformidades
      WHERE idnoconformidad IN (4, 5, 6) ORDER BY 1`.execute(semilla.db);
    expect(rows).toEqual([4, 5, 6].map((id) => ({ id, estado: "ENEJECUCION" })));
  });
});
