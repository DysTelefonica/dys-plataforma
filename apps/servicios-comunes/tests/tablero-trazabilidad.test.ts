import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { APLICACIONES } from "./ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  vaciar,
} from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

const REPO_ALFA = "org-ejemplo/repo-alfa";
const REPO_COMUN = "org-ejemplo/paquete-comun";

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

const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos"].map(
        async (t) =>
          (await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

const buscar = (
  quien: Parameters<Banco["pedir"]>[0],
  repositorio: string,
  numero: number,
  tipo: string,
) =>
  b.pedir(quien, "GET", `/api/vinculos?repositorio=${repositorio}&numero=${numero}&tipo=${tipo}`);

describe("varios vínculos por ronda", () => {
  it("dos PR de repositorios distintos en una ronda: el de la aplicación por defecto y otro indicado", async () => {
    const id = await a.en("planificada");
    await a.issue(id, 10);
    await a.pr(id, 20);
    const d = await a.pr(id, 21, "Org-Ejemplo/Paquete-Comun");
    expect(d.rondas).toHaveLength(1);
    expect(d.rondas[0].prs).toMatchObject([
      { repositorio: REPO_ALFA, numero: 20, url: `https://github.com/${REPO_ALFA}/pull/20` },
      { repositorio: REPO_COMUN, numero: 21, url: `https://github.com/${REPO_COMUN}/pull/21` },
    ]);
    expect(d).toMatchObject({ numIssues: 1, numPrs: 2 });
    // La tarjeta de la lista lleva los mismos recuentos.
    const [tarjeta] = (await b.pedir("alfa", "GET", "/api/tareas")).json();
    expect(tarjeta).toMatchObject({ numIssues: 1, numPrs: 2 });
    expect(d.movimientos.filter((m: { tipo: string }) => m.tipo === "vincular")).toHaveLength(3);
  });

  it("el mismo número vale como issue y como PR y en repositorios distintos, pero no se repite en la ronda", async () => {
    // La ronda ya tiene la issue 100 y la PR 200 del repositorio de la aplicación.
    const id = await a.en("desarrollo");
    const vincular = (tipo: string, numero: number, repositorio?: string) =>
      b
        .pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
          tipo,
          numero,
          ...(repositorio && { repositorio }),
        })
        .then((r) => r.statusCode);
    expect(await vincular("issue", 100, REPO_COMUN)).toBe(201);
    expect(await vincular("pr", 100)).toBe(201);
    expect(await vincular("pr", 200, REPO_COMUN)).toBe(201);
    const antes = await foto();
    expect(await vincular("issue", 100)).toBe(409);
    expect(await vincular("issue", 100, REPO_ALFA)).toBe(409);
    expect(await vincular("pr", 200)).toBe(409);
    expect(await vincular("issue", 100, "ORG-ejemplo/Paquete-Comun")).toBe(409);
    expect(await foto()).toBe(antes);
  });

  it("un vínculo repetido en la ronda es 409 y no cambia nada", async () => {
    const id = await a.en("desarrollo");
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 200,
    });
    expect(res.statusCode).toBe(409);
    expect(await foto()).toBe(antes);
  });

  it("cuerpos no válidos: repositorio mal escrito, campo desconocido, tipo desconocido, número 0", async () => {
    const id = await a.en("desarrollo");
    const antes = await foto();
    for (const cuerpo of [
      { tipo: "pr", numero: 1, repositorio: "sin-propietario" },
      { tipo: "pr", numero: 1, repositorio: "org/repo/otro" },
      { tipo: "pr", numero: 1, otro: true },
      { tipo: "commit", numero: 1 },
      { tipo: "pr", numero: 0 },
      { tipo: "pr" },
    ]) {
      expect(
        (await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, cuerpo)).statusCode,
      ).toBe(400);
    }
    expect(await foto()).toBe(antes);
  });

  it("solo se vincula en desarrollo y prueba; en el resto de columnas, 409", async () => {
    const antes = await a.alta();
    const estado = (id: number, tipo: string) =>
      b
        .pedir("admin", "POST", `/api/tareas/${id}/vinculos`, { tipo, numero: 5 })
        .then((r) => r.statusCode);
    expect(await estado(antes, "issue")).toBe(409);
    expect(await estado(antes, "pr")).toBe(409);
    const planificada = await a.en("planificada");
    // La ronda empieza con una issue: una PR no abre ronda.
    expect(await estado(planificada, "pr")).toBe(409);
    for (const columna of ["aprobada", "rechazada"] as const) {
      const id = await a.en(columna);
      expect(await estado(id, "pr")).toBe(409);
    }
    const prueba = await a.en("prueba");
    expect(await estado(prueba, "issue")).toBe(201);
    expect(await estado(prueba, "pr")).toBe(201);
  });

  it("el repositorio guardado en el vínculo no cambia si cambia la configuración", async () => {
    const id = await a.en("desarrollo");
    const { banco: otro, cerrar: cerrarOtro } = await crearBanco(bd, {
      aplicaciones: APLICACIONES.map((x) =>
        x.clave === "alfa" ? { ...x, repositorio: "org-ejemplo/repo-renombrado" } : x,
      ),
    });
    try {
      const antes = (await otro.pedir("admin", "GET", `/api/tareas/${id}`)).json();
      expect(antes.rondas[0].issues[0].repositorio).toBe(REPO_ALFA);
      const nuevo = await otro.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
        tipo: "pr",
        numero: 300,
      });
      expect(nuevo.json().rondas[0].prs.at(-1).repositorio).toBe("org-ejemplo/repo-renombrado");
      expect(nuevo.json().rondas[0].issues[0].repositorio).toBe(REPO_ALFA);
    } finally {
      await cerrarOtro();
    }
  });
});

