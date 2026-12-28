import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import type { Columna } from "../src/shared/tablero.js";
import { type Abierto, abrirBanco } from "./maquinas-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  PNG,
  type Quien,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * Editar el título, la descripción y la pantalla de una tarea: quien la propuso con su cuenta mientras está en
 * «Propuestas» (y aún tramita la aplicación), la administración general mientras no esté en «Aprobadas» ni
 * «Descartadas». Nunca una máquina. Todo por la API, como el navegador.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  ({ banco: b, cerrar } = await crearBanco(bd));
  a = atajos(b);
});
afterEach(async () => {
  await cerrar();
});

const SOLO_EDICION = "Solo puede editarla quien la propuso o la administración general.";
const SOLO_PERSONAS = "Esta operación es solo para personas.";
const ACTOR = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };
const suplantando = (modo: "ver" | "actuar", confirmar = true) => ({
  pase: { suplantacion: { ...ACTOR, modo } },
  ...(confirmar && { cabeceras: { "x-confirmar-actuar": "1" } }),
});

type Texto = { titulo: string; descripcion: string; pantalla: string };
const NUEVO: Texto = {
  titulo: "Filtro por estado y fecha",
  descripcion: "Quiero filtrar la bandeja por estado y por fecha.\nSegunda línea.",
  pantalla: "Bandeja de entrada",
};

const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos", "pantallazos"].map(
        async (t) =>
          (await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

const textoDe = (d: Texto): Texto => ({
  titulo: d.titulo,
  descripcion: d.descripcion,
  pantalla: d.pantalla,
});
const ver = async (id: number) => (await b.pedir("admin", "GET", `/api/tareas/${id}`)).json();

/** Edita como lo hace la pantalla: lo nuevo y, en `antes`, lo que se vio (por defecto, lo que hay ahora). */
async function editar(
  id: number,
  quien: Quien,
  nuevo: Partial<Texto> = { titulo: NUEVO.titulo },
  extra: Parameters<Banco["pedir"]>[4] = {},
  visto?: Texto,
) {
  const antes = visto ?? textoDe(await ver(id));
  return b.pedir(quien, "PUT", `/api/tareas/${id}`, { ...antes, ...nuevo, antes }, extra);
}

/** Lleva la tarea a otra columna con el salto de la administración (no exige nada). */
async function llevar(id: number, columna: Columna) {
  if (columna === "backlog") return;
  const res = await b.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, {
    de: "backlog",
    a: columna,
  });
  if (res.statusCode !== 200) throw new Error(`recolocar: ${res.statusCode} ${res.body}`);
}

const movimientos = async (id: number, tipo = "editar") =>
  (
    await sql<{
      autor: string;
      actor: string | null;
      texto: string;
      de: string | null;
      a: string | null;
      ronda: number | null;
    }>`
      SELECT autor, actor, texto, de, a, ronda FROM desarrollo.movimientos
      WHERE tarea_id = ${id} AND tipo = ${tipo} ORDER BY id`.execute(bd.db)
  ).rows;

const COLUMNAS_NO_FINALES: Columna[] = [
  "backlog",
  "planificada",
  "desarrollo",
  "prueba",
  "rechazada",
];
const COLUMNAS_FINALES: Columna[] = ["aprobada", "descartada"];

