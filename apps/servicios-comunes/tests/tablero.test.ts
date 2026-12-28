import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { COLUMNAS, type Columna } from "../src/shared/tablero.js";
import { APLICACIONES } from "./ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  type Quien,
  vaciar,
} from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;
const AHORA = "2026-12-15T10:00:00.000Z";

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  ({ banco: b, cerrar } = await crearBanco(bd, { ahora: () => new Date(AHORA) }));
  a = atajos(b);
});
afterEach(async () => {
  await cerrar();
});

/** Todo lo guardado, para comprobar que un rechazo no cambia nada. */
async function foto(): Promise<string> {
  const tablas = ["tareas", "rondas", "movimientos", "pantallazos"];
  const filas = await Promise.all(
    tablas.map(
      async (t) =>
        (await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)).rows,
    ),
  );
  return JSON.stringify(filas);
}

const ESTADO_DE = (res: { statusCode: number }) => res.statusCode;

describe("alta", () => {
  it("la crea en propuestas con el autor de la identidad y su código DES-0001", async () => {
    const res = await b.pedir("alfa", "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "  Filtro por estado  ",
      descripcion: "Quiero filtrar la bandeja.",
      pantalla: "Bandeja",
    });
    expect(res.statusCode).toBe(201);
    const d = res.json();
    expect(d).toMatchObject({
      codigo: "DES-0001",
      aplicacion: "alfa",
      aplicacionActiva: true,
      titulo: "Filtro por estado",
      autor: PERSONAS.alfa.nombre,
      pantalla: "Bandeja",
      columna: "backlog",
      ronda: null,
      ultimoMotivoRechazo: null,
      rondas: [],
      pantallazos: [],
    });
    expect(d.movimientos).toMatchObject([
      { tipo: "alta", autor: PERSONAS.alfa.nombre, actor: null, de: null, a: "backlog" },
    ]);
    expect((await a.alta("alfa")) && true).toBe(true);
    expect((await a.detalle(2)).codigo).toBe("DES-0002");
  });

  it("el administrador general también crea, en cualquier aplicación configurada", async () => {
    const res = await b.pedir("admin", "POST", "/api/tareas", {
      aplicacion: "gamma",
      titulo: "Algo",
      descripcion: "Algo más",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().autor).toBe(PERSONAS.admin.nombre);
  });

  it.each<[string, Quien, object, number]>([
    ["sin ningún papel", "sinPapel", {}, 403],
    ["con acceso anulado", "sinAcceso", {}, 403],
    ["con un permiso que no es el de tramitador", "otroPermiso", {}, 403],
    ["en una aplicación que no es la suya", "alfa", { aplicacion: "beta" }, 404],
    ["en una aplicación que no existe", "admin", { aplicacion: "inventada" }, 404],
    ["con un campo no reconocido (el autor no se escribe)", "alfa", { autor: "Otra persona" }, 400],
    ["con el título vacío", "alfa", { titulo: "   " }, 400],
    ["con un carácter de control", "alfa", { descripcion: "mal\u0000texto" }, 400],
  ])("rechaza %s sin guardar nada", async (_caso, quien, extra, estado) => {
    const antes = await foto();
    const res = await b.pedir(quien, "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "Un título",
      descripcion: "Una descripción",
      ...extra,
    });
    expect(res.statusCode).toBe(estado);
    expect(res.json()).toEqual({ error: expect.any(String) });
    expect(await foto()).toBe(antes);
  });

  it("sin pase responde 401", async () => {
    const res = await b.app.inject({ method: "GET", url: "/api/tareas" });
    expect(res.statusCode).toBe(401);
  });
});