describe("quitar vínculos", () => {
  it("exige motivo, deja el rastro en el historial y conserva el resto", async () => {
    const id = await a.en("desarrollo");
    await a.pr(id, 201);
    const d = await a.detalle(id);
    const [primera, segunda] = d.rondas[0].prs;
    const antes = await foto();
    expect(
      (await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${primera.id}/quitar`, {}))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await b.pedir("alfa", "POST", `/api/tareas/${id}/vinculos/${primera.id}/quitar`, {
          motivo: "x",
        })
      ).statusCode,
    ).toBe(403);
    expect(await foto()).toBe(antes);

    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${primera.id}/quitar`, {
      motivo: "Era de otra tarea.",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().rondas[0].prs).toMatchObject([{ id: segunda.id, numero: 201 }]);
    expect(res.json().movimientos.at(-1)).toMatchObject({
      tipo: "desvincular",
      autor: PERSONAS.admin.nombre,
      ronda: 1,
      texto: `PR ${REPO_ALFA}#200. Motivo: Era de otra tarea.`,
    });
    // El vínculo quitado ya no aparece al buscar por código.
    expect((await buscar("admin", REPO_ALFA, 200, "pr")).json()).toEqual([]);
  });

  it("no deja la ronda sin issue", async () => {
    const id = await a.en("desarrollo");
    const [issue] = (await a.detalle(id)).rondas[0].issues;
    const antes = await foto();
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${issue.id}/quitar`, {
      motivo: "Error.",
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain("issue");
    expect(await foto()).toBe(antes);
    await a.issue(id, 101);
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos/${issue.id}/quitar`, {
          motivo: "Error.",
        })
      ).statusCode,
    ).toBe(200);
  });

  it("en prueba no deja la ronda sin PR, pero en desarrollo sí se puede quitar la única", async () => {
    const enDesarrollo = await a.en("desarrollo");
    const [prSola] = (await a.detalle(enDesarrollo)).rondas[0].prs;
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${enDesarrollo}/vinculos/${prSola.id}/quitar`, {
          motivo: "Se rehace.",
        })
      ).statusCode,
    ).toBe(200);

    const enPrueba = await a.en("prueba");
    const [unica] = (await a.detalle(enPrueba)).rondas[0].prs;
    const antes = await foto();
    const res = await b.pedir(
      "admin",
      "POST",
      `/api/tareas/${enPrueba}/vinculos/${unica.id}/quitar`,
      { motivo: "Error." },
    );
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toContain("PR");
    expect(await foto()).toBe(antes);
    await a.pr(enPrueba, 999);
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${enPrueba}/vinculos/${unica.id}/quitar`, {
          motivo: "Error.",
        })
      ).statusCode,
    ).toBe(200);
  });

  it("un vínculo que no existe o es de otra tarea es 404", async () => {
    const uno = await a.en("desarrollo");
    const otro = await a.en("desarrollo");
    const [ajeno] = (await a.detalle(otro)).rondas[0].prs;
    const antes = await foto();
    for (const vid of [ajeno.id, 999999, "abc"]) {
      expect(
        (
          await b.pedir("admin", "POST", `/api/tareas/${uno}/vinculos/${vid}/quitar`, {
            motivo: "x",
          })
        ).statusCode,
      ).toBe(404);
    }
    expect(await foto()).toBe(antes);
  });
});

