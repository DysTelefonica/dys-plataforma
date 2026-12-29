import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { TODAS_LAS_ORDENES } from "../src/server/ordenes.js";
import { type Nivel, type Orden, ordenesSchema, PARTES } from "../src/shared/ordenes.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "./ayudas.js";
import { inventado } from "./catalogo-inventado.js";
import { foto, rutasDelServidor } from "./maquinas-ayudas.js";
import { enviar, PERFILES, type Perfil, preparar } from "./ordenes-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  PNG,
  type TokenPrueba,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * El tablero con el pase de un token personal: lo que el token puede es lo que dicen sus ámbitos Y lo que puede la
 * persona; lo delicado con ámbito queda pendiente de confirmación (202) sin tocar la tarea; el servidor decide en cada
 * petición, con la aplicación real y pases firmados.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let carpeta: string;

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "token-ambitos-"));
  for (const clave of ["alfa", "beta"]) {
    await writeFile(join(carpeta, `${clave}.json`), JSON.stringify(inventado(clave)));
  }
  bd = await crearBaseDeDatos();
  ({ banco: b, cerrar } = await crearBanco(bd, { carpetaCatalogos: carpeta }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});

const ambito = (parte: string, nivel: Nivel) => `tablero.${parte}:${nivel}`;
const token = (ambitos: string[]): TokenPrueba => ({ id: 7, nombre: "PC de casa", ambitos });
const TODOS_CAMBIAR = PARTES.map((p) => ambito(p, "cambiar"));
const sinLaParte = (parte: string) =>
  TODOS_CAMBIAR.filter((a) => !a.startsWith(`tablero.${parte}:`));

const perfil = (nombre: string): Perfil => {
  const p = PERFILES.find((x) => x.nombre === nombre);
  if (!p) throw new Error(`Perfil desconocido: ${nombre}`);
  return p;
};
/** El mismo perfil, pero con el pase de un token con esos ámbitos. */
const conToken = (p: Perfil, ambitos: string[]): Perfil => ({
  ...p,
  extra: { ...p.extra, pase: { ...p.extra?.pase, token: token(ambitos) } },
});

/** Todo lo que una petición rechazada no debe tocar: las tareas con su detalle, las respuestas del catálogo y los ficheros. */
async function estado(): Promise<string> {
  const { rows } = await sql<{ n: number }>`
    SELECT (SELECT count(*) FROM desarrollo.catalogo_respuestas)
         + (SELECT count(*) FROM desarrollo.catalogo_participantes) AS n`.execute(bd.db);
  return JSON.stringify([await foto(b), rows, await b.ficheros()]);
}

const esperarRechazo = (
  res: { statusCode: number; json(): unknown },
  codigo?: string,
  ambitoEsperado?: string,
) => {
  expect(res.statusCode).toBe(403);
  const cuerpo = res.json() as { codigo?: string; ambito?: string };
  expect(cuerpo.codigo).toBe(codigo);
  if (ambitoEsperado !== undefined) expect(cuerpo.ambito).toBe(ambitoEsperado);
};

const noEsDelToken = (cuerpo: { codigo?: string }) => cuerpo.codigo !== "token_sin_ambito";