describe("todos los pasos permitidos", () => {
  it("backlog → planificada → desarrollo → prueba → aprobada, con su historial", async () => {
    const id = await a.alta();
    const plan = await b.pedir("admin", "POST", `/api/tareas/${id}/planificar`, {
      fechaPrevista: "2027-01-10",
      motivo: "Entra en la entrega de enero.",
    });
    expect(plan.statusCode).toBe(200);
    expect(plan.json()).toMatchObject({ columna: "planificada", fechaPrevista: "2027-01-10" });

    // Vincular la issue es, a la vez, el paso a desarrollo y la apertura de la ronda 1.
    const issue = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "issue",
      numero: 31,
    });
    expect(issue.statusCode).toBe(201);
    expect(issue.json()).toMatchObject({
      columna: "desarrollo",
      ronda: 1,
      numIssues: 1,
      numPrs: 0,
      rondas: [
        {
          numero: 1,
          issues: [
            {
              tipo: "issue",
              repositorio: "org-ejemplo/repo-alfa",
              numero: 31,
              url: "https://github.com/org-ejemplo/repo-alfa/issues/31",
              autor: PERSONAS.admin.nombre,
            },
          ],
          prs: [],
          version: null,
          ficha: null,
        },
      ],
    });

    const pr = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 77,
    });
    expect(pr.json().rondas[0].prs).toMatchObject([
      { numero: 77, url: "https://github.com/org-ejemplo/repo-alfa/pull/77" },
    ]);
    expect(pr.json()).toMatchObject({ numIssues: 1, numPrs: 1 });

    const prueba = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(prueba.statusCode).toBe(200);
    expect(prueba.json()).toMatchObject({
      columna: "prueba",
      // Sin fecha de realización, la de hoy.
      fechaRealizacion: "2026-12-15",
      rondas: [
        { numero: 1, issues: [{ numero: 31 }], prs: [{ numero: 77 }], version: "v1", ficha: null },
      ],
    });

    const ficha = await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
      ronda: 1,
      resultado: "aprobada",
      probado: "El filtro funciona con cada estado.",
    });
    expect(ficha.statusCode).toBe(200);
    const d = ficha.json();
    expect(d.columna).toBe("aprobada");
    expect(d.rondas[0].ficha).toMatchObject({
      resultado: "aprobada",
      probado: "El filtro funciona con cada estado.",
      mal: "",
      version: "v1",
      versionCambiada: false,
      autor: PERSONAS.alfa.nombre,
    });
    expect(
      d.movimientos.map((m: { tipo: string; de: string | null; a: string | null }) => [
        m.tipo,
        m.de,
        m.a,
      ]),
    ).toEqual([
      ["alta", null, "backlog"],
      ["planificar", "backlog", "planificada"],
      ["vincular", "planificada", "desarrollo"],
      ["vincular", null, null],
      ["paso", "desarrollo", "prueba"],
      ["ficha", "prueba", "aprobada"],
    ]);
  });

  it("backlog → descartada, con motivo", async () => {
    const id = await a.alta();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/descartar`, {
      motivo: "Duplicada.",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ columna: "descartada" });
    expect(res.json().movimientos.at(-1)).toMatchObject({ tipo: "descartar", texto: "Duplicada." });
  });

  it("conserva la fecha de realización que ya tenía al pasar a prueba", async () => {
    const id = await a.alta();
    await a.planificar(id);
    await a.issue(id, 1);
    await a.pr(id, 2);
    await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
      fechaRealizacion: "2027-02-01",
      motivo: "Fecha acordada.",
    });
    expect((await a.aPrueba(id)).fechaRealizacion).toBe("2027-02-01");
  });

  it("fechas: solo el administrador y siempre con motivo; null borra", async () => {
    const id = await a.alta();
    const antes = await foto();
    expect(
      (
        await b.pedir("alfa", "PUT", `/api/tareas/${id}/fechas`, {
          fechaPrevista: "2027-03-01",
          motivo: "x",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, { fechaPrevista: "2027-03-01" }))
        .statusCode,
    ).toBe(400);
    expect(
      (await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, { motivo: "sin fechas" }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
          fechaPrevista: "2027-02-30",
          motivo: "x",
        })
      ).statusCode,
    ).toBe(400);
    expect(await foto()).toBe(antes);
    const ok = await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
      fechaPrevista: "2027-03-01",
      motivo: "Nueva entrega.",
    });
    expect(ok.json().fechaPrevista).toBe("2027-03-01");
    expect(ok.json().movimientos.at(-1)).toMatchObject({ tipo: "fechas" });
    const borrada = await b.pedir("admin", "PUT", `/api/tareas/${id}/fechas`, {
      fechaPrevista: null,
      motivo: "Se aplaza.",
    });
    expect(borrada.json().fechaPrevista).toBeNull();
  });

  it("comentar: tramitador de la aplicación y administrador, en cualquier columna", async () => {
    for (const columna of [
      "backlog",
      "planificada",
      "desarrollo",
      "prueba",
      "rechazada",
      "aprobada",
    ] as const) {
      const id = await a.en(columna);
      for (const quien of ["alfa", "alfa2", "admin"] as const) {
        const res = await b.pedir(quien, "POST", `/api/tareas/${id}/comentarios`, {
          texto: `Comentario en ${columna}.`,
        });
        expect(res.statusCode, `${quien} en ${columna}`).toBe(201);
      }
      expect((await a.detalle(id)).numComentarios).toBe(3);
    }
    const antes = await foto();
    const id = await a.alta();
    const antesDelResto = await foto();
    expect(antesDelResto).not.toBe(antes);
    for (const quien of ["sinPapel", "sinAcceso", "otroPermiso"] as const) {
      expect(
        (await b.pedir(quien, "POST", `/api/tareas/${id}/comentarios`, { texto: "hola" }))
          .statusCode,
      ).toBe(403);
    }
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, {
          texto: "hola",
          autor: "X",
        })
      ).statusCode,
    ).toBe(400);
    expect(await foto()).toBe(antesDelResto);
  });
});

/** Las vías con su llamada; `desde` son las columnas donde el paso es válido. */
const VIAS: {
  via: string;
  desde: Columna[];
  llamar: (id: number, quien: Quien) => ReturnType<Banco["pedir"]>;
}[] = [
  {
    via: "planificar",
    desde: ["backlog"],
    llamar: (id, q) =>
      b.pedir(q, "POST", `/api/tareas/${id}/planificar`, {
        fechaPrevista: "2027-05-01",
        motivo: "Prueba.",
      }),
  },
  {
    via: "descartar",
    desde: ["backlog"],
    llamar: (id, q) => b.pedir(q, "POST", `/api/tareas/${id}/descartar`, { motivo: "Prueba." }),
  },
  // Una issue da el paso en «Planificadas» y «Rechazadas»; en desarrollo y prueba solo se añade a la ronda.
  {
    via: "issue",
    desde: ["planificada", "rechazada", "desarrollo", "prueba"],
    llamar: (id, q) =>
      b.pedir(q, "POST", `/api/tareas/${id}/vinculos`, { tipo: "issue", numero: 9999 }),
  },
  {
    via: "pr",
    desde: ["desarrollo", "prueba"],
    llamar: (id, q) =>
      b.pedir(q, "POST", `/api/tareas/${id}/vinculos`, { tipo: "pr", numero: 8888 }),
  },
  ...COLUMNAS.map((destino) => ({
    via: `mover a ${destino}`,
    desde: (destino === "prueba" ? ["desarrollo"] : []) as Columna[],
    llamar: (id: number, q: Quien) => b.pedir(q, "POST", `/api/tareas/${id}/mover`, { a: destino }),
  })),
  ...(["aprobada", "rechazada"] as const).map((resultado) => ({
    via: `ficha ${resultado}`,
    desde: ["prueba"] as Columna[],
    llamar: (id: number, q: Quien) =>
      b.pedir(q, "POST", `/api/tareas/${id}/ficha`, {
        ronda: 1,
        resultado,
        probado: "Probado.",
        mal: "Falla.",
      }),
  })),
];

describe("pasos prohibidos", () => {
  const TAREAS: Columna[] = [
    "backlog",
    "planificada",
    "desarrollo",
    "prueba",
    "rechazada",
    "aprobada",
    "descartada",
  ];

  async function tareaEn(columna: Columna): Promise<number> {
    if (columna !== "descartada") return a.en(columna);
    const id = await a.alta();
    await b.pedir("admin", "POST", `/api/tareas/${id}/descartar`, { motivo: "No procede." });
    return id;
  }

  it("cada paso que no está en la tabla da 409 sin cambiar nada, también al administrador", async () => {
    for (const columna of TAREAS) {
      const id = await tareaEn(columna);
      for (const v of VIAS.filter((v) => !v.desde.includes(columna))) {
        const antes = await foto();
        const res = await v.llamar(id, "admin");
        expect(res.statusCode, `${v.via} desde ${columna}`).toBe(409);
        expect(await foto(), `${v.via} desde ${columna}`).toBe(antes);
      }
    }
  });

  it("los pasos de administración dan 403 al tramitador, estén o no en su columna, sin cambiar nada", async () => {
    for (const columna of TAREAS) {
      const id = await tareaEn(columna);
      for (const v of VIAS.filter((v) => !v.via.startsWith("ficha"))) {
        const antes = await foto();
        const res = await v.llamar(id, "alfa");
        expect(res.statusCode, `${v.via} desde ${columna}`).toBe(403);
        expect(await foto(), `${v.via} desde ${columna}`).toBe(antes);
      }
    }
  });

  it("sin papel o sin acceso, todo es 403 (lista, detalle y escrituras)", async () => {
    const id = await a.alta();
    const antes = await foto();
    for (const quien of ["sinPapel", "sinAcceso", "otroPermiso"] as const) {
      for (const [metodo, url, cuerpo] of [
        ["GET", "/api/tareas", undefined],
        ["GET", `/api/tareas/${id}`, undefined],
        ["POST", `/api/tareas/${id}/comentarios`, { texto: "x" }],
        ["POST", `/api/tareas/${id}/planificar`, { fechaPrevista: "2027-01-01", motivo: "x" }],
      ] as const) {
        expect((await b.pedir(quien, metodo, url, cuerpo)).statusCode, `${quien} ${url}`).toBe(403);
      }
    }
    expect(await foto()).toBe(antes);
  });

  it("la ficha la puede enviar quien propuso la tarea y tramita la aplicación, o el administrador; nadie más", async () => {
    const cuerpo = { ronda: 1, resultado: "aprobada", probado: "Probado." };
    const id = await a.en("prueba");
    const antes = await foto();
    for (const quien of ["sinPapel", "sinAcceso", "otroPermiso"] as const) {
      expect((await b.pedir(quien, "POST", `/api/tareas/${id}/ficha`, cuerpo)).statusCode).toBe(
        403,
      );
    }
    // El tramitador de otra aplicación no ve la tarea.
    expect((await b.pedir("beta", "POST", `/api/tareas/${id}/ficha`, cuerpo)).statusCode).toBe(404);
    expect(await foto()).toBe(antes);
    expect((await b.pedir("admin", "POST", `/api/tareas/${id}/ficha`, cuerpo)).statusCode).toBe(
      200,
    );
  });
});

describe("aislamiento entre aplicaciones", () => {
  it("lista, detalle y escrituras de otra aplicación son 404", async () => {
    const idAlfa = await a.alta("alfa");
    const idBeta = (
      await b.pedir("beta", "POST", "/api/tareas", {
        aplicacion: "beta",
        titulo: "De beta",
        descripcion: "Solo de beta",
      })
    ).json().id as number;

    const listaAlfa = (await b.pedir("alfa", "GET", "/api/tareas")).json();
    expect(listaAlfa.map((t: { id: number }) => t.id)).toEqual([idAlfa]);
    const listaBeta = (await b.pedir("beta", "GET", "/api/tareas")).json();
    expect(listaBeta.map((t: { id: number }) => t.id)).toEqual([idBeta]);
    expect((await b.pedir("admin", "GET", "/api/tareas")).json()).toHaveLength(2);

    expect((await b.pedir("alfa", "GET", "/api/tareas?aplicacion=beta")).statusCode).toBe(404);
    expect((await b.pedir("alfa", "GET", "/api/tareas?aplicacion=alfa")).statusCode).toBe(200);
    expect((await b.pedir("alfa", "GET", `/api/tareas/${idBeta}`)).statusCode).toBe(404);

    const antes = await foto();
    const escrituras: [string, string, string, object][] = [
      ["POST", "planificar", "", { fechaPrevista: "2027-01-01", motivo: "x" }],
      ["POST", "descartar", "", { motivo: "x" }],
      ["PUT", "fechas", "", { fechaPrevista: "2027-01-01", motivo: "x" }],
      ["PUT", "personas", "", { solicitantes: ["Persona Prueba01"] }],
      ["POST", "vinculos", "", { tipo: "issue", numero: 1 }],
      ["POST", "vinculos/1/quitar", "", { motivo: "x" }],
      ["POST", "mover", "", { a: "prueba" }],
      ["POST", "ficha", "", { ronda: 1, resultado: "aprobada", probado: "x" }],
      ["POST", "comentarios", "", { texto: "x" }],
    ];
    for (const [metodo, ruta, , cuerpo] of escrituras) {
      const res = await b.pedir(
        "alfa",
        metodo as "POST" | "PUT",
        `/api/tareas/${idBeta}/${ruta}`,
        cuerpo,
      );
      expect(res.statusCode, ruta).toBe(404);
      expect(res.json()).toEqual({ error: "La tarea no existe." });
    }
    expect(await foto()).toBe(antes);
  });

  it("filtra por aplicación y por columnas (varias, separadas por comas)", async () => {
    const enBacklog = await a.alta();
    const enPlanificada = await a.en("planificada");
    await b.pedir("beta", "POST", "/api/tareas", {
      aplicacion: "beta",
      titulo: "De beta",
      descripcion: "x",
    });
    const ids = async (query: string) =>
      ((await b.pedir("admin", "GET", `/api/tareas${query}`)).json() as { id: number }[]).map(
        (t) => t.id,
      );
    expect(await ids("?aplicacion=alfa")).toEqual(
      [enBacklog, enPlanificada]
        .sort((x, y) => y - x)
        .sort((x, y) => (x === enBacklog ? -1 : y === enBacklog ? 1 : 0)),
    );
    expect(await ids("?aplicacion=alfa&columna=planificada")).toEqual([enPlanificada]);
    expect((await ids("?columna=backlog,planificada")).length).toBe(3);
    expect((await b.pedir("admin", "GET", "/api/tareas?columna=iniciada")).statusCode).toBe(400);
    expect((await b.pedir("admin", "GET", "/api/tareas?otra=1")).statusCode).toBe(400);
  });

  it("las tareas salen por el orden de las columnas del tablero", async () => {
    await a.en("aprobada");
    await a.en("backlog");
    await a.en("desarrollo");
    const columnas = (
      (await b.pedir("admin", "GET", "/api/tareas")).json() as { columna: string }[]
    ).map((t) => t.columna);
    expect(columnas).toEqual(["backlog", "desarrollo", "aprobada"]);
  });

  it("una aplicación retirada de la configuración conserva sus tareas y solo las lee el administrador general", async () => {
    const idAlfa = await a.en("backlog");
    const { banco: sinAlfa, cerrar: cerrarOtro } = await crearBanco(bd, {
      aplicaciones: APLICACIONES.filter((x) => x.clave !== "alfa"),
    });
    try {
      const lista = (await sinAlfa.pedir("admin", "GET", "/api/tareas")).json();
      expect(lista).toMatchObject([{ id: idAlfa, aplicacion: "alfa", aplicacionActiva: false }]);
      expect((await sinAlfa.pedir("admin", "GET", `/api/tareas/${idAlfa}`)).statusCode).toBe(200);
      // Quien solo tramitaba alfa ya no tiene ninguna aplicación; quien tramita otra no la ve.
      expect((await sinAlfa.pedir("alfa", "GET", `/api/tareas/${idAlfa}`)).statusCode).toBe(403);
      expect((await sinAlfa.pedir("beta", "GET", `/api/tareas/${idAlfa}`)).statusCode).toBe(404);
      expect((await sinAlfa.pedir("beta", "GET", "/api/tareas")).json()).toEqual([]);
      // Solo se lee: ni el administrador escribe ni se crean tareas nuevas.
      const antes = await foto();
      const escribe = await sinAlfa.pedir("admin", "POST", `/api/tareas/${idAlfa}/comentarios`, {
        texto: "x",
      });
      expect(escribe.statusCode).toBe(409);
      expect(
        (
          await sinAlfa.pedir("admin", "POST", "/api/tareas", {
            aplicacion: "alfa",
            titulo: "x",
            descripcion: "x",
          })
        ).statusCode,
      ).toBe(404);
      expect(await foto()).toBe(antes);
    } finally {
      await cerrarOtro();
    }
  });
});

describe("ficha y rondas", () => {
  it("rechazar sin «qué está mal» da 422 y no cambia nada", async () => {
    const id = await a.en("prueba");
    const antes = await foto();
    for (const mal of [undefined, "", "   "]) {
      const res = await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
        ronda: 1,
        resultado: "rechazada",
        probado: "Probado.",
        ...(mal !== undefined && { mal }),
      });
      expect(res.statusCode).toBe(422);
      expect(res.json().error).toContain("qué está mal");
    }
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
          ronda: 1,
          resultado: "aprobada",
          probado: "  ",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
          ronda: 1,
          resultado: "aprobada",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
          ronda: 1,
          resultado: "pendiente",
          probado: "x",
        })
      ).statusCode,
    ).toBe(400);
    expect(await foto()).toBe(antes);
  });

  it("una segunda ronda completa deja la primera igual y la tarjeta muestra ronda y último motivo", async () => {
    const id = await a.en("rechazada");
    const tarjeta = (await b.pedir("alfa", "GET", "/api/tareas")).json()[0];
    expect(tarjeta).toMatchObject({
      id,
      columna: "rechazada",
      ronda: 1,
      ultimoMotivoRechazo: "El filtro no recuerda la selección.",
    });
    const primera = (await a.detalle(id)).rondas[0];
    expect(primera.ficha).toMatchObject({
      resultado: "rechazada",
      mal: "El filtro no recuerda la selección.",
    });

    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, { tipo: "issue", numero: 101 })
      ).json(),
    ).toMatchObject({ columna: "desarrollo", ronda: 2 });
    await a.pr(id, 201);
    b.version.actual = "v2";
    await a.aPrueba(id);
    const final = await a.ficha(id, {
      resultado: "aprobada",
      probado: "Ahora recuerda la selección.",
    });

    expect(final.columna).toBe("aprobada");
    expect(final.ronda).toBe(2);
    expect(final.ultimoMotivoRechazo).toBe("El filtro no recuerda la selección.");
    expect(final.rondas).toHaveLength(2);
    expect(final.rondas[0]).toEqual(primera);
    expect(final.rondas[1]).toMatchObject({
      numero: 2,
      issues: [{ numero: 101 }],
      prs: [{ numero: 201 }],
      version: "v2",
      ficha: { resultado: "aprobada", version: "v2", versionCambiada: false },
    });
  });

  it("reutilizar una issue de una ronda anterior se rechaza (422) y la tarea sigue rechazada", async () => {
    const id = await a.en("rechazada");
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "issue",
      numero: 100,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain("ya se usó");
    expect(await foto()).toBe(antes);
    expect(
      (await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, { tipo: "issue", numero: 101 }))
        .statusCode,
    ).toBe(201);
  });

  it("una ronda con ficha no se edita: ni vincular una PR ni quitar un vínculo", async () => {
    const id = await a.en("rechazada");
    const [vinculo] = (await a.detalle(id)).rondas[0].issues;
    const antes = await foto();
    expect(
      (await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, { tipo: "pr", numero: 5 }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${vinculo.id}/quitar`, {
          motivo: "Error.",
        })
      ).statusCode,
    ).toBe(409);
    expect(await foto()).toBe(antes);
  });

  it("la versión cambiada antes de enviar la ficha se guarda junto a la de entrada y se avisa", async () => {
    const id = await a.en("prueba");
    b.version.actual = "v2";
    const d = await a.ficha(id, { resultado: "aprobada", probado: "Probado." });
    expect(d.rondas[0]).toMatchObject({
      version: "v1",
      ficha: { version: "v2", versionCambiada: true },
    });
    expect(d.columna).toBe("aprobada");
  });

  it("si la versión no se puede leer al enviar la ficha, no bloquea y consta sin versión", async () => {
    const id = await a.en("prueba");
    b.version.actual = null;
    const d = await a.ficha(id, { resultado: "aprobada", probado: "Probado." });
    expect(d.rondas[0].ficha).toMatchObject({ version: null, versionCambiada: null });
  });
});

