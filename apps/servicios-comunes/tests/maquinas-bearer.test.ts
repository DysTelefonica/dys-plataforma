import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { revocarCliente, rotarCliente } from "../src/server/clientes.js";
import type { Database } from "../src/server/db.js";
import { CABECERA_PASE, firmarPase } from "./ayudas.js";
import {
  type Abierto,
  AHORA,
  abrirBanco,
  type Cliente,
  forjar,
  foto,
  OTRO_SECRETO_JWT,
  peticionCruda,
  rutasDelServidor,
  SIN_SESION,
  sinFirma,
} from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let admin: Cliente;
let editor: Cliente;
let lector: Cliente;
const ahoraS = Math.floor(new Date(AHORA).getTime() / 1000);

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  a = await abrirBanco(bd);
});
afterAll(async () => {
  await a.cerrar();
  await bd.cerrar();
});
beforeEach(async () => {
  a.reloj.actual = new Date(AHORA);
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  admin = await a.darDeAlta("ia-admin", ["leer", "actualizar", "administrar"]);
  editor = await a.darDeAlta("ia-editor", ["leer", "actualizar"]);
  lector = await a.darDeAlta("ia-lector", ["leer"]);
});
afterEach(() => {
  a.reloj.actual = new Date(AHORA);
});

const ALTA = {
  aplicacion: "alfa",
  titulo: "No debe crearse",
  descripcion: "x",
  solicitantes: ["Alguien"],
};