describe("quien propuso la tarea, en «Propuestas»", () => {
  it("cambia título, descripción y pantalla; queda un movimiento «editar» con lo de antes", async () => {
    const id = await a.alta("alfa", { pantalla: "Pantalla vieja" });
    const antes = await ver(id);
    const res = await editar(id, "alfa", NUEVO);
    expect(res.statusCode).toBe(200);
    const d = res.json();
    expect(textoDe(d)).toEqual(NUEVO);
    expect(d.columna).toBe("backlog");
    expect(d.esMia).toBe(true);
    expect(d.solicitantes).toEqual(antes.solicitantes);
    expect(new Date(d.actualizadaEn).getTime()).toBeGreaterThanOrEqual(
      new Date(antes.actualizadaEn).getTime(),
    );
    const m = await movimientos(id);
    expect(m).toEqual([
      {
        autor: PERSONAS.alfa.nombre,
        actor: null,
        de: null,
        a: null,
        ronda: null,
        texto: `Título anterior: ${antes.titulo}\nDescripción anterior: ${antes.descripcion}\nPantalla anterior: Pantalla vieja`,
      },
    ]);
    // El movimiento sale en el detalle, con quién y cuándo.
    const enDetalle = d.movimientos.filter((x: { tipo: string }) => x.tipo === "editar");
    expect(enDetalle).toHaveLength(1);
    expect(enDetalle[0].autor).toBe(PERSONAS.alfa.nombre);
    expect(typeof enDetalle[0].momento).toBe("string");
  });

  it("solo lleva lo que cambió; una pantalla que estaba vacía se dice así", async () => {
    const id = await a.alta("alfa");
    const antes = await ver(id);
    expect((await editar(id, "alfa", { titulo: "Otro título" })).statusCode).toBe(200);
    expect((await editar(id, "alfa", { pantalla: "Listado" })).statusCode).toBe(200);
    expect((await movimientos(id)).map((m) => m.texto)).toEqual([
      `Título anterior: ${antes.titulo}`,
      "Pantalla anterior: (vacía)",
    ]);
    // Una edición, un movimiento; lo demás de la tarea no cambia.
    expect(textoDe(await ver(id))).toEqual({
      titulo: "Otro título",
      descripcion: antes.descripcion,
      pantalla: "Listado",
    });
  });

  it("una pantalla se puede dejar vacía", async () => {
    const id = await a.alta("alfa", { pantalla: "Listado" });
    const res = await editar(id, "alfa", { pantalla: "" });
    expect([res.statusCode, res.json().pantalla]).toEqual([200, ""]);
    expect((await movimientos(id)).map((m) => m.texto)).toEqual(["Pantalla anterior: Listado"]);
  });

  it.each([
    "planificada",
    "desarrollo",
    "prueba",
    "rechazada",
    "aprobada",
    "descartada",
  ] as Columna[])(
    "fuera de «Propuestas» (%s): 409, dice dónde está y que puede comentar; nada cambia",
    async (columna) => {
      const id = await a.alta("alfa");
      await llevar(id, columna);
      const antes = await foto();
      const res = await editar(id, "alfa");
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatch(
        /^La tarea ya está en «.+»: ya no se puede editar, pero puede añadir un comentario\.$/,
      );
      expect(res.json().error).toContain(
        `«${{ planificada: "Planificadas", desarrollo: "En desarrollo", prueba: "Para prueba", rechazada: "Rechazadas", aprobada: "Aprobadas", descartada: "Descartadas" }[columna as string]}»`,
      );
      expect(await foto()).toBe(antes);
    },
  );
});