describe("paso a prueba", () => {
  async function enDesarrollo(conPr = true): Promise<number> {
    const id = await a.en("planificada");
    await a.issue(id, 1);
    if (conPr) await a.pr(id, 2);
    return id;
  }

  it("sin PR vinculada: 422 sin cambios", async () => {
    const id = await enDesarrollo(false);
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain("PR");
    expect(await foto()).toBe(antes);
  });

  it("sin versión legible (sin respuesta, sin commit): 422 sin cambios", async () => {
    const id = await enDesarrollo();
    b.version.actual = null;
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(await foto()).toBe(antes);
  });

  it("aplicación sin dirección de healthz configurada: 422 sin cambios", async () => {
    const idBeta = (
      await b.pedir("beta", "POST", "/api/tareas", {
        aplicacion: "beta",
        titulo: "De beta",
        descripcion: "x",
      })
    ).json().id as number;
    await a.planificar(idBeta);
    await a.issue(idBeta, 5);
    await a.pr(idBeta, 6);
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${idBeta}/mover`, { a: "prueba" });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain("dirección");
    expect(await foto()).toBe(antes);
  });

  it("la dirección sale de la configuración, no de la petición", async () => {
    const id = await enDesarrollo();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/mover`, {
      a: "prueba",
      healthz: "http://127.0.0.1:1/x",
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("detalle", () => {
  it("lista de la tarjeta: ronda, último motivo, pantallazos y comentarios", async () => {
    const id = await a.en("desarrollo");
    await b.pedir("alfa", "POST", `/api/tareas/${id}/comentarios`, { texto: "Uno" });
    const [tarjeta] = (await b.pedir("alfa", "GET", "/api/tareas")).json();
    expect(tarjeta).toMatchObject({
      id,
      ronda: 1,
      ultimoMotivoRechazo: null,
      numPantallazos: 0,
      numComentarios: 1,
      columna: "desarrollo",
    });
    expect(await ESTADO_DE(await b.pedir("alfa", "GET", "/api/tareas/0"))).toBe(404);
    expect(await ESTADO_DE(await b.pedir("alfa", "GET", "/api/tareas/abc"))).toBe(404);
    expect(await ESTADO_DE(await b.pedir("alfa", "GET", "/api/tareas/99999"))).toBe(404);
  });
});