describe("un Bearer válido", () => {
  it("acepta un token bien formado (control de las pruebas de ataque)", async () => {
    expect((await a.api(await forjar("ia-admin"), "GET", "/api/tareas")).statusCode).toBe(200);
  });

  it.each(["Bearer", "bearer", "BEARER", "BeArEr"])(
    "acepta el esquema «%s» sin distinguir mayúsculas",
    async (esquema) => {
      const res = await a.banco.app.inject({
        method: "GET",
        url: "/api/tareas",
        headers: { authorization: `${esquema} ${admin.token}` },
      });
      expect(res.statusCode).toBe(200);
    },
  );

  it.each([
    ["sin token", "Bearer"],
    ["sin token y con espacio", "Bearer "],
    ["con dos tokens", "Bearer a b"],
    ["pegado al esquema", "Bearerabc"],
    ["otro esquema", "Basic YWRtaW46YWRtaW4="],
  ])("rechaza un Authorization %s", async (_caso, cabecera) => {
    const res = await a.banco.app.inject({
      method: "GET",
      url: "/api/tareas",
      headers: { authorization: cabecera },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(SIN_SESION);
  });

  it("sin pase ni Bearer responde 401 «Sesión no iniciada.»", async () => {
    const res = await a.api(undefined, "GET", "/api/tareas");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(SIN_SESION);
  });
});

describe("tokens que el servidor debe rechazar (401, sin cambiar nada)", () => {
  const futuro = ahoraS + 3600;
  const falsos: [string, () => Promise<string> | string][] = [
    ["caducado", () => forjar("ia-admin", { iat: ahoraS - 1000, exp: ahoraS - 1 })],
    ["caducado justo ahora", () => forjar("ia-admin", { exp: ahoraS })],
    ["firmado con otro secreto", () => forjar("ia-admin", { clave: OTRO_SECRETO_JWT })],
    ["alg HS512", () => forjar("ia-admin", { alg: "HS512" })],
    ["alg none", () => sinFirma("ia-admin")],
    ["audience equivocada", () => forjar("ia-admin", { aud: "otra-aplicacion" })],
    ["issuer equivocado", () => forjar("ia-admin", { iss: "otro-emisor" })],
    ["sin scope", () => forjar("ia-admin", { scope: null })],
    ["scope repetido", () => forjar("ia-admin", { scope: "leer leer actualizar administrar" })],
    [
      "scope como lista",
      () => forjar("ia-admin", { scope: ["leer", "actualizar", "administrar"] }),
    ],
    ["scope vacío", () => forjar("ia-admin", { scope: "" })],
    [
      "scope con un alcance que el cliente no tiene",
      () => forjar("ia-lector", { scope: "leer administrar" }),
    ],
    ["scope con menos alcances que el cliente", () => forjar("ia-admin", { scope: "leer" })],
    [
      "scope fuera del orden canónico",
      () => forjar("ia-admin", { scope: "administrar actualizar leer" }),
    ],
    ["sin versión del secreto", () => forjar("ia-admin", { sv: null })],
    ["versión del secreto de otra época", () => forjar("ia-admin", { sv: 2 })],
    ["sin exp", () => forjar("ia-admin", { sinExp: true })],
    ["sin iat", () => forjar("ia-admin", { sinIat: true })],
    ["iat en el futuro", () => forjar("ia-admin", { iat: futuro, exp: futuro + 900 })],
    ["nbf en el futuro", () => forjar("ia-admin", { nbf: futuro })],
    [
      "más viejo que su duración máxima",
      () => forjar("ia-admin", { iat: ahoraS - 7200, exp: ahoraS + 7200 }),
    ],
    ["cliente inexistente", () => forjar("no-existe")],
    ["cliente con formato inválido", () => forjar("Administrador!")],
    ["basura", () => "esto.no.es-un-jwt"],
  ];

  it.each(falsos)("%s", async (_nombre, hacer) => {
    const antes = await foto(a.banco);
    const res = await a.api(await hacer(), "POST", "/api/tareas", ALTA);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(SIN_SESION);
    expect(await foto(a.banco)).toBe(antes);
    // Y con el mismo token tampoco se lee.
    expect((await a.api(await hacer(), "GET", "/api/tareas")).statusCode).toBe(401);
  });

  it("acepta un iat unos segundos adelantado (relojes distintos) pero no uno lejano", async () => {
    const poco = await forjar("ia-admin", { iat: ahoraS + 3, exp: ahoraS + 903 });
    expect((await a.api(poco, "GET", "/api/tareas")).statusCode).toBe(200);
  });

  it("caduca exactamente a los 900 s, según el reloj de la aplicación", async () => {
    a.reloj.actual = new Date(new Date(AHORA).getTime() + 899_000);
    expect((await a.api(admin.token, "GET", "/api/tareas")).statusCode).toBe(200);
    a.reloj.actual = new Date(new Date(AHORA).getTime() + 901_000);
    expect((await a.api(admin.token, "GET", "/api/tareas")).statusCode).toBe(401);
  });
});

describe("rotar, revocar o caducar invalida lo ya emitido en la siguiente llamada", () => {
  it("al revocar, el token deja de valer y los demás clientes siguen", async () => {
    expect((await a.api(admin.token, "GET", "/api/tareas")).statusCode).toBe(200);
    await revocarCliente(bd.db, a.ahora, "ia-admin");
    const res = await a.api(admin.token, "GET", "/api/tareas");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(SIN_SESION);
    expect((await a.api(editor.token, "GET", "/api/tareas")).statusCode).toBe(200);
    expect((await a.api(lector.token, "GET", "/api/tareas")).statusCode).toBe(200);
  });

  it("al rotar, el token anterior deja de valer, el secreto anterior también y el nuevo sí", async () => {
    const { secreto } = await rotarCliente(bd.db, a.ahora, "ia-editor");
    expect((await a.api(editor.token, "GET", "/api/tareas")).statusCode).toBe(401);
    expect((await a.pedirToken("ia-editor", editor.secreto)).statusCode).toBe(401);
    const nuevo = await a.pedirToken("ia-editor", secreto);
    expect(nuevo.statusCode).toBe(200);
    expect((await a.api(nuevo.json().access_token, "GET", "/api/tareas")).statusCode).toBe(200);
    // Una forja con la versión vieja y el secreto JWT correcto tampoco vale.
    expect(
      (
        await a.api(
          await forjar("ia-editor", { scope: "leer actualizar", sv: 1 }),
          "GET",
          "/api/tareas",
        )
      ).statusCode,
    ).toBe(401);
  });

  it("si el secreto del cliente caduca después de emitir el token, deja de valer", async () => {
    await sql`UPDATE desarrollo.clientes SET secreto_caduca_en = ${new Date(a.reloj.actual.getTime() - 1)} WHERE client_id = 'ia-editor'`.execute(
      bd.db,
    );
    expect((await a.api(editor.token, "GET", "/api/tareas")).statusCode).toBe(401);
    expect((await a.api(lector.token, "GET", "/api/tareas")).statusCode).toBe(200);
  });

  it("si cambian los alcances del cliente, el token con los antiguos deja de valer", async () => {
    await sql`UPDATE desarrollo.clientes SET alcances = ARRAY['leer']::text[] WHERE client_id = 'ia-editor'`.execute(
      bd.db,
    );
    expect((await a.api(editor.token, "GET", "/api/tareas")).statusCode).toBe(401);
    const nuevo = await a.pedirToken("ia-editor", editor.secreto);
    expect((await a.api(nuevo.json().access_token, "GET", "/api/tareas")).statusCode).toBe(200);
  });
});

describe("cabecera Authorization repetida", () => {
  const valida = () => `Bearer ${admin.token}`;
  const casos: [string, () => string[]][] = [
    ["válida y luego válida", () => ["Authorization", valida(), "Authorization", valida()]],
    ["válida y luego basura", () => ["Authorization", valida(), "Authorization", "Bearer basura"]],
    ["basura y luego válida", () => ["Authorization", "Bearer basura", "Authorization", valida()]],
    [
      "válida y luego otro esquema",
      () => ["Authorization", valida(), "Authorization", "Basic YWRtaW46YWRtaW4="],
    ],
    [
      "otro esquema y luego válida",
      () => ["Authorization", "Basic YWRtaW46YWRtaW4=", "Authorization", valida()],
    ],
    ["con otra capitalización", () => ["authorization", valida(), "AUTHORIZATION", valida()]],
    ["la segunda vacía", () => ["Authorization", valida(), "Authorization", ""]],
    [
      "tres veces",
      () => ["Authorization", valida(), "authorization", valida(), "Authorization", valida()],
    ],
  ];

  it("una sola cabecera válida entra (control de las pruebas siguientes)", async () => {
    const res = await peticionCruda(a.banco.app, "/api/tareas", ["Authorization", valida()]);
    expect(res.status).toBe(200);
  });

  it.each(casos)("%s: 401 en cualquier orden", async (_caso, cabeceras) => {
    const res = await peticionCruda(a.banco.app, "/api/tareas", cabeceras());
    expect(res.status).toBe(401);
    expect(JSON.parse(res.cuerpo)).toEqual(SIN_SESION);
  });
});

describe("personas y máquinas no se mezclan", () => {
  const pedirConPase = (token: string | undefined, url = "/api/tareas") =>
    a.banco.pedir("admin", "GET", url, undefined, {
      ...(token && { cabeceras: { authorization: `Bearer ${token}` } }),
    });

  it("una persona con pase entra; con pase y Bearer válido a la vez, se rechaza (401)", async () => {
    expect((await pedirConPase(undefined)).statusCode).toBe(200);
    for (const token of [admin.token, "basura", lector.token]) {
      const res = await pedirConPase(token);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(SIN_SESION);
    }
  });

  it("con pase y Bearer nunca se escribe (la persona no queda como autora ni la máquina)", async () => {
    const antes = await foto(a.banco);
    const res = await a.banco.pedir("admin", "POST", "/api/tareas", ALTA, {
      cabeceras: { authorization: `Bearer ${admin.token}` },
    });
    expect(res.statusCode).toBe(401);
    expect(await foto(a.banco)).toBe(antes);
  });

  it("el pase de una persona usado como Bearer no vale", async () => {
    const pase = await firmarPase(a.banco.claves, { adminGeneral: true });
    const res = await a.api(pase, "GET", "/api/tareas");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(SIN_SESION);
  });

  it("el token de una máquina usado como pase no vale", async () => {
    for (const cabeceras of [{ [CABECERA_PASE]: admin.token }]) {
      const res = await a.banco.app.inject({
        method: "GET",
        url: "/api/tareas",
        headers: cabeceras,
      });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(SIN_SESION);
    }
  });
});

describe("rutas que son solo de personas", () => {
  it("/api/me no admite un Bearer, con ningún alcance", async () => {
    for (const c of [admin, editor, lector]) {
      const res = await a.api(c.token, "GET", "/api/me");
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(SIN_SESION);
    }
    expect((await a.banco.pedir("admin", "GET", "/api/me")).statusCode).toBe(200);
  });

  it("la ficha de prueba es 403 para una máquina sea cual sea su alcance, y no cambia nada", async () => {
    const { en } = atajos(a.banco);
    const id = await en("prueba");
    const antes = await foto(a.banco);
    const cuerpo = { ronda: 1, resultado: "aprobada", probado: "Probado a fondo." };
    for (const c of [admin, editor, lector]) {
      const res = await a.api(c.token, "POST", `/api/tareas/${id}/ficha`, cuerpo);
      expect(res.statusCode, c.id).toBe(403);
    }
    expect(await foto(a.banco)).toBe(antes);
    // La persona sí puede (control).
    expect(
      (await a.banco.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, cuerpo)).statusCode,
    ).toBe(200);
  });

  it("una máquina con todos los alcances solo llega a estas rutas; cualquier otra está cerrada", async () => {
    const todo = await a.darDeAlta("ia-todo", ["leer", "actualizar", "administrar"]);
    const abiertas: string[] = [];
    for (const ruta of rutasDelServidor(a.banco.app).filter((r) => r.includes(" /api/"))) {
      const [metodo, patron] = ruta.split(" ") as ["GET" | "POST" | "PUT", string];
      const url = patron.replace(/:\w+/g, "1");
      const res = await a.api(todo.token, metodo, url, metodo === "GET" ? undefined : ALTA);
      const cerrada =
        res.statusCode === 401 ||
        (res.statusCode === 403 && res.json().error === "Esta operación es solo para personas.");
      if (!cerrada) abiertas.push(ruta);
    }
    // Abrir una ruta a las máquinas es una decisión: se declara en la ruta y se añade aquí.
    expect(abiertas.sort()).toEqual(
      [
        "GET /api/aplicaciones/:clave/version",
        "GET /api/healthz",
        "GET /api/informe",
        "GET /api/tareas",
        "GET /api/tareas/:id",
        "GET /api/tareas/:id/pantallazos/:pid",
        "GET /api/vinculos",
        "GET /api/yo-maquina",
        "PATCH /api/tareas/:id/vinculos/:vid",
        "POST /api/tareas",
        "POST /api/tareas/:id/comentarios",
        "POST /api/tareas/:id/descartar",
        "POST /api/tareas/:id/mover",
        "POST /api/tareas/:id/pantallazos",
        "POST /api/tareas/:id/planificar",
        "POST /api/tareas/:id/vinculos",
        "POST /api/tareas/:id/vinculos/:vid/quitar",
        "POST /api/token",
        "PUT /api/tareas/:id/fechas",
        "PUT /api/tareas/:id/personas",
      ].sort(),
    );
  });

  it("/api/yo-maquina es de máquinas: una persona recibe 403 y sin credenciales, 401", async () => {
    expect((await a.banco.pedir("admin", "GET", "/api/yo-maquina")).statusCode).toBe(403);
    expect((await a.api(undefined, "GET", "/api/yo-maquina")).statusCode).toBe(401);
  });

  it("/api/yo-maquina dice quién es, sus alcances, cuándo caduca su secreto y las aplicaciones", async () => {
    const res = await a.api(editor.token, "GET", "/api/yo-maquina");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      clientId: "ia-editor",
      nombre: "Cliente ia-editor",
      alcances: ["leer", "actualizar"],
      secretoCaducaEn: new Date(new Date(AHORA).getTime() + 365 * 86_400_000).toISOString(),
      aplicaciones: [
        { clave: "alfa", nombre: "Aplicación Alfa", repositorio: "org-ejemplo/repo-alfa" },
        { clave: "beta", nombre: "Aplicación Beta", repositorio: "org-ejemplo/repo-beta" },
        { clave: "gamma", nombre: "Aplicación Gamma", repositorio: "org-ejemplo/repo-gamma" },
      ],
    });
    expect(res.body).not.toContain("argon2");
    expect(res.body).not.toContain(".invalid");
    const admin2 = (await a.api(admin.token, "GET", "/api/yo-maquina")).json();
    expect(admin2.secretoCaducaEn).toBe(
      new Date(new Date(AHORA).getTime() + 90 * 86_400_000).toISOString(),
    );
  });
});