describe("cada orden declarada, con el ámbito del token y lo que la persona puede", () => {
  /** Quién no puede la orden: la primera persona de la lista a la que el servidor no se la ofrece. */
  const personas = [perfil("tramitador"), perfil("sin papel")];
  const noOfrecidas = new Map<Perfil, Set<string>>();
  beforeAll(async () => {
    for (const p of personas) {
      const res = await b.pedir(p.quien, "GET", "/api/ordenes", undefined, p.extra);
      noOfrecidas.set(
        p,
        new Set(ordenesSchema.parse(res.json()).ordenes.map((o: Orden) => o.nombre)),
      );
    }
  });
  const sinPermiso = (o: Orden) => personas.find((p) => !noOfrecidas.get(p)?.has(o.nombre));

  it.each(TODAS_LAS_ORDENES.map((o) => [o.nombre, o] as const))(
    "%s",
    async (_nombre, orden) => {
      const propio = ambito(orden.parte, orden.nivel);
      const administracion = perfil("administración general");
      const fuerte = orden.confirmacionFuerte;
      const fallos: string[] = [];
      const caso = async (
        que: string,
        p: Perfil,
        ambitos: string[],
        comprobar: (res: { statusCode: number; body: string; json(): unknown }) => string | null,
        deniega: boolean,
      ) => {
        await vaciar(bd.db);
        const envio = await preparar(b, p, orden);
        const antes = await estado();
        const res = await enviar(b, conToken(p, ambitos), orden, envio);
        const fallo = comprobar(res);
        if (fallo) fallos.push(`${que}: ${fallo} (${res.statusCode} ${res.body.slice(0, 160)})`);
        if (deniega && (await estado()) !== antes) fallos.push(`${que}: cambió datos al negarse`);
      };
      const dos = (res: { statusCode: number }) =>
        res.statusCode >= 200 && res.statusCode < 300 ? null : "debía salir bien";
      const pendiente = (res: { statusCode: number; json(): unknown }) => {
        if (res.statusCode !== 202) return "debía ser 202 confirmacion_pendiente";
        const c = res.json() as {
          codigo?: string;
          confirmacion?: { id?: number; estado?: string };
        };
        if (c.codigo !== "confirmacion_pendiente")
          return `el código debía ser confirmacion_pendiente`;
        if (c.confirmacion?.estado !== "pendiente" || typeof c.confirmacion?.id !== "number") {
          return "falta confirmacion pendiente";
        }
        return null;
      };
      const negada =
        (codigo: string | undefined, ambitoDicho?: string) =>
        (res: { statusCode: number; json(): unknown }) => {
          const c = res.json() as { codigo?: string; ambito?: string };
          if (res.statusCode !== 403) return "debía ser 403";
          if (c.codigo !== codigo) return `el código debía ser ${codigo} y es ${c.codigo}`;
          if (c.ambito !== ambitoDicho)
            return `el ámbito debía ser ${ambitoDicho} y es ${c.ambito}`;
          return null;
        };

      // El ámbito de la orden y la persona puede.
      await caso(
        "ámbito presente y la persona puede",
        administracion,
        [propio],
        fuerte ? pendiente : dos,
        fuerte,
      );
      // `cambiar` incluye `leer`.
      if (orden.nivel === "leer") {
        await caso(
          "cambiar incluye leer",
          administracion,
          [ambito(orden.parte, "cambiar")],
          dos,
          false,
        );
      }
      // El ámbito está y la persona no puede: manda la persona, no el token.
      const quien = sinPermiso(orden);
      if (quien) {
        await caso(
          "ámbito presente y la persona no puede",
          quien,
          [propio],
          (res) => {
            const c = res.json() as { codigo?: string };
            if (res.statusCode !== 403 && !(orden.parte === "catalogo" && res.statusCode === 404))
              return "debía negarla la persona (403)";
            return noEsDelToken(c) ? null : "no debía ser un rechazo del token";
          },
          true,
        );
      }
      // Falta el ámbito de la parte y la persona puede.
      await caso(
        "ámbito ausente y la persona puede",
        administracion,
        sinLaParte(orden.parte),
        negada("token_sin_ambito", propio),
        true,
      );
      // Solo `leer` cuando hace falta `cambiar`.
      if (orden.nivel === "cambiar") {
        await caso(
          "solo leer cuando hace falta cambiar",
          administracion,
          [ambito(orden.parte, "leer")],
          negada("token_sin_ambito", propio),
          true,
        );
      }
      expect(fallos).toEqual([]);
    },
    60_000,
  );

  it("solo una orden queda sin una persona a la que el servidor no se la ofrezca: la lista de catálogos, que es de cualquiera", () => {
    expect(TODAS_LAS_ORDENES.filter((o) => !sinPermiso(o)).map((o) => o.nombre)).toEqual([
      "listar-catalogos",
    ]);
  });
});