describe("rondas cerradas", () => {
  it("tras la ficha, la ronda queda igual aunque la siguiente cambie, y sus vínculos no se quitan", async () => {
    const id = await a.en("rechazada");
    const cerrada = (await a.detalle(id)).rondas[0];
    // Una issue de otro repositorio con el mismo número que la de la ronda 1 es otra issue.
    await a.issue(id, 100, REPO_COMUN);
    await a.pr(id, 300);
    const d = await a.detalle(id);
    expect(d.rondas[0]).toEqual(cerrada);
    expect(d.rondas[1]).toMatchObject({
      numero: 2,
      issues: [{ repositorio: REPO_COMUN, numero: 100 }],
      prs: [{ numero: 300 }],
    });
    expect(d).toMatchObject({ ronda: 2, numIssues: 1, numPrs: 1 });
    const antes = await foto();
    const res = await b.pedir(
      "admin",
      "POST",
      `/api/tareas/${id}/vinculos/${cerrada.prs[0].id}/quitar`,
      { motivo: "Error." },
    );
    expect(res.statusCode).toBe(409);
    expect(await foto()).toBe(antes);
  });

  it("la ronda abierta con una issue ya usada en otra ronda con otro repositorio sí se abre; con el mismo no", async () => {
    const id = await a.en("rechazada");
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
          tipo: "issue",
          numero: 100,
          repositorio: REPO_ALFA,
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await b.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
          tipo: "issue",
          numero: 100,
          repositorio: REPO_COMUN,
        })
      ).statusCode,
    ).toBe(201);
  });
});