describe("quien no la propuso", () => {
  it("otra persona de la misma aplicación: 403 con la frase y no cambia nada (también fuera de «Propuestas»)", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const res = await editar(id, "alfa2");
    expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_EDICION }]);
    await llevar(id, "prueba");
    const despues = await foto();
    const res2 = await editar(id, "alfa2");
    expect([res2.statusCode, res2.json()]).toEqual([403, { error: SOLO_EDICION }]);
    expect(await foto()).toBe(despues);
    expect(antes).not.toBe(despues);
  });

  it("dos personas con el mismo nombre no se confunden: decide la cuenta", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const homonima = await editar(id, "alfa2", undefined, {
      pase: { nombre: PERSONAS.alfa.nombre },
    });
    expect([homonima.statusCode, homonima.json()]).toEqual([403, { error: SOLO_EDICION }]);
    expect(await foto()).toBe(antes);
    // Y quien propuso, con otro nombre en su pase, sigue siendo quien propuso.
    const cambiada = await editar(id, "alfa", undefined, { pase: { nombre: "Persona Prueba99" } });
    expect(cambiada.statusCode).toBe(200);
    expect((await movimientos(id))[0]?.autor).toBe("Persona Prueba99");
  });

  it("quien propuso y ya no tramita la aplicación no puede, y nada cambia", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    for (const [permisos, estado, error] of [
      [PERSONAS.otroPermiso.permisos, 403, "No tienes acceso al tablero."],
      [[], 403, "No tienes acceso al tablero."],
      [PERSONAS.beta.permisos, 404, "La tarea no existe."],
    ] as const) {
      const res = await editar(id, "alfa", undefined, { pase: { permisos: [...permisos] } });
      expect([res.statusCode, res.json().error]).toEqual([estado, error]);
    }
    expect(await foto()).toBe(antes);
  });

  it("una tarea sin cuenta guardada (anterior a la regla): solo la administración", async () => {
    const id = await a.alta("alfa");
    await sql`UPDATE desarrollo.tareas SET autor_id = NULL WHERE id = ${id}`.execute(bd.db);
    const antes = await foto();
    const res = await editar(id, "alfa");
    expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_EDICION }]);
    expect(await foto()).toBe(antes);
    expect((await editar(id, "admin")).statusCode).toBe(200);
  });

  it("quien no ve la tarea recibe lo de siempre: 404, y un id que no existe, 404", async () => {
    const enBeta = await a.alta("beta", { aplicacion: "beta" });
    const antes = await foto();
    expect((await editar(enBeta, "alfa", undefined, {}, NUEVO)).statusCode).toBe(404);
    expect((await editar(enBeta, "sinPapel", undefined, {}, NUEVO)).statusCode).toBe(403);
    expect(
      (await b.pedir("admin", "PUT", "/api/tareas/9999", { ...NUEVO, antes: NUEVO })).statusCode,
    ).toBe(404);
    expect(
      (await b.pedir("admin", "PUT", "/api/tareas/abc", { ...NUEVO, antes: NUEVO })).statusCode,
    ).toBe(404);
    expect(await foto()).toBe(antes);
  });
});

describe("la administración general", () => {
  it.each(COLUMNAS_NO_FINALES)("edita en «%s» una tarea de otra persona", async (columna) => {
    const id = await a.alta("alfa");
    await llevar(id, columna);
    const antes = await ver(id);
    const res = await editar(id, "admin", NUEVO);
    expect(res.statusCode).toBe(200);
    expect(textoDe(res.json())).toEqual(NUEVO);
    expect(res.json().columna).toBe(columna);
    // La ronda, los vínculos y la columna no se tocan.
    expect(res.json().rondas).toEqual(antes.rondas);
    const m = await movimientos(id);
    expect(m).toHaveLength(1);
    expect(m[0]?.autor).toBe(PERSONAS.admin.nombre);
    expect(m[0]?.texto).toContain(`Título anterior: ${antes.titulo}`);
  });

  it.each(COLUMNAS_FINALES)("no edita en «%s»: 409 y nada cambia", async (columna) => {
    const id = await a.alta("alfa");
    await llevar(id, columna);
    const antes = await foto();
    const res = await editar(id, "admin");
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/^La tarea está en «.+»: ya no se puede editar\.$/);
    expect(await foto()).toBe(antes);
  });

  it("también edita la que propuso ella misma, y en las de dos aplicaciones", async () => {
    const propia = await a.alta("admin");
    const enBeta = await a.alta("beta", { aplicacion: "beta" });
    expect((await editar(propia, "admin")).statusCode).toBe(200);
    expect((await editar(enBeta, "admin")).statusCode).toBe(200);
  });
});