describe("rutas sin orden y rutas públicas", () => {
  const completo = TODOS_CAMBIAR;
  const pedir = (
    metodo: "GET" | "HEAD" | "POST" | "PUT" | "DELETE",
    url: string,
    cuerpo?: object,
  ) => b.pedirConToken("admin", token(completo), metodo, url, cuerpo);

  it("toda ruta real de /api sin orden se niega con un token, y solo quedan libres las de lectura declaradas y las públicas", async () => {
    const conOrden = new Set(TODAS_LAS_ORDENES.map((o) => `${o.metodo} ${o.ruta}`));
    const sinOrden = rutasDelServidor(b.app).filter(
      (r) => /^[A-Z]+ \/api(\/|$)/.test(r) && !conOrden.has(r),
    );
    expect(sinOrden.sort()).toEqual([
      "GET /api/confirmaciones",
      "GET /api/confirmaciones/:id",
      "GET /api/healthz",
      "GET /api/me",
      "GET /api/ordenes",
      "GET /api/yo-maquina",
      "POST /api/confirmaciones/:id/confirmar",
      "POST /api/confirmaciones/:id/rechazar",
      "POST /api/token",
    ]);
    for (const [metodo, url] of [
      ["GET", "/api/yo-maquina"],
      ["GET", "/api/confirmaciones"],
      ["POST", "/api/confirmaciones/1/confirmar"],
      ["POST", "/api/confirmaciones/1/rechazar"],
    ] as const) {
      const res = await pedir(metodo, url, metodo === "POST" ? {} : undefined);
      expect(res.statusCode, `${metodo} ${url}`).toBe(403);
      expect(res.body).not.toContain("clientId");
    }
  });

  it("`GET /api/ordenes`, `GET /api/me` y la salud siguen abiertos con cualquier ámbito", async () => {
    const solo = token([ambito("informes", "leer")]);
    for (const url of ["/api/ordenes", "/api/me", "/api/healthz"]) {
      const res = await b.pedirConToken("admin", solo, "GET", url);
      expect(res.statusCode, url).toBe(200);
    }
  });

  it("una ruta que no existe, o un método que no tiene, se niega igual (403) y no cuenta qué hay", async () => {
    for (const [metodo, url] of [
      ["GET", "/api/no-existe"],
      ["POST", "/api/tareas/1/otra-cosa"],
      ["DELETE", "/api/tareas/1"],
      ["PUT", "/api/tareas"],
      ["GET", "/api/tareas/1/"],
    ] as const) {
      const res = await pedir(metodo, url, metodo === "GET" ? undefined : {});
      expect(res.statusCode, `${metodo} ${url}`).toBe(403);
    }
  });

  it("HEAD se comporta como su GET: con ámbito pasa, sin él es la misma negación, y en una ruta sin orden se niega", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin");
    const con = await b.pedirConToken(
      "admin",
      token([ambito("tareas", "leer")]),
      "HEAD",
      `/api/tareas/${id}`,
    );
    expect(con.statusCode).toBe(200);
    const sin = token([ambito("vinculos", "leer")]);
    const cabeza = await b.pedirConToken("admin", sin, "HEAD", `/api/tareas/${id}`);
    const lectura = await b.pedirConToken("admin", sin, "GET", `/api/tareas/${id}`);
    expect(cabeza.statusCode).toBe(403);
    expect(lectura.statusCode).toBe(403);
    expect((lectura.json() as { codigo: string }).codigo).toBe("token_sin_ambito");
    expect((await pedir("HEAD", "/api/yo-maquina")).statusCode).toBe(403);
    expect((await pedir("HEAD", `/api/tareas/${id}/pantallazos/1`)).statusCode).not.toBe(403);
  });

  it("lo que no es de /api no cambia: una descarga responde igual con el pase de un token que sin él", async () => {
    const con = await b.pedirConToken(
      "admin",
      token([ambito("informes", "leer")]),
      "GET",
      "/descargas/dys/version.json",
    );
    const sin = await b.app.inject({ method: "GET", url: "/descargas/dys/version.json" });
    expect([con.statusCode, con.body]).toEqual([sin.statusCode, sin.body]);
  });
});