describe("rutas sin enrutar y formas raras de escribirlas", () => {
  const rutas = [
    "/api/no-existe",
    "/api/me/",
    "/api//me",
    "/api/%6De",
    "/api/%2e%2e/me",
    "/api/tareas/../me",
    "/api/tareas/%2e%2e/%2e%2e/api/me",
    "/api/tareas%2F1",
    "/api/tareas/",
    "/API/me",
    "/API/tareas",
    "/%61pi/me",
    "/api/me?x=1",
    "/api/me#a",
    "/api/token/",
    "//api/me",
    "/api\\me",
    "/",
  ];

  it.each(rutas)("%s con un Bearer válido no abre nada", async (ruta) => {
    for (const metodo of ["GET", "POST"] as const) {
      const res = await a.api(admin.token, metodo, ruta, metodo === "POST" ? ALTA : undefined);
      expect([401, 404, 400], `${metodo} ${ruta}`).toContain(res.statusCode);
      expect(res.body).not.toContain("Persona Prueba");
      expect(res.body).not.toContain('"name"');
    }
  });

  it("la forma escrita con %61 es la misma ruta, así que pide las mismas credenciales", async () => {
    expect((await a.api(undefined, "GET", "/%61pi/tareas")).statusCode).toBe(401);
    expect((await a.api("basura", "GET", "/%61pi/tareas")).statusCode).toBe(401);
    expect((await a.api(admin.token, "GET", "/%61pi/tareas")).statusCode).toBe(200);
  });

  it.each(rutas)("%s sin credenciales no abre nada", async (ruta) => {
    const res = await a.api(undefined, "GET", ruta);
    expect([401, 404]).toContain(res.statusCode);
  });

  it("healthz sigue público, con o sin Bearer, y el token se pide aunque venga un Bearer", async () => {
    for (const token of [undefined, admin.token, "basura"]) {
      expect((await a.api(token, "GET", "/api/healthz")).statusCode).toBe(200);
    }
    const res = await a.banco.app.inject({
      method: "POST",
      url: "/api/token",
      headers: { authorization: "Bearer basura" },
      payload: { client_id: lector.id, client_secret: lector.secreto },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("origen de una escritura con Bearer", () => {
  it("un Bearer válido no se compara con el origen; uno no válido no abre nada", async () => {
    const c = await a.darDeAlta("ia-origen", ["administrar"]);
    const escribir = (token: string) =>
      a.banco.app.inject({
        method: "POST",
        url: "/api/tareas",
        headers: { authorization: `Bearer ${token}`, origin: "https://otro.invalid" },
        payload: {
          aplicacion: "alfa",
          titulo: "T",
          descripcion: "D",
          solicitantes: ["Persona Prueba01"],
        },
      });
    expect((await escribir(c.token)).statusCode).toBe(201);
    expect((await escribir("no-vale")).statusCode).toBe(401);
  });

  it("ninguna escritura sin cabeceras de navegador llega a su ruta con un Bearer ausente o no válido; solo el token", async () => {
    await atajos(a.banco).alta();
    const pase = await firmarPase(a.banco.claves, { adminGeneral: true });
    const antes = await foto(a.banco);
    const escrituras = rutasDelServidor(a.banco.app).filter((r) => !r.startsWith("GET "));
    expect(escrituras).toContain("POST /api/token");
    expect(escrituras.length).toBeGreaterThan(10);

    for (const ruta of escrituras.filter((r) => r !== "POST /api/token")) {
      const [metodo, patron] = ruta.split(" ") as ["POST" | "PUT", string];
      const pedir = async (headers: Record<string, string>) => {
        const url = patron.replace(/:\w+/g, "1");
        const res = await a.banco.app.inject({ method: metodo, url, headers, payload: ALTA });
        return [res.statusCode, res.json()];
      };
      expect(await pedir({}), `${ruta} sin nada`).toEqual([401, SIN_SESION]);
      expect(await pedir({ authorization: "Bearer no-vale" }), `${ruta} Bearer malo`).toEqual([
        401,
        SIN_SESION,
      ]);
      expect(await pedir({ [CABECERA_PASE]: pase }), `${ruta} con pase`).toEqual([
        403,
        { error: "Petición rechazada: viene de otro sitio." },
      ]);
    }
    expect(await foto(a.banco)).toBe(antes);

    // La exención es solo de ese método y esa ruta.
    for (const [method, url] of [
      ["PUT", "/api/token"],
      ["DELETE", "/api/token"],
      ["POST", "/api/token/"],
      ["POST", "/api/tokens"],
    ] as const) {
      const res = await a.banco.app.inject({ method, url, headers: { [CABECERA_PASE]: pase } });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});