describe("dos aplicaciones", () => {
  it("cada cual edita lo suyo y no toca lo de la otra aplicación", async () => {
    const enAlfa = await a.alta("alfa");
    const enBeta = await a.alta("beta", { aplicacion: "beta" });
    const antes = await foto();
    expect((await editar(enBeta, "alfa", undefined, {}, NUEVO)).statusCode).toBe(404);
    expect((await editar(enAlfa, "beta", undefined, {}, NUEVO)).statusCode).toBe(404);
    expect(await foto()).toBe(antes);
    expect((await editar(enBeta, "beta")).statusCode).toBe(200);
    expect((await editar(enAlfa, "alfa")).statusCode).toBe(200);
    expect((await movimientos(enAlfa)).length + (await movimientos(enBeta)).length).toBe(2);
  });
});

describe("clientes máquina", () => {
  let m: Abierto;
  beforeAll(async () => {
    m = await abrirBanco(bd);
  });
  afterAll(async () => {
    await m.cerrar();
  });

  it("ninguno edita, sean cuales sean sus alcances: 403 y no cambia nada", async () => {
    await vaciar(bd.db);
    const c = await m.darDeAlta("ia-editar", ["leer", "actualizar", "administrar"]);
    const alta = await m.api(c.token, "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "Un título",
      descripcion: "Una descripción",
      solicitantes: [PERSONAS.alfa.nombre],
    });
    const propia = alta.json().id as number;
    const ajena = await atajos(m.banco).alta("alfa");
    const antes = JSON.stringify(
      (await sql`SELECT * FROM desarrollo.tareas ORDER BY id`.execute(bd.db)).rows,
    );
    for (const id of [propia, ajena]) {
      const res = await m.api(c.token, "PUT", `/api/tareas/${id}`, {
        titulo: "Otro",
        descripcion: "Otra",
        pantalla: "",
        antes: { titulo: "Un título", descripcion: "Una descripción", pantalla: "" },
      });
      expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_PERSONAS }]);
    }
    expect(
      JSON.stringify((await sql`SELECT * FROM desarrollo.tareas ORDER BY id`.execute(bd.db)).rows),
    ).toBe(antes);
    expect(
      (await sql`SELECT 1 FROM desarrollo.movimientos WHERE tipo = 'editar'`.execute(bd.db)).rows,
    ).toHaveLength(0);
    // Una tarea que dio de alta una máquina no tiene cuenta: la persona que tramita no la edita, la administración sí.
    expect((await editar(propia, "alfa")).statusCode).toBe(403);
    expect((await editar(propia, "admin")).statusCode).toBe(200);
  });
});

describe("suplantación", () => {
  it("«ver» nunca escribe, ni siquiera quien propuso la tarea: 403 y no cambia nada", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const res = await editar(id, "alfa", undefined, suplantando("ver"));
    expect(res.statusCode).toBe(403);
    expect(await foto()).toBe(antes);
  });

  it("la administración general no se puede suplantar en ningún modo: el pase no vale y no cambia nada", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    for (const modo of ["ver", "actuar"] as const) {
      const res = await editar(id, "admin", undefined, suplantando(modo));
      expect(res.statusCode, modo).toBe(401);
    }
    expect(await foto()).toBe(antes);
  });

  it("«actuar» sin confirmar es 428 y no cambia nada", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const res = await editar(id, "alfa", undefined, suplantando("actuar", false));
    expect(res.statusCode).toBe(428);
    expect(await foto()).toBe(antes);
  });

  it("«actuar»: cuenta la persona suplantada, como al proponer; el historial dice quién actuaba", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    // La persona suplantada no propuso la tarea: 403.
    const ajena = await editar(id, "alfa2", undefined, suplantando("actuar"));
    expect([ajena.statusCode, ajena.json()]).toEqual([403, { error: SOLO_EDICION }]);
    expect(await foto()).toBe(antes);
    // La suplantada es quien propuso: puede.
    const propia = await editar(id, "alfa", NUEVO, suplantando("actuar"));
    expect(propia.statusCode).toBe(200);
    expect(await movimientos(id)).toMatchObject([
      { autor: PERSONAS.alfa.nombre, actor: ACTOR.actor_nombre },
    ]);
    // Y la suplantada que propuso, ya fuera de «Propuestas», no.
    await llevar(id, "desarrollo");
    const fuera = await editar(id, "alfa", undefined, suplantando("actuar"));
    expect(fuera.statusCode).toBe(409);
  });
});