describe("lo delicado con un token exige ámbito y queda pendiente de confirmación", () => {
  const TODOS = [...TODOS_CAMBIAR];

  it("con el ámbito adecuado devuelve 202 `confirmacion_pendiente` y no cambia nada en las tareas", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.en("prueba");
    const libre = await a.alta("admin");
    const subido = await b.pedir("admin", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
      cabeceras: { "content-type": "image/png" },
    });
    expect(subido.statusCode, subido.body).toBe(201);
    const antes = await estado();
    const t = token(TODOS);
    const intentos: [string, "POST", string, object][] = [
      [
        "ficha",
        "POST",
        `/api/tareas/${id}/ficha`,
        { ronda: 1, resultado: "aprobada", probado: "Lo probado." },
      ],
      [
        "retirar",
        "POST",
        `/api/tareas/${id}/pantallazos/${subido.json().id}/retirar`,
        { motivo: "Un motivo." },
      ],
      [
        "a aprobada",
        "POST",
        `/api/tareas/${libre}/recolocar`,
        { de: "backlog", a: "aprobada", motivo: "Un motivo." },
      ],
      [
        "a rechazada",
        "POST",
        `/api/tareas/${libre}/recolocar`,
        { de: "backlog", a: "rechazada", motivo: "Un motivo." },
      ],
    ];
    for (const [que, metodo, url, cuerpo] of intentos) {
      const res = await b.pedirConToken("admin", t, metodo, url, cuerpo);
      expect(res.statusCode, que).toBe(202);
      expect(res.headers["cache-control"], que).toBe("no-store");
      expect(res.json(), que).toMatchObject({
        codigo: "confirmacion_pendiente",
        confirmacion: { estado: "pendiente" },
      });
    }
    expect(await estado()).toBe(antes);
    expect((await a.detalle(id)).columna).toBe("prueba");
    expect((await a.detalle(libre)).columna).toBe("backlog");
  });

  it("sin el ámbito requerido, 403 `token_sin_ambito` y no cambia nada ni crea confirmaciones", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.en("prueba");
    const libre = await a.alta("admin");
    const subido = await b.pedir("admin", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
      cabeceras: { "content-type": "image/png" },
    });
    expect(subido.statusCode, subido.body).toBe(201);
    const antes = await estado();

    const sinAprobar = token(TODOS.filter((x) => !x.startsWith("tablero.aprobar:")));
    const sinTareas = token(TODOS.filter((x) => !x.startsWith("tablero.tareas:")));
    esperarRechazo(
      await b.pedirConToken("admin", sinAprobar, "POST", `/api/tareas/${id}/ficha`, {
        ronda: 1,
        resultado: "aprobada",
        probado: "Lo probado.",
      }),
      "token_sin_ambito",
      "tablero.aprobar:cambiar",
    );
    esperarRechazo(
      await b.pedirConToken("admin", sinAprobar, "POST", `/api/tareas/${libre}/recolocar`, {
        de: "backlog",
        a: "aprobada",
        motivo: "Un motivo.",
      }),
      "token_sin_ambito",
      "tablero.aprobar:cambiar",
    );
    esperarRechazo(
      await b.pedirConToken(
        "admin",
        sinTareas,
        "POST",
        `/api/tareas/${id}/pantallazos/${subido.json().id}/retirar`,
        { motivo: "Un motivo." },
      ),
      "token_sin_ambito",
      "tablero.tareas:cambiar",
    );
    expect(await estado()).toBe(antes);
  });

  it("como control, la misma persona sin token sí aprueba y mueve a «Aprobadas» directamente", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.alta("admin");
    const res = await b.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, {
      de: "backlog",
      a: "aprobada",
      motivo: "Un motivo.",
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("el movimiento libre depende de la columna de destino", () => {
  const libre = (id: number, a: string, ambitos: string[], extra: object = {}) =>
    b.pedirConToken("admin", token(ambitos), "POST", `/api/tareas/${id}/recolocar`, {
      de: "backlog",
      a,
      motivo: "Un motivo.",
      ...extra,
    });

  it("a una columna normal se hace con `tareas:cambiar`, y no hace falta `aprobar`", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.alta("admin");
    const res = await libre(id, "planificada", [ambito("tareas", "cambiar")]);
    expect(res.statusCode, res.body).toBe(200);
    expect((await a.detalle(id)).columna).toBe("planificada");
  });

  it("a una columna normal sin `tareas:cambiar` (solo leer, o solo `aprobar`) se niega y dice qué ámbito falta", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.alta("admin");
    const antes = await estado();
    for (const ambitos of [
      [ambito("tareas", "leer")],
      [ambito("aprobar", "cambiar")],
      TODOS_CAMBIAR.filter((x) => !x.startsWith("tablero.tareas:")),
    ]) {
      const res = await libre(id, "planificada", ambitos);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({
        codigo: "token_sin_ambito",
        ambito: "tablero.tareas:cambiar",
      });
    }
    expect(await estado()).toBe(antes);
  });

  it.each(["aprobada", "rechazada"])(
    "a «%s» exige `aprobar:cambiar` y con él queda en 202 `confirmacion_pendiente` sin mover la tarea",
    async (destino) => {
      await vaciar(bd.db);
      const a = atajos(b);
      const id = await a.alta("admin");
      const antes = await estado();
      for (const ambitos of [
        TODOS_CAMBIAR,
        [ambito("tareas", "cambiar"), ambito("aprobar", "cambiar")],
        [ambito("aprobar", "cambiar")],
      ]) {
        const res = await libre(id, destino, ambitos);
        expect(res.statusCode).toBe(202);
        expect(res.json()).toMatchObject({ codigo: "confirmacion_pendiente" });
      }
      for (const ambitos of [[ambito("tareas", "cambiar")], [ambito("aprobar", "leer")]]) {
        const res = await libre(id, destino, ambitos);
        esperarRechazo(res, "token_sin_ambito", "tablero.aprobar:cambiar");
      }
      expect(await estado()).toBe(antes);
    },
  );

  it("con un cuerpo que no vale, la ruta responde 400 con el ámbito y 403 sin él: nunca deja pasar", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.alta("admin");
    const antes = await estado();
    const cuerpos: unknown[] = [
      {},
      { a: "zzz" },
      { a: ["aprobada"] },
      { a: "Aprobada" },
      [],
      { de: "backlog" },
    ];
    for (const cuerpo of cuerpos) {
      const con = await b.pedirConToken(
        "admin",
        token([ambito("tareas", "cambiar")]),
        "POST",
        `/api/tareas/${id}/recolocar`,
        cuerpo as object,
      );
      expect(con.statusCode, JSON.stringify(cuerpo)).toBe(400);
      const sin = await b.pedirConToken(
        "admin",
        token([ambito("tareas", "leer"), ambito("aprobar", "cambiar")]),
        "POST",
        `/api/tareas/${id}/recolocar`,
        cuerpo as object,
      );
      expect(sin.statusCode, JSON.stringify(cuerpo)).toBe(403);
      expect(sin.json()).toMatchObject({
        codigo: "token_sin_ambito",
        ambito: "tablero.tareas:cambiar",
      });
    }
    expect(await estado()).toBe(antes);
  });
});