describe("de la tarea al código y del código a la tarea", () => {
  it("una issue cubre varias tareas y la búsqueda devuelve todas, con su ronda", async () => {
    const uno = await a.en("planificada");
    const dos = await a.en("planificada");
    await a.issue(uno, 500, REPO_COMUN);
    await a.issue(dos, 500, REPO_COMUN);
    await a.pr(dos, 500, REPO_COMUN);
    const res = await buscar("alfa", REPO_COMUN, 500, "issue");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject([
      {
        tipo: "issue",
        repositorio: REPO_COMUN,
        numero: 500,
        ronda: 1,
        url: `https://github.com/${REPO_COMUN}/issues/500`,
        tarea: { id: uno, codigo: "DES-0001", columna: "desarrollo" },
      },
      { ronda: 1, tarea: { id: dos } },
    ]);
    // El tipo cuenta: solo una tarea tiene una PR con ese número.
    expect((await buscar("alfa", REPO_COMUN, 500, "pr")).json()).toMatchObject([
      { tipo: "pr", tarea: { id: dos } },
    ]);
    // Y la repetición de repositorio con otra capitalización busca lo mismo.
    expect((await buscar("alfa", "Org-Ejemplo/Paquete-Comun", 500, "issue")).json()).toHaveLength(
      2,
    );
    expect((await buscar("alfa", REPO_COMUN, 501, "issue")).json()).toEqual([]);
  });

  it("encuentra la ronda correcta de una tarea con varias rondas", async () => {
    const id = await a.en("rechazada");
    await a.issue(id, 101);
    const res = await buscar("admin", REPO_ALFA, 101, "issue");
    expect(res.json()).toMatchObject([
      { ronda: 2, tarea: { id, columna: "desarrollo", ronda: 2 } },
    ]);
    expect((await buscar("admin", REPO_ALFA, 100, "issue")).json()).toMatchObject([{ ronda: 1 }]);
  });

  it("aislamiento: cada persona solo encuentra tareas de sus aplicaciones, aunque el código sea el mismo", async () => {
    const delAlfa = await a.en("planificada");
    await a.issue(delAlfa, 7, REPO_COMUN);
    const delBeta = (
      await b.pedir("beta", "POST", "/api/tareas", {
        aplicacion: "beta",
        titulo: "De beta",
        descripcion: "x",
      })
    ).json().id as number;
    await a.planificar(delBeta);
    await a.issue(delBeta, 7, REPO_COMUN);

    const ids = async (quien: "alfa" | "beta" | "admin") =>
      ((await buscar(quien, REPO_COMUN, 7, "issue")).json() as { tarea: { id: number } }[]).map(
        (c) => c.tarea.id,
      );
    expect(await ids("alfa")).toEqual([delAlfa]);
    expect(await ids("beta")).toEqual([delBeta]);
    expect(await ids("admin")).toEqual([delAlfa, delBeta]);
    for (const quien of ["sinPapel", "sinAcceso", "otroPermiso"] as const) {
      expect((await buscar(quien, REPO_COMUN, 7, "issue")).statusCode).toBe(403);
    }
    expect(
      (
        await b.app.inject({
          method: "GET",
          url: `/api/vinculos?repositorio=${REPO_COMUN}&numero=7&tipo=issue`,
        })
      ).statusCode,
    ).toBe(401);
  });

  it("una aplicación retirada de la configuración solo aparece para el administrador general", async () => {
    const id = await a.en("desarrollo");
    const { banco: sinAlfa, cerrar: cerrarOtro } = await crearBanco(bd, {
      aplicaciones: APLICACIONES.filter((x) => x.clave !== "alfa"),
    });
    try {
      const consulta = `/api/vinculos?repositorio=${REPO_ALFA}&numero=100&tipo=issue`;
      expect((await sinAlfa.pedir("admin", "GET", consulta)).json()).toMatchObject([
        { tarea: { id, aplicacionActiva: false } },
      ]);
      expect((await sinAlfa.pedir("beta", "GET", consulta)).json()).toEqual([]);
    } finally {
      await cerrarOtro();
    }
  });

  it.each([
    ["sin parámetros", ""],
    ["sin tipo", `?repositorio=${REPO_ALFA}&numero=1`],
    ["tipo desconocido", `?repositorio=${REPO_ALFA}&numero=1&tipo=commit`],
    ["número que no es número", `?repositorio=${REPO_ALFA}&numero=uno&tipo=pr`],
    ["número 0", `?repositorio=${REPO_ALFA}&numero=0&tipo=pr`],
    ["repositorio mal escrito", "?repositorio=repo&numero=1&tipo=pr"],
    ["parámetro desconocido", `?repositorio=${REPO_ALFA}&numero=1&tipo=pr&otro=1`],
  ])("la búsqueda con %s es 400", async (_caso, consulta) => {
    expect((await b.pedir("admin", "GET", `/api/vinculos${consulta}`)).statusCode).toBe(400);
  });
});

describe("huecos: tareas en desarrollo sin PR", () => {
  it("el filtro sinPr solo trae las de desarrollo cuya ronda en curso no tiene PR", async () => {
    const sinPr = await a.en("planificada");
    await a.issue(sinPr, 1);
    const conPr = await a.en("desarrollo");
    const enPrueba = await a.en("prueba");
    const enBacklog = await a.en("backlog");
    // En la ronda 2 de una tarea rechazada no cuentan las PR de la ronda 1.
    const segunda = await a.en("rechazada");
    await a.issue(segunda, 101);
    expect([conPr, enPrueba, enBacklog].length).toBe(3);

    const ids = async (consulta: string) =>
      ((await b.pedir("admin", "GET", `/api/tareas${consulta}`)).json() as { id: number }[])
        .map((t) => t.id)
        .sort((x, y) => x - y);
    expect(await ids("?sinPr=true")).toEqual([sinPr, segunda].sort((x, y) => x - y));
    expect(await ids("?sinPr=true&aplicacion=alfa")).toEqual(
      [sinPr, segunda].sort((x, y) => x - y),
    );
    expect(await ids("?sinPr=true&aplicacion=beta")).toEqual([]);
    await a.pr(sinPr, 2);
    expect(await ids("?sinPr=true")).toEqual([segunda]);
    expect((await b.pedir("admin", "GET", "/api/tareas?sinPr=false")).statusCode).toBe(400);
    // Y solo entre las aplicaciones de la persona.
    expect((await b.pedir("beta", "GET", "/api/tareas?sinPr=true")).json()).toEqual([]);
  });
});