describe("dos personas a la vez", () => {
  it("si otra persona cambió los textos mientras tanto: 409 con frase clara y no se pisa nada", async () => {
    const id = await a.alta("alfa");
    const visto = textoDe(await ver(id));
    expect((await editar(id, "admin", { titulo: "Título de la administración" })).statusCode).toBe(
      200,
    );
    const antes = await foto();
    const res = await editar(id, "alfa", { descripcion: "Mi descripción nueva" }, {}, visto);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe(
      "Otra persona ha cambiado el título mientras usted editaba. Vuelva a abrir la edición para ver el texto actual.",
    );
    expect(await foto()).toBe(antes);
    expect((await ver(id)).titulo).toBe("Título de la administración");
  });

  it("dice todos los textos que cambiaron", async () => {
    const id = await a.alta("alfa");
    const visto = textoDe(await ver(id));
    await editar(id, "admin", { titulo: "T2", descripcion: "D2", pantalla: "P2" });
    const res = await editar(id, "alfa", { titulo: "Mío" }, {}, visto);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("el título, la descripción y la pantalla");
  });

  it("un comentario o un pantallazo añadidos mientras tanto no bloquean la edición", async () => {
    const id = await a.alta("alfa");
    const visto = textoDe(await ver(id));
    const vistaActualizada = (await ver(id)).actualizadaEn;
    expect(
      (await b.pedir("alfa2", "POST", `/api/tareas/${id}/comentarios`, { texto: "Un comentario." }))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await b.pedir("alfa2", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
          cabeceras: { "content-type": "image/png" },
        })
      ).statusCode,
    ).toBe(201);
    expect((await ver(id)).actualizadaEn).not.toBe(vistaActualizada);
    const res = await editar(id, "alfa", NUEVO, {}, visto);
    expect(res.statusCode).toBe(200);
    expect(textoDe(res.json())).toEqual(NUEVO);
    // El comentario y el pantallazo siguen ahí.
    expect(res.json().numComentarios).toBe(1);
    expect(res.json().numPantallazos).toBe(1);
  });

  it("dos ediciones a la vez sobre lo mismo: una sale y la otra es 409", async () => {
    const id = await a.alta("alfa");
    const visto = textoDe(await ver(id));
    const [uno, dos] = await Promise.all([
      editar(id, "alfa", { titulo: "Uno" }, {}, visto),
      editar(id, "admin", { titulo: "Dos" }, {}, visto),
    ]);
    expect([uno.statusCode, dos.statusCode].sort()).toEqual([200, 409]);
    const ganador = uno.statusCode === 200 ? "Uno" : "Dos";
    expect((await ver(id)).titulo).toBe(ganador);
    expect(await movimientos(id)).toHaveLength(1);
  });

  it("si mientras tanto la tarea salió de «Propuestas», manda el 409 de la columna", async () => {
    const id = await a.alta("alfa");
    const visto = textoDe(await ver(id));
    await llevar(id, "planificada");
    const res = await editar(id, "alfa", undefined, {}, visto);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("«Planificadas»");
  });
});