describe("sin el ámbito, la negación es la misma exista o no la tarea", () => {
  it("la misma respuesta, byte a byte, para una tarea que existe y para una que no, en cada ruta con tarea", async () => {
    await vaciar(bd.db);
    const a = atajos(b);
    const id = await a.en("prueba");
    const sinTareas = token([ambito("vinculos", "leer")]);
    const rutas: ["GET" | "POST" | "PUT", (n: number) => string, object | undefined][] = [
      ["GET", (n) => `/api/tareas/${n}`, undefined],
      [
        "PUT",
        (n) => `/api/tareas/${n}`,
        {
          titulo: "x",
          descripcion: "y",
          pantalla: "",
          antes: { titulo: "a", descripcion: "b", pantalla: "" },
        },
      ],
      [
        "POST",
        (n) => `/api/tareas/${n}/planificar`,
        { fechaPrevista: "2027-01-10", motivo: "Un motivo." },
      ],
      ["POST", (n) => `/api/tareas/${n}/descartar`, { motivo: "Un motivo." }],
      [
        "PUT",
        (n) => `/api/tareas/${n}/fechas`,
        { fechaPrevista: "2027-01-10", motivo: "Un motivo." },
      ],
      ["PUT", (n) => `/api/tareas/${n}/personas`, { resolutores: ["Persona Prueba03"] }],
      ["POST", (n) => `/api/tareas/${n}/mover`, { a: "prueba" }],
      ["POST", (n) => `/api/tareas/${n}/recolocar`, { de: "prueba", a: "planificada" }],
      ["POST", (n) => `/api/tareas/${n}/comentarios`, { texto: "Un comentario." }],
      ["GET", (n) => `/api/tareas/${n}/pantallazos/1`, undefined],
      ["POST", (n) => `/api/tareas/${n}/vinculos/1/quitar`, { motivo: "Un motivo." }],
      [
        "POST",
        (n) => `/api/tareas/${n}/ficha`,
        { ronda: 1, resultado: "aprobada", probado: "Lo probado." },
      ],
      ["POST", (n) => `/api/tareas/${n}/pantallazos/1/retirar`, { motivo: "Un motivo." }],
    ];
    for (const [metodo, url, cuerpo] of rutas) {
      const existe = await b.pedirConToken("admin", sinTareas, metodo, url(id), cuerpo);
      const noExiste = await b.pedirConToken("admin", sinTareas, metodo, url(999_999), cuerpo);
      expect(existe.statusCode, `${metodo} ${url(id)}`).toBe(403);
      expect([noExiste.statusCode, noExiste.body], `${metodo} ${url(0)}`).toEqual([
        existe.statusCode,
        existe.body,
      ]);
    }
  });
});

