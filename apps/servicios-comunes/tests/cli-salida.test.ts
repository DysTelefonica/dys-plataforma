import { describe, expect, it } from "vitest";
import { ejecutar } from "../src/cli/ejecutar.js";

/* Lo que el CLI imprime cuando el servidor devuelve lo que no debe: el token, el secreto o caracteres de control. */

const SECRETO = "secreto-de-ejemplo-0123456789";
const TOKEN = "cabecera.contenido.firma-de-ejemplo";
/** Escape de terminal, retorno de carro, control C1, dirección, ancho cero y separador de línea. */
const RAROS = "\u001b[31m\r\u009b2J\u202e\u200b\u2028\ufeff";
const NO_IMPRIMIBLE = /[^\P{Cc}\n]|[\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/u;

const tarea = (x: string) => ({
  id: 1,
  codigo: `DES-0001${x}`,
  aplicacion: `alfa${x}`,
  titulo: `Título${x}`,
  descripcion: `Descripción${x}`,
  pantalla: x,
  columna: "desarrollo",
  ronda: 1,
  autor: `Persona Prueba01${x}`,
  creadaEn: "2026-12-01T10:00:00.000Z",
  fechaPrevista: `2027-01-10${x}`,
  fechaRealizacion: null,
  solicitantes: [`Persona Prueba01${x}`],
  resolutores: [],
  rondas: [
    {
      numero: 1,
      version: `v1${x}`,
      ficha: null,
      issues: [
        {
          id: 1,
          repositorio: `org-ejemplo/repo${x}`,
          numero: 2,
          url: `https://ejemplo.invalid/${x}`,
          creadoEn: "2026-12-02T10:00:00.000Z",
          motivoTarde: null,
        },
      ],
      prs: [],
    },
  ],
  movimientos: [],
  pantallazos: [],
});

type Respuestas = Record<string, () => Response>;
const json =
  (cuerpo: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(cuerpo), { status });

async function cli(argv: string[], respuestas: Respuestas) {
  let out = "";
  let err = "";
  const autorizaciones: (string | null)[] = [];
  const codigo = await ejecutar(argv, {
    env: {
      DESARROLLO_URL: "https://servidor.example/desarrollo",
      DESARROLLO_CLIENT_ID: "ia-lector",
      DESARROLLO_CLIENT_SECRET: SECRETO,
    },
    fetch: async (u, init) => {
      const ruta = String(u).replace("https://servidor.example/desarrollo", "").split("?")[0] ?? "";
      if (ruta === "/api/token") return json({ access_token: TOKEN })();
      autorizaciones.push(new Headers(init?.headers).get("authorization"));
      return (respuestas[ruta] ?? json({ error: "No está." }, 404))();
    },
    out: (t) => {
      out += t;
    },
    err: (t) => {
      err += t;
    },
    ahora: () => new Date("2026-12-15T10:00:00.000Z"),
    variablesCss: "",
  });
  return { codigo, out, err, todo: out + err, autorizaciones };
}

const yo = (x: string) => ({
  clientId: `ia-lector${x}`,
  nombre: `IA${x}`,
  alcances: ["leer", `actualizar${x}`],
  secretoCaducaEn: "2027-06-01T00:00:00.000Z",
  aplicaciones: [{ clave: `alfa${x}`, nombre: `Alfa${x}`, repositorio: "org-ejemplo/repo-alfa" }],
});
const servidor = (x: string): Respuestas => ({
  // Se pide antes que el token: ahí todavía no hay ninguno que repetir.
  "/api/healthz": json({ status: "ok", commit: `v1${x.replace(TOKEN, "")}` }),
  "/api/yo-maquina": json(yo(x)),
  "/api/tareas": json([tarea(x)]),
  "/api/tareas/1": json(tarea(x)),
});

const ORDENES = [["ver", "1"], ["traza", "1"], ["listar"], ["aplicaciones"], ["comprobar"]];
const EN_LOS_DOS_FORMATOS = ORDENES.flatMap((o) => [[o], [[...o, "--json"]]]);

describe("el token y el secreto", () => {
  it.each(EN_LOS_DOS_FORMATOS)("no salen con %j aunque el servidor los repita", async (orden) => {
    const r = await cli(orden, servidor(` ${TOKEN} ${SECRETO}`));
    expect(r.out).not.toBe("");
    expect(r.todo).not.toContain(TOKEN);
    expect(r.todo).not.toContain(SECRETO);
    expect(r.todo).toContain("[oculto]");
  });

  it.each([
    ["en JSON", json({ error: `No vale: Bearer ${TOKEN}` }, 400)],
    [
      "con sus letras escapadas",
      () => new Response(`{"error":"\\u0063${TOKEN.slice(1)}"}`, { status: 400 }),
    ],
  ])("no salen en un error del servidor %s", async (_caso, respuesta) => {
    const r = await cli(["ver", "1"], { "/api/tareas/1": respuesta });
    expect(r.codigo).toBe(1);
    expect(r.todo).toContain("[oculto]");
    expect(r.todo).not.toContain(TOKEN);
  });

  it("el token nuevo se usa aunque sea igual que el caducado", async () => {
    let veces = 0;
    const r = await cli(["ver", "1"], {
      "/api/tareas/1": () => (++veces === 1 ? json({}, 401) : json(tarea("")))(),
    });
    expect([r.codigo, veces]).toEqual([0, 2]);
    expect(r.autorizaciones).toEqual([`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]);
  });
});

describe("caracteres de control", () => {
  it.each(EN_LOS_DOS_FORMATOS)("no salen con %j", async (orden) => {
    const r = await cli(orden, servidor(RAROS));
    expect(r.out).not.toBe("");
    expect(r.todo).not.toMatch(NO_IMPRIMIBLE);
  });

  it("no salen en un error del servidor", async () => {
    const r = await cli(["ver", "1"], { "/api/tareas/1": json({ error: `No vale${RAROS}` }, 400) });
    expect(r.err).toContain("No vale");
    expect(r.todo).not.toMatch(NO_IMPRIMIBLE);
  });

  it("con --json van escapados: quien lo lee recibe el dato entero", async () => {
    const r = await cli(["ver", "1", "--json"], servidor(RAROS));
    expect(JSON.parse(r.out)).toEqual(tarea(RAROS));
  });

  it("las tildes, los emojis compuestos y los saltos de línea se conservan", async () => {
    const familia = "👨\u200d👩\u200d👧";
    const r = await cli(["ver", "1"], servidor(` ñ «á» ${familia}`));
    expect(r.out).toContain(`Título ñ «á» ${familia}`);
    expect(r.out.split("\n").length).toBeGreaterThan(5);
  });
});
