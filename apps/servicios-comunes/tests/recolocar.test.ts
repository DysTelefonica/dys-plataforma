import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { actorDePersona } from "../src/server/reglas.js";
import { informeSchema } from "../src/shared/informe.js";
import { COLUMNAS, type Columna, ETIQUETA_COLUMNA } from "../src/shared/tablero.js";
import { APLICACIONES } from "./ayudas.js";
import { type Abierto, abrirBanco } from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, type Quien, vaciar } from "./tablero-ayudas.js";

/*
 * Recolocar: la administración general mueve una tarea a cualquier columna, avisando de lo que falta.
 * Todo pasa por la API, como la usa la pantalla; el estado que se prepara también.
 */

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let t: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  a = await abrirBanco(bd);
  t = atajos(a.banco);
});
afterEach(async () => {
  await a.cerrar();
});

const HOY = "2026-12-15";
const SIN_FICHA = "Aprobada por administración, sin ficha.";
const AVISO = {
  fecha: "La tarea no tiene fecha prevista.",
  issue: "La ronda en curso no tiene ninguna issue vinculada.",
  pr: "La ronda en curso no tiene ninguna PR vinculada.",
  sinDireccion:
    "La aplicación no tiene configurada la dirección de su versión: no se guarda la versión probada.",
  sinVersion: "No se pudo leer la versión desplegada: no se guarda la versión probada.",
  fichaAprobada: "La última ronda no tiene ficha de prueba aprobada.",
  ficha: "La última ronda no tiene ficha de prueba.",
};

const recolocar = (
  id: number,
  de: Columna,
  destino: Columna,
  extra: object = {},
  quien: Quien = "admin",
) => a.banco.pedir(quien, "POST", `/api/tareas/${id}/recolocar`, { de, a: destino, ...extra });

const detalle = (id: number) => t.detalle(id);
const columnaDe = async (id: number) => (await detalle(id)).columna as Columna;