describe("lo que se guarda", () => {
  const largo = (n: number, con = "ñ") => con.repeat(n);
  const descripcionMaxima = `${"x".repeat(2499)}\n${"x".repeat(2500)}`;

  it("el peor caso cabe: título 200, pantalla 200 y descripción 5000 de antes, sin recortar", async () => {
    const maximo: Texto = {
      titulo: largo(200),
      descripcion: descripcionMaxima,
      pantalla: largo(200, "ó"),
    };
    expect(maximo.descripcion).toHaveLength(5000);
    const id = await a.alta("alfa", maximo);
    const res = await editar(id, "alfa", {
      titulo: largo(200, "a"),
      descripcion: largo(5000, "b"),
      pantalla: largo(200, "c"),
    });
    expect(res.statusCode).toBe(200);
    const m = await movimientos(id);
    expect(m).toHaveLength(1);
    const esperado = `Título anterior: ${maximo.titulo}\nDescripción anterior: ${maximo.descripcion}\nPantalla anterior: ${maximo.pantalla}`;
    expect(m[0]?.texto).toBe(esperado);
    expect([...esperado].length).toBeLessThanOrEqual(6000);
    // Y lo que viene del servidor al detalle es lo mismo, entero.
    expect(res.json().movimientos.find((x: { tipo: string }) => x.tipo === "editar").texto).toBe(
      esperado,
    );
  });

  it("los límites son los de crear la tarea", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const malos: [string, Partial<Texto>][] = [
      ["título de 201", { titulo: largo(201, "a") }],
      ["título vacío", { titulo: "   " }],
      ["descripción de 5001", { descripcion: largo(5001, "a") }],
      ["descripción vacía", { descripcion: "" }],
      ["pantalla de 201", { pantalla: largo(201, "a") }],
    ];
    for (const [nombre, cambio] of malos) {
      const res = await editar(id, "alfa", cambio);
      expect(res.statusCode, nombre).toBe(400);
    }
    expect(await foto()).toBe(antes);
    // Y el máximo exacto sí vale.
    const ok = await editar(id, "alfa", {
      titulo: largo(200, "a"),
      descripcion: largo(5000, "b"),
      pantalla: largo(200, "c"),
    });
    expect(ok.statusCode).toBe(200);
  });

  it("rechaza los caracteres de control y los invisibles que cambian lo que se lee", async () => {
    const id = await a.alta("alfa");
    const antes = await foto();
    const malos: Partial<Texto>[] = [
      { titulo: "Hola\u202Emundo" },
      { titulo: "Hola\u200Bmundo" },
      { descripcion: "Una\u2066 descripción" },
      { descripcion: "Con NUL\u0000dentro" },
      { pantalla: "Pan\uFEFFtalla" },
      { pantalla: "Pan\u061Ctalla" },
    ];
    for (const cambio of malos) {
      const res = await editar(id, "alfa", cambio);
      expect(res.statusCode, JSON.stringify(cambio)).toBe(400);
    }
    expect(await foto()).toBe(antes);
    // Tabulador y saltos de línea sí; una unión entre emojis también.
    const ok = await editar(id, "alfa", { descripcion: "Con\ttab\ny salto\r\n👨\u200D👩 fin" });
    expect(ok.statusCode).toBe(200);
  });

  it("sin cambios, campos de más o de menos, o sin lo que se vio: 400 y no cambia nada", async () => {
    const id = await a.alta("alfa");
    const actual = textoDe(await ver(id));
    const antes = await foto();
    const cuerpos: object[] = [
      { ...actual, antes: actual },
      { ...actual, titulo: "Otro" },
      { titulo: "Otro", antes: actual },
      { ...actual, titulo: "Otro", antes: { titulo: actual.titulo } },
      { ...actual, titulo: "Otro", antes: actual, columna: "aprobada" },
      { ...actual, titulo: "Otro", antes: { ...actual, extra: "x" } },
      {},
    ];
    for (const cuerpo of cuerpos) {
      const res = await b.pedir("alfa", "PUT", `/api/tareas/${id}`, cuerpo);
      expect(res.statusCode, JSON.stringify(cuerpo)).toBe(400);
    }
    expect(await foto()).toBe(antes);
  });

  it("el texto se guarda recortado en los extremos, como al crear", async () => {
    const id = await a.alta("alfa");
    const res = await editar(id, "alfa", { titulo: "  Con espacios  " });
    expect(res.json().titulo).toBe("Con espacios");
  });

  it("el navegador no recibe la cuenta de nadie", async () => {
    const id = await a.alta("alfa");
    const res = await editar(id, "alfa");
    expect(res.body).not.toMatch(/autor_?[iI]d|usuarioId/);
    expect(res.body).not.toContain(`"${PERSONAS.alfa.sub}"`);
  });
});