describe("la comprobación de mismo origen", () => {
  const comentario = { texto: "Un comentario." };
  const ruta = (id: number) => `/api/tareas/${id}/comentarios`;
  const normal = () => token([ambito("tareas", "cambiar")]);

  /** Un pase firmado por el servidor de pruebas, sin ninguna de las cabeceras de un navegador. */
  const conPase = async (id: number, cabeceras: Record<string, string>, pase = {}) => {
    const persona = PERSONAS.admin;
    return b.app.inject({
      method: "POST",
      url: ruta(id),
      headers: {
        [CABECERA_PASE]: await firmarPase(b.claves, {
          nombre: persona.nombre,
          sub: persona.sub,
          adminGeneral: true,
          permisos: [],
          ...pase,
        }),
        ...cabeceras,
      },
      payload: comentario,
    });
  };

  it("un pase de token verificado y sin cookie no necesita Origin ni Sec-Fetch-Site", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin");
    const res = await b.pedirConToken("admin", normal(), "POST", ruta(id), comentario);
    expect(res.statusCode, res.body).toBe(201);
  });

  it("con cookie, la regla de hoy: sin Sec-Fetch-Site ni Origin, 403; de otro sitio, 403; del mismo sitio, pasa", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin");
    const antes = await estado();
    const cookie = { cookie: "sesion=abc" };
    const sin = await b.pedirConToken("admin", normal(), "POST", ruta(id), comentario, cookie);
    expect([sin.statusCode, sin.json()]).toEqual([
      403,
      { error: "Petición rechazada: viene de otro sitio." },
    ]);
    for (const cabeceras of [
      { ...cookie, "sec-fetch-site": "cross-site" },
      { ...cookie, origin: "https://otro-sitio.example" },
    ]) {
      const otro = await b.pedirConToken(
        "admin",
        normal(),
        "POST",
        ruta(id),
        comentario,
        cabeceras,
      );
      expect(otro.statusCode, JSON.stringify(cabeceras)).toBe(403);
    }
    expect(await estado()).toBe(antes);
    const mismo = await b.pedirConToken("admin", normal(), "POST", ruta(id), comentario, {
      ...cookie,
      "sec-fetch-site": "same-origin",
    });
    expect(mismo.statusCode, mismo.body).toBe(201);
  });

  it("el pase de la persona en la web (sin marca de token) sin Origin ni Sec-Fetch-Site sigue siendo 403", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin");
    const antes = await estado();
    const res = await conPase(id, {});
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "Petición rechazada: viene de otro sitio." },
    ]);
    expect(await estado()).toBe(antes);
  });

  it("un pase de token que no se verifica no queda exento: 401", async () => {
    await vaciar(bd.db);
    const id = await atajos(b).alta("admin");
    const ajenas = await crearClaves("otra-clave");
    const persona = PERSONAS.admin;
    const res = await b.app.inject({
      method: "POST",
      url: ruta(id),
      headers: {
        [CABECERA_PASE]: await firmarPase(ajenas, {
          nombre: persona.nombre,
          sub: persona.sub,
          adminGeneral: true,
          permisos: [],
          token: normal(),
        }),
      },
      payload: comentario,
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("`GET /api/ordenes` con un token da solo lo que el token puede hacer ahora", () => {
  const administracion = perfil("administración general");
  const cubre = (ambitos: string[], o: Orden) =>
    ambitos.includes(ambito(o.parte, "cambiar")) ||
    (o.nivel === "leer" && ambitos.includes(ambito(o.parte, "leer")));
  const ofrecidas = async (p: Perfil, ambitos: string[]) => {
    const con = conToken(p, ambitos);
    const res = await b.pedir(con.quien, "GET", "/api/ordenes", undefined, con.extra);
    expect(res.statusCode, res.body).toBe(200);
    return ordenesSchema.parse(res.json()).ordenes;
  };

  const JUEGOS: [string, string[]][] = [
    ["solo leer tareas", [ambito("tareas", "leer")]],
    [
      "cambiar tareas, vínculos y aprobar",
      [ambito("tareas", "cambiar"), ambito("vinculos", "cambiar"), ambito("aprobar", "cambiar")],
    ],
    ["todo en cambiar", TODOS_CAMBIAR],
    ["solo aprobar", [ambito("aprobar", "cambiar")]],
    ["solo catálogo e informes en leer", [ambito("catalogo", "leer"), ambito("informes", "leer")]],
  ];

  it.each(JUEGOS)(
    "%s: lista justo las órdenes con ámbito (incluidas las delicadas), y el servidor acepta el ejemplo de cada una y rechaza el de las demás",
    async (_que, ambitos) => {
      const listadas = await ofrecidas(administracion, ambitos);
      const nombres = listadas.map((o) => o.nombre);
      const esperadas = TODAS_LAS_ORDENES.filter((o) => cubre(ambitos, o)).map((o) => o.nombre);
      expect(nombres).toEqual(esperadas);
      // Una orden solo nombra, como siguientes, las que también se ofrecen.
      for (const o of listadas) {
        const completa = TODAS_LAS_ORDENES.find((x) => x.nombre === o.nombre) as Orden;
        expect(o.siguientes, o.nombre).toEqual(
          completa.siguientes.filter((s) => nombres.includes(s)),
        );
      }
      const conAmbitos = conToken(administracion, ambitos);
      const fallos: string[] = [];
      for (const orden of TODAS_LAS_ORDENES) {
        await vaciar(bd.db);
        const res = await enviar(b, conAmbitos, orden, await preparar(b, administracion, orden));
        if (nombres.includes(orden.nombre)) {
          if (orden.confirmacionFuerte) {
            if (res.statusCode !== 202)
              fallos.push(
                `${orden.nombre}: se ofrece como delicada y el servidor responde ${res.statusCode} ${res.body.slice(0, 100)}`,
              );
          } else if (res.statusCode < 200 || res.statusCode >= 300) {
            fallos.push(
              `${orden.nombre}: se ofrece y el servidor responde ${res.statusCode} ${res.body.slice(0, 100)}`,
            );
          }
        } else if (res.statusCode !== 403) {
          fallos.push(`${orden.nombre}: no se ofrece y el servidor responde ${res.statusCode}`);
        }
      }
      expect(fallos).toEqual([]);
    },
    180_000,
  );

  it("lo delicado sale con `confirmacionFuerte: true` cuando el token tiene su ámbito", async () => {
    const listadas = await ofrecidas(administracion, TODOS_CAMBIAR);
    for (const delicada of ["enviar-ficha", "retirar-pantallazo", "recolocar-a-resolucion"]) {
      const orden = listadas.find((o) => o.nombre === delicada);
      expect(orden?.confirmacionFuerte, delicada).toBe(true);
    }
    expect(listadas.find((o) => o.nombre === "recolocar-tarea")?.confirmacionFuerte).toBe(false);
  });

  it("es lo que ambos permiten: una persona sin papel con todos los ámbitos solo ve la lista de catálogos", async () => {
    const nombres = (await ofrecidas(perfil("sin papel"), TODOS_CAMBIAR)).map((o) => o.nombre);
    expect(nombres).toEqual(["listar-catalogos"]);
  });
});