/** Todo lo guardado, para comprobar que un rechazo no cambia nada. */
const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos"].map(
        async (tabla) =>
          (await sql.raw(`SELECT * FROM desarrollo.${tabla} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

/** Una tarea de `app` en la columna pedida, por el camino normal (y «descartada» por su ruta). */
async function tareaEn(columna: Columna, app: "alfa" | "beta" = "alfa"): Promise<number> {
  if (app === "alfa" && columna !== "descartada") return t.en(columna);
  const id = await t.alta("admin", { aplicacion: app });
  if (columna === "descartada") {
    await a.banco.pedir("admin", "POST", `/api/tareas/${id}/descartar`, { motivo: "No procede." });
  } else if (columna !== "backlog") {
    await t.planificar(id);
    if (columna !== "planificada") await t.issue(id, 100);
  }
  return id;
}

const ultimoMovimiento = async (id: number) => (await detalle(id)).movimientos.at(-1);

describe("recolocar: la administración general a cualquier columna (S1)", () => {
  it("de cada columna a cada una de las otras: 200, queda en el destino y en el historial", async () => {
    for (const origen of COLUMNAS) {
      for (const destino of COLUMNAS.filter((c) => c !== origen)) {
        const id = await tareaEn(origen);
        const res = await recolocar(id, origen, destino);
        expect(res.statusCode, `${origen} → ${destino}: ${res.body}`).toBe(200);
        expect(res.json().columna).toBe(destino);
        expect(Array.isArray(res.json().avisos)).toBe(true);
        const m = await ultimoMovimiento(id);
        expect(m, `${origen} → ${destino}`).toMatchObject({
          tipo: "recolocar",
          autor: "Persona Prueba02",
          actor: null,
          de: origen,
          a: destino,
        });
        expect(m?.momento).toBe(a.reloj.actual.toISOString());
        expect(await columnaDe(id)).toBe(destino);
      }
    }
  }, 180_000);

  it.each(COLUMNAS)("a la misma columna («%s»): 409 y no cambia nada", async (columna) => {
    const id = await tareaEn(columna);
    const antes = await foto();
    const res = await recolocar(id, columna, columna);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe(`La tarea ya está en «${ETIQUETA_COLUMNA[columna]}».`);
    expect(await foto()).toBe(antes);
  });

  it("si la aplicación ya no está configurada, 409 y no cambia nada", async () => {
    const id = await tareaEn("backlog");
    await a.cerrar();
    a = await abrirBanco(bd, { aplicaciones: APLICACIONES.filter((x) => x.clave !== "alfa") });
    t = atajos(a.banco);
    const antes = await foto();
    const res = await recolocar(id, "backlog", "planificada");
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("ya no está configurada");
    expect(await foto()).toBe(antes);
  });

  it("los pasos normales siguen como estaban: desde aprobada, por sus rutas, sigue siendo 409", async () => {
    const id = await tareaEn("aprobada");
    const antes = await foto();
    const res = await a.banco.pedir("admin", "POST", `/api/tareas/${id}/descartar`, {
      motivo: "Ya no.",
    });
    expect(res.statusCode).toBe(409);
    expect(await foto()).toBe(antes);
  });
});

describe("recolocar: quién puede (S1, S15)", () => {
  const PERSONAS_SIN_PERMISO: [Quien, "alfa" | "beta", number][] = [
    ["alfa", "alfa", 403],
    ["alfa2", "alfa", 403],
    ["alfa", "beta", 404],
    ["beta", "beta", 403],
    ["beta", "alfa", 404],
    ["sinPapel", "alfa", 403],
    ["sinPapel", "beta", 403],
    ["otroPermiso", "alfa", 403],
  ];

  it.each(PERSONAS_SIN_PERMISO)(
    "%s sobre una tarea de %s: %i y no cambia nada",
    async (quien, app, estado) => {
      const id = await tareaEn("backlog", app);
      const antes = await foto();
      const res = await recolocar(id, "backlog", "planificada", {}, quien);
      expect(res.statusCode).toBe(estado);
      expect(await foto()).toBe(antes);
    },
  );

  it("la administración recoloca tareas de las dos aplicaciones", async () => {
    for (const app of ["alfa", "beta"] as const) {
      const id = await tareaEn("backlog", app);
      expect((await recolocar(id, "backlog", "descartada")).statusCode).toBe(200);
    }
  });

  it.each([
    ["solo leer", ["leer"]],
    ["actualizar", ["leer", "actualizar"]],
    ["todos los alcances", ["leer", "actualizar", "administrar"]],
  ] as const)(
    "una máquina con %s: 403 porque la ruta es solo de personas, y no cambia nada",
    async (_nombre, alcances) => {
      const id = await tareaEn("backlog");
      const antes = await foto();
      const cliente = await a.darDeAlta(`ia-${alcances.length}`, [...alcances]);
      const res = await a.api(cliente.token, "POST", `/api/tareas/${id}/recolocar`, {
        de: "backlog",
        a: "planificada",
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "Esta operación es solo para personas." });
      expect(await foto()).toBe(antes);
    },
  );

  it.each(["ver", "actuar"] as const)(
    "quien suplanta en modo «%s» no puede: 403 y no cambia nada",
    async (modo) => {
      const id = await tareaEn("backlog");
      const antes = await foto();
      const suplantacion = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09", modo };
      const cabeceras = { "x-confirmar-actuar": "1" };
      const como = (quien: Quien) =>
        a.banco.pedir(
          quien,
          "POST",
          `/api/tareas/${id}/recolocar`,
          { de: "backlog", a: "planificada" },
          { pase: { suplantacion }, cabeceras },
        );
      expect((await como("alfa")).statusCode).toBe(403);
      // A otra persona de la administración no se la puede suplantar: el pase no vale.
      expect((await como("admin")).statusCode).toBe(401);
      expect(await foto()).toBe(antes);
    },
  );

  it("la regla lo niega durante cualquier suplantación, aunque el pase la dejara pasar", () => {
    const admin = {
      usuarioId: "1",
      nombre: "Persona Prueba02",
      adminGeneral: true,
      permisosPorAplicacion: {},
    };
    const aplicaciones = APLICACIONES as unknown as Parameters<typeof actorDePersona>[1];
    expect(actorDePersona(admin, aplicaciones).puede("recolocar", "alfa")).toBe(true);
    for (const modo of ["ver", "actuar"] as const) {
      const suplantacion = {
        actor: { id: "900", nombre: "Persona Prueba09" },
        sujeto: { id: admin.usuarioId, nombre: admin.nombre },
        modo,
      };
      expect(
        actorDePersona({ ...admin, suplantacion }, aplicaciones).puede("recolocar", "alfa"),
        modo,
      ).toBe(false);
    }
  });
});

describe("recolocar: la petición (S13)", () => {
  it("la tarea ya no está donde la vio la persona: 409 sin cambios, aunque el destino sea válido", async () => {
    const id = await tareaEn("planificada");
    const antes = await foto();
    const res = await recolocar(id, "backlog", "desarrollo");
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe("La tarea ya no está en «Propuestas»: está en «Planificadas».");
    expect(await foto()).toBe(antes);
  });

  it.each([
    ["sin `de`", { a: "planificada" }],
    ["sin `a`", { de: "backlog" }],
    ["una columna que no existe", { de: "backlog", a: "otra" }],
    ["un campo de más", { de: "backlog", a: "planificada", fecha: "2027-01-01" }],
    ["un motivo vacío", { de: "backlog", a: "planificada", motivo: "  " }],
    [
      "un motivo de más de 1000 caracteres",
      { de: "backlog", a: "planificada", motivo: "x".repeat(1001) },
    ],
  ])("%s: 400 y no cambia nada", async (_caso, cuerpo) => {
    const id = await tareaEn("backlog");
    const antes = await foto();
    const res = await a.banco.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, cuerpo);
    expect(res.statusCode).toBe(400);
    expect(await foto()).toBe(antes);
  });

  it("una tarea que no existe: 404", async () => {
    expect((await recolocar(999, "backlog", "planificada")).statusCode).toBe(404);
  });
});

describe("recolocar: avisa de lo que falta y lo deja escrito (S2)", () => {
  const avisos = async (id: number, de: Columna, destino: Columna, extra: object = {}) => {
    const res = await recolocar(id, de, destino, extra);
    expect(res.statusCode, res.body).toBe(200);
    return res.json().avisos as string[];
  };

  it("planificada: sin fecha prevista avisa; con ella, no", async () => {
    const sin = await tareaEn("backlog");
    expect(await avisos(sin, "backlog", "planificada")).toEqual([AVISO.fecha]);
    const con = await tareaEn("planificada");
    await recolocar(con, "planificada", "backlog");
    expect(await avisos(con, "backlog", "planificada")).toEqual([]);
  });

  it("desarrollo: sin issue en la ronda abierta avisa; con ella, no", async () => {
    const sin = await tareaEn("backlog");
    expect(await avisos(sin, "backlog", "desarrollo")).toEqual([AVISO.issue]);
    const con = await tareaEn("prueba");
    expect(await avisos(con, "prueba", "desarrollo")).toEqual([]);
  });

  it("prueba: avisa de la PR que falta y de la versión que no se puede guardar", async () => {
    const sin = await tareaEn("backlog");
    expect(await avisos(sin, "backlog", "prueba")).toEqual([AVISO.pr]);

    const conIssue = await tareaEn("planificada");
    await t.issue(conIssue, 100);
    a.banco.version.actual = null;
    expect(await avisos(conIssue, "desarrollo", "prueba")).toEqual([AVISO.pr, AVISO.sinVersion]);
    a.banco.version.actual = "v1";

    const sinDireccion = await tareaEn("desarrollo", "beta");
    await t.pr(sinDireccion, 200);
    expect(await avisos(sinDireccion, "desarrollo", "prueba")).toEqual([AVISO.sinDireccion]);

    const completa = await tareaEn("desarrollo");
    expect(await avisos(completa, "desarrollo", "prueba")).toEqual([]);
  });

  it("aprobada y rechazada: avisan si la última ronda no tiene ficha (para aprobada, aprobada)", async () => {
    const sinRondas = await tareaEn("backlog");
    expect(await avisos(sinRondas, "backlog", "aprobada")).toEqual([AVISO.fichaAprobada]);
    const sinFicha = await tareaEn("prueba");
    expect(await avisos(sinFicha, "prueba", "rechazada")).toEqual([AVISO.ficha]);
    const rechazada = await tareaEn("rechazada");
    expect(await avisos(rechazada, "rechazada", "aprobada")).toEqual([AVISO.fichaAprobada]);
    const aprobada = await tareaEn("aprobada");
    expect(await avisos(aprobada, "aprobada", "rechazada")).toEqual([]);
  });

  it("propuestas y descartadas no avisan de nada", async () => {
    const id = await tareaEn("desarrollo");
    expect(await avisos(id, "desarrollo", "descartada")).toEqual([]);
    expect(await avisos(id, "descartada", "backlog")).toEqual([]);
  });

  it("el movimiento lleva los avisos, el motivo y quién y cuándo; sin motivo ni avisos, texto vacío", async () => {
    const id = await tareaEn("backlog");
    await recolocar(id, "backlog", "planificada", { motivo: "Lo pide la dirección." });
    expect((await ultimoMovimiento(id))?.texto).toBe(
      `Avisos: ${AVISO.fecha} Motivo: Lo pide la dirección.`,
    );
    await recolocar(id, "planificada", "descartada");
    expect((await ultimoMovimiento(id))?.texto).toBe("");
  });

  it("no exige nada de lo que el paso normal exige: sin issue, sin PR, sin fecha", async () => {
    const id = await tareaEn("backlog");
    expect((await recolocar(id, "backlog", "prueba")).statusCode).toBe(200);
    expect((await recolocar(id, "prueba", "rechazada")).statusCode).toBe(200);
    expect((await recolocar(id, "rechazada", "planificada")).statusCode).toBe(200);
  });
});

describe("recolocar: la ronda abierta (S3, S4, S12)", () => {
  it("sin rondas, a desarrollo abre la ronda 1 vacía; a prueba la abre con la versión y la fecha de realización", async () => {
    const dev = await tareaEn("backlog");
    await recolocar(dev, "backlog", "desarrollo");
    const d = await detalle(dev);
    expect(d.rondas).toHaveLength(1);
    expect(d.rondas[0]).toMatchObject({
      numero: 1,
      issues: [],
      prs: [],
      version: null,
      ficha: null,
      cerrada: null,
    });
    expect(d.fechaRealizacion).toBeNull();
    expect((await ultimoMovimiento(dev))?.ronda).toBe(1);

    const prueba = await tareaEn("backlog");
    await recolocar(prueba, "backlog", "prueba");
    const p = await detalle(prueba);
    expect(p.rondas[0]).toMatchObject({ numero: 1, version: "v1", ficha: null, cerrada: null });
    expect(p.fechaRealizacion).toBe(HOY);
  });

  it("con la última ronda cerrada por su ficha, abre otra y no toca la anterior", async () => {
    for (const destino of ["desarrollo", "prueba"] as const) {
      const id = await tareaEn("aprobada");
      const antes = (await detalle(id)).rondas[0];
      const dia = (await detalle(id)).fechaRealizacion;
      expect((await recolocar(id, "aprobada", destino)).statusCode).toBe(200);
      const d = await detalle(id);
      expect(d.rondas).toHaveLength(2);
      expect(d.rondas[0]).toEqual(antes);
      expect(d.rondas[1]).toMatchObject({
        numero: 2,
        issues: [],
        prs: [],
        ficha: null,
        cerrada: null,
      });
      expect(d.rondas[1]?.version).toBe(destino === "prueba" ? "v1" : null);
      // La fecha de realización solo se pone si estaba vacía.
      expect(d.fechaRealizacion).toBe(dia);
    }
  });

  it("después, los pasos normales funcionan en la ronda nueva: issue, PR, prueba y ficha", async () => {
    const id = await tareaEn("aprobada");
    await recolocar(id, "aprobada", "desarrollo");
    await t.issue(id, 101);
    await t.pr(id, 201);
    await t.aPrueba(id);
    await t.ficha(id, { resultado: "aprobada", probado: "Probado otra vez." });
    const d = await detalle(id);
    expect(d.columna).toBe("aprobada");
    expect(d.rondas[0]?.issues.map((v: { numero: number }) => v.numero)).toEqual([100]);
    expect(d.rondas[1]?.issues.map((v: { numero: number }) => v.numero)).toEqual([101]);
    expect(d.rondas[1]?.ficha?.resultado).toBe("aprobada");
    expect(d.aprobadaSinFicha).toBe(false);
  });

  it("a prueba desde aprobada: se puede vincular una PR y enviar la ficha de la ronda nueva", async () => {
    const id = await tareaEn("aprobada");
    await recolocar(id, "aprobada", "prueba");
    await t.pr(id, 202);
    await t.ficha(id, { resultado: "rechazada", probado: "Algo.", mal: "Falla." });
    const d = await detalle(id);
    expect(d.columna).toBe("rechazada");
    expect(d.rondas[1]).toMatchObject({ numero: 2 });
    expect(d.rondas[1]?.prs.map((v: { numero: number }) => v.numero)).toEqual([202]);
  });

  it("entre desarrollo y prueba la ronda sigue abierta y es la misma", async () => {
    const id = await tareaEn("desarrollo");
    await recolocar(id, "desarrollo", "prueba");
    await recolocar(id, "prueba", "desarrollo");
    await recolocar(id, "desarrollo", "prueba");
    const d = await detalle(id);
    expect(d.rondas).toHaveLength(1);
    expect(d.rondas[0]?.cerrada).toBeNull();
    expect(d.rondas[0]?.version).toBe("v1");
  });

  it("si al volver a prueba no se lee la versión, no queda la de la entrada anterior", async () => {
    const id = await tareaEn("desarrollo");
    await recolocar(id, "desarrollo", "prueba");
    expect((await detalle(id)).rondas[0]?.version).toBe("v1");
    await recolocar(id, "prueba", "desarrollo");
    a.banco.version.actual = null;
    try {
      await recolocar(id, "desarrollo", "prueba");
    } finally {
      a.banco.version.actual = "v1";
    }
    expect((await detalle(id)).rondas[0]?.version).toBeNull();
  });

  it("al sacar la tarea de desarrollo o prueba, la ronda queda cerrada con el momento y el motivo, y conserva todo", async () => {
    const id = await tareaEn("prueba");
    const antes = (await detalle(id)).rondas[0];
    a.reloj.actual = new Date("2026-12-16T09:00:00.000Z");
    await recolocar(id, "prueba", "planificada", { motivo: "Se aparca." });
    const r = (await detalle(id)).rondas[0];
    expect(r?.cerrada).toEqual({
      en: "2026-12-16T09:00:00.000Z",
      motivo: "Cerrada al mover la tarea a «Planificadas». Motivo: Se aparca.",
    });
    expect({ ...r, cerrada: null }).toEqual({ ...antes, cerrada: null });
    expect(r?.ficha).toBeNull();

    const sinMotivo = await tareaEn("desarrollo");
    await recolocar(sinMotivo, "desarrollo", "rechazada");
    expect((await detalle(sinMotivo)).rondas[0]?.cerrada?.motivo).toBe(
      "Cerrada al mover la tarea a «Rechazadas».",
    );
  });

  it("una ronda cerrada por un salto no se reabre: volver a desarrollo abre otra", async () => {
    const id = await tareaEn("desarrollo");
    await recolocar(id, "desarrollo", "planificada");
    await recolocar(id, "planificada", "desarrollo");
    const d = await detalle(id);
    expect(d.rondas.map((r: { numero: number }) => r.numero)).toEqual([1, 2]);
    expect(d.rondas[0]?.cerrada).not.toBeNull();
    expect(d.rondas[1]?.cerrada).toBeNull();
    expect(d.rondas[0]?.issues).toHaveLength(1);
  });

  it("una ronda cerrada por un salto está cerrada: no se quitan sus vínculos y la administración puede añadir uno olvidado", async () => {
    const id = await tareaEn("desarrollo");
    await recolocar(id, "desarrollo", "planificada");
    const vinculo = (await detalle(id)).rondas[0]?.issues[0];
    const quitar = await a.banco.pedir(
      "admin",
      "POST",
      `/api/tareas/${id}/vinculos/${vinculo?.id}/quitar`,
      {
        motivo: "Error.",
      },
    );
    expect(quitar.statusCode).toBe(409);
    const tarde = (cuerpo: object) =>
      a.banco.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, cuerpo);
    const res = await tarde({ tipo: "pr", numero: 300, ronda: 1, motivo: "Se olvidó." });
    expect(res.statusCode).toBe(201);
    expect((await detalle(id)).rondas[0]?.prs.map((v: { numero: number }) => v.numero)).toEqual([
      200, 300,
    ]);
  });

  it("si una ronda cerrada fuera la última con la tarea en desarrollo o prueba, los pasos normales no la usan", async () => {
    const cerrar = (id: number) =>
      sql`UPDATE desarrollo.rondas SET cerrada_en = now(), cerrada_motivo = 'x' WHERE tarea_id = ${id}`.execute(
        bd.db,
      );
    const enDesarrollo = await tareaEn("desarrollo");
    await cerrar(enDesarrollo);
    const enPrueba = await tareaEn("prueba");
    await cerrar(enPrueba);
    const antes = await foto();
    const vinculo = (await detalle(enDesarrollo)).rondas[0]?.issues[0];
    const post = (id: number, ruta: string, cuerpo: object) =>
      a.banco.pedir("admin", "POST", `/api/tareas/${id}/${ruta}`, cuerpo);
    expect((await post(enDesarrollo, "vinculos", { tipo: "pr", numero: 9 })).statusCode).toBe(409);
    expect(
      (await post(enDesarrollo, "vinculos/" + vinculo?.id + "/quitar", { motivo: "x" })).statusCode,
    ).toBe(409);
    expect((await post(enDesarrollo, "mover", { a: "prueba" })).statusCode).toBe(422);
    expect(
      (await post(enPrueba, "ficha", { ronda: 1, resultado: "aprobada", probado: "Bien." }))
        .statusCode,
    ).toBe(409);
    expect(await foto()).toBe(antes);
  });
});

describe("recolocar: el informe (S5, S11)", () => {
  const informe = async (consulta = "?desde=2026-12-01&hasta=2026-12-20") => {
    const res = await a.banco.pedir("admin", "GET", `/api/informe${consulta}`);
    expect(res.statusCode).toBe(200);
    return informeSchema.parse(res.json());
  };
  const el = (dia: string) => {
    a.reloj.actual = new Date(`${dia}T10:00:00Z`);
  };
  // Las tareas se crean antes que cualquier salto de estas pruebas.
  beforeEach(() => el("2026-12-01"));
  const lunes = (i: Awaited<ReturnType<typeof informe>>, dia: string) =>
    i.semanas.find((s) => s.semana === dia);

  it("aprobada por salto: cuenta como hecha el día del salto, con su propia cuenta y su etiqueta", async () => {
    const id = await tareaEn("backlog");
    el("2026-12-10");
    await recolocar(id, "backlog", "aprobada");
    const i = await informe();
    expect(i.resumen).toMatchObject({ hechas: 1, hechasSinFicha: 1, enCurso: 0 });
    expect(i.hecho.map((x) => [x.id, x.fechaAprobacion, x.aprobadaSinFicha])).toEqual([
      [id, "2026-12-10", true],
    ]);
    expect(lunes(i, "2026-12-07")?.aprobadas).toBe(1);
    expect(i.porAplicacion.find((x) => x.clave === "alfa")).toMatchObject({
      hechas: 1,
      hechasSinFicha: 1,
    });
    expect((await ultimoMovimiento(id))?.texto).toBe(`${SIN_FICHA} Avisos: ${AVISO.fichaAprobada}`);
    expect((await detalle(id)).aprobadaSinFicha).toBe(true);
  });

  it("aprobada por ficha y devuelta a desarrollo: ya no está hecha, ni en la fecha ni en las semanas", async () => {
    const id = await tareaEn("aprobada");
    el("2026-12-12");
    await recolocar(id, "aprobada", "desarrollo");
    const i = await informe();
    expect(i.resumen).toMatchObject({ hechas: 0, hechasSinFicha: 0, enCurso: 1 });
    expect(i.hecho).toEqual([]);
    expect(i.enCurso.map((x) => [x.id, x.fechaAprobacion])).toEqual([[id, null]]);
    expect(i.semanas.reduce((n, s) => n + s.aprobadas, 0)).toBe(0);
    expect(i.semanas.at(-1)?.pendientes).toBe(1);
  });

  it("devuelta y aprobada otra vez por salto: la fecha es la del último ingreso", async () => {
    const id = await tareaEn("aprobada");
    el("2026-12-12");
    await recolocar(id, "aprobada", "desarrollo");
    el("2026-12-18");
    await recolocar(id, "desarrollo", "aprobada");
    const i = await informe();
    expect(i.hecho.map((x) => [x.fechaAprobacion, x.aprobadaSinFicha])).toEqual([
      ["2026-12-18", true],
    ]);
    expect(i.resumen).toMatchObject({ hechas: 1, hechasSinFicha: 1 });
  });

  it("aprobada por ficha, a rechazada y otra vez a aprobada por salto: fecha del salto, y sigue habiendo ficha aprobada", async () => {
    const id = await tareaEn("aprobada");
    el("2026-12-19");
    await recolocar(id, "aprobada", "rechazada");
    el("2026-12-20");
    await recolocar(id, "rechazada", "aprobada");
    const i = await informe();
    expect(i.hecho.map((x) => [x.fechaAprobacion, x.aprobadaSinFicha])).toEqual([
      ["2026-12-20", false],
    ]);
    expect(i.resumen).toMatchObject({ hechas: 1, hechasSinFicha: 0 });
  });

  it("descartada y devuelta: no cuenta como descartada; descartada por salto, con su fecha", async () => {
    const id = await tareaEn("backlog");
    await a.banco.pedir("admin", "POST", `/api/tareas/${id}/descartar`, { motivo: "No procede." });
    el("2026-12-11");
    await recolocar(id, "descartada", "backlog");
    let i = await informe();
    expect(i.resumen.descartadas).toBe(0);
    expect(i.semanas.reduce((n, s) => n + s.descartadas, 0)).toBe(0);
    expect(i.resumen.propuestas).toBe(1);

    el("2026-12-17");
    await recolocar(id, "backlog", "descartada");
    i = await informe();
    expect(i.resumen.descartadas).toBe(1);
    expect(lunes(i, "2026-12-14")?.descartadas).toBe(1);
  });

  it("lo creado por el camino normal da el mismo informe: ni aprobadas sin ficha ni cambios en las fechas", async () => {
    const id = await tareaEn("backlog");
    await t.planificar(id);
    await t.issue(id, 1);
    await t.pr(id, 2);
    await t.aPrueba(id);
    el("2026-12-10");
    await t.ficha(id, { resultado: "aprobada", probado: "Bien." });
    const i = await informe();
    expect(i.resumen).toMatchObject({ hechas: 1, hechasSinFicha: 0 });
    expect(i.hecho.map((x) => [x.fechaAprobacion, x.aprobadaSinFicha])).toEqual([
      ["2026-12-10", false],
    ]);
  });

  it("el resumen de la tarea dice si está aprobada sin ficha, solo mientras lo está", async () => {
    const id = await tareaEn("rechazada");
    expect((await detalle(id)).aprobadaSinFicha).toBe(false);
    await recolocar(id, "rechazada", "aprobada");
    const lista = await a.banco.pedir("admin", "GET", "/api/tareas?columna=aprobada");
    expect(lista.json().map((x: { aprobadaSinFicha: boolean }) => x.aprobadaSinFicha)).toEqual([
      true,
    ]);
    await recolocar(id, "aprobada", "rechazada");
    expect((await detalle(id)).aprobadaSinFicha).toBe(false);
  });
});
