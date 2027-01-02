import { verify } from "@node-rs/argon2";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meSchema } from "../src/shared/auth.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import {
  conBd,
  crearApp,
  DESCONOCIDA,
  ELENA,
  fijarPermisos,
  IVAN,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  ponerPersona,
  quitarPermisos,
  sesionDe,
} from "./helpers.js";

// El coste de comprobación se mide contando las llamadas a Argon2.
vi.mock("@node-rs/argon2", async (original) => {
  const modulo = await original<typeof import("@node-rs/argon2")>();
  return { ...modulo, verify: vi.fn(modulo.verify) };
});

const CLAVES = [
  "expedientes",
  "contratos",
  "hps",
  "nc",
  "condor",
  "agedys-tec",
  "registros",
  "riesgos",
  "seguridad",
  "brass",
];
const EXPEDIENTES = 19;
const GENERICO = { error: "Correo o contraseña incorrectos." };
const SIN_SESION = { error: "Sesión no iniciada." };
const LECTURA = [
  "esusuarioadministrador",
  "esusuariocalidad",
  "esusuarioeconomia",
  "esusuariosecretaria",
  "esusuariotecnico",
] as const;

let app: FastifyInstance;
beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearApp();
});
afterEach(() => app.close());

const get = (headers: { cookie: string }, url: string) =>
  app.inject({ method: "GET", url, headers });
const meDe = async (correo: string) => (await get(await sesionDe(app, correo), "/api/me")).json();
const claves = (lista: { clave: string }[]) => lista.map((a) => a.clave);
const sesiones = () => conBd((db) => db.selectFrom("sesiones").select("id").execute());
const fallos = (correo: string) =>
  conBd((db) =>
    db
      .selectFrom("usuarios")
      .select("fallos_login")
      .where("email", "=", correo)
      .executeTakeFirstOrThrow(),
  );

describe("S3: regla de acceso a una aplicación", () => {
  const conAcceso = async (valores: Record<string, string | null> | null) => {
    await quitarPermisos(LUCIA);
    if (valores) await fijarPermisos(LUCIA, EXPEDIENTES, valores);
    const me = await meDe(LUCIA);
    expect(claves([...me.aplicaciones, ...me.otrasAplicaciones]).sort()).toEqual(
      [...CLAVES].sort(),
    );
    return claves(me.aplicaciones).includes("expedientes");
  };

  it.each(LECTURA)("%s activo da acceso", async (columna) => {
    expect(await conAcceso({ [columna]: "Sí" })).toBe(true);
  });

  it.each([
    ["no hay fila", null],
    [
      "todo «No»",
      Object.fromEntries(
        [...LECTURA, "esusuariosinacceso", "esusuariocalidadavisos"].map((c) => [c, "No"]),
      ),
    ],
    ["todo NULL", {}],
    ["solo SinAcceso", { esusuariosinacceso: "Sí" }],
    ["SinAcceso con otro indicador", { esusuariosinacceso: "Sí", esusuariotecnico: "Sí" }],
    [
      "SinAcceso con todos los demás",
      {
        esusuariosinacceso: "Sí",
        esusuarioadministrador: "Sí",
        esusuariocalidad: "Sí",
        esusuarioeconomia: "Sí",
        esusuariosecretaria: "Sí",
        esusuariotecnico: "Sí",
        esusuariocalidadavisos: "Sí",
      },
    ],
    ["solo CalidadAvisos", { esusuariocalidadavisos: "Sí" }],
    ["CalidadAvisos con SinAcceso", { esusuariocalidadavisos: "Sí", esusuariosinacceso: "Sí" }],
  ] as [string, Record<string, string | null> | null][])(
    "sin acceso: %s",
    async (_caso, valores) => {
      expect(await conAcceso(valores)).toBe(false);
    },
  );

  it("CalidadAvisos junto a otro indicador activo sí da acceso", async () => {
    expect(await conAcceso({ esusuariocalidadavisos: "Sí", esusuariotecnico: "Sí" })).toBe(true);
  });

  it("SinAcceso en «No» no quita el acceso, y los valores se comparan sin distinguir mayúsculas", async () => {
    expect(await conAcceso({ esusuariosinacceso: "No", esusuariotecnico: "SÍ" })).toBe(true);
  });

  it("no hay excepción para Expedientes: sin permisos reales no aparece como propia", async () => {
    await quitarPermisos(JORGE);
    const me = await meDe(JORGE);
    expect(me.aplicaciones).toEqual([]);
    expect(claves(me.otrasAplicaciones)).toContain("expedientes");
  });
});

describe("S2: solo cuentan los ids del fichero", () => {
  it("un id que no está en el fichero no se muestra ni se cuenta", async () => {
    const antes = await meDe(LUCIA);
    await fijarPermisos(LUCIA, 21, { esusuariotecnico: "Sí" });
    await fijarPermisos(LUCIA, 99, { esusuarioadministrador: "Sí" });
    const me = await meDe(LUCIA);
    expect(me.aplicaciones).toEqual(antes.aplicaciones);
    expect(me.otrasAplicaciones).toEqual(antes.otrasAplicaciones);
    const resumen = (await get(await sesionDe(app, LUCIA), "/api/resumen")).json();
    expect(claves(resumen.aplicaciones)).toEqual(claves(antes.aplicaciones));
  });

  it.each([
    ["solo ECO", 2, 3],
    ["solo TEC", 3, 2],
  ])("AGEDYS es una sola aplicación y se ofrece con %s, no con el id 21", async (_, con, sin) => {
    await quitarPermisos(LUCIA);
    await fijarPermisos(LUCIA, 21, { esusuariotecnico: "Sí" });
    const antes = await meDe(LUCIA);
    expect(antes.aplicaciones).toEqual([]);
    expect(
      antes.otrasAplicaciones.filter((a: { nombre: string }) => /agedys/i.test(a.nombre)),
    ).toEqual([
      {
        clave: "agedys-tec",
        nombre: "AGEDYS",
        descripcion: "Gestión técnica y económica de programas",
      },
    ]);
    await fijarPermisos(LUCIA, con, { esusuariotecnico: "Sí" });
    await fijarPermisos(LUCIA, sin, { esusuariosinacceso: "Sí" });
    const me = await meDe(LUCIA);
    expect(me.aplicaciones).toMatchObject([
      { clave: "agedys-tec", nombre: "AGEDYS", permisos: { EsUsuarioTecnico: true } },
    ]);
    expect(claves(me.otrasAplicaciones)).not.toContain("agedys-eco");
  });

  it("HPS es una sola aplicación, y el permiso de Solicitudes HPS no la abre", async () => {
    await quitarPermisos(LUCIA);
    await fijarPermisos(LUCIA, 22, { esusuariocalidad: "Sí" });
    const sin = await meDe(LUCIA);
    expect(sin.aplicaciones).toEqual([]);
    expect(sin.otrasAplicaciones.filter((a: { nombre: string }) => /hps/i.test(a.nombre))).toEqual([
      { clave: "hps", nombre: "HPS", descripcion: "Habilitaciones de seguridad y sus solicitudes" },
    ]);
    await fijarPermisos(LUCIA, 17, { esusuariocalidad: "Sí" });
    expect(claves((await meDe(LUCIA)).aplicaciones)).toEqual(["hps"]);
  });

  it("AGEDYS sigue en el menú aunque falte la fila de una de las dos", async () => {
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = 3`.execute(db),
    );
    expect(claves((await meDe(MARTA)).aplicaciones)).toContain("agedys-tec");
  });
});

describe("una aplicación del fichero sin fila en tbaplicaciones", () => {
  it("no se ofrece a nadie, tampoco a la administradora general, y las demás siguen", async () => {
    // LUCIA tiene permiso en Expedientes (19) y no en Contratos (18).
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (18, 19)`.execute(db),
    );
    const quedan = CLAVES.filter((c) => c !== "expedientes" && c !== "contratos");
    const admin = await meDe(MARTA);
    expect(claves(admin.aplicaciones)).toEqual(quedan);
    expect(admin.otrasAplicaciones).toEqual([]);
    const persona = await meDe(LUCIA);
    expect(claves(persona.aplicaciones)).toContain("nc");
    expect(claves([...persona.aplicaciones, ...persona.otrasAplicaciones]).sort()).toEqual(
      [...quedan].sort(),
    );
  });
});

describe("S4: administrador general", () => {
  it("lo es quien tiene esadministrador «Sí» (sin distinguir mayúsculas) y ve todas las aplicaciones", async () => {
    await ponerPersona(JORGE, { esadministrador: "sí" });
    const me = await meDe(JORGE);
    expect(me.esAdmin).toBe(true);
    expect(claves(me.aplicaciones)).toEqual(CLAVES);
    expect(me.otrasAplicaciones).toEqual([]);
    const porClave = Object.fromEntries(
      me.aplicaciones.map((a: { clave: string; permisos: unknown }) => [a.clave, a.permisos]),
    );
    expect(porClave.expedientes).toEqual({ ...NINGUN_PERMISO, EsUsuarioTecnico: true });
    expect(porClave.seguridad).toEqual(NINGUN_PERMISO);
    expect(porClave.brass).toEqual(NINGUN_PERMISO);
  });

  it.each(["No", null, "Si", ""])("esadministrador %j no es administrador", async (valor) => {
    await ponerPersona(LUCIA, { esadministrador: valor });
    expect((await meDe(LUCIA)).esAdmin).toBe(false);
  });

  it("la columna es_admin de la web ya no cuenta", async () => {
    await conBd((db) =>
      sql`UPDATE lanzadera.usuarios SET es_admin = true WHERE email = ${LUCIA}`.execute(db),
    );
    const headers = await sesionDe(app, LUCIA);
    expect((await get(headers, "/api/me")).json().esAdmin).toBe(false);
    expect((await get(headers, "/api/personas")).statusCode).toBe(403);
  });

  it("se lee en cada petición, con la misma sesión", async () => {
    const headers = await sesionDe(app, LUCIA);
    expect((await get(headers, "/api/personas")).statusCode).toBe(403);
    await ponerPersona(LUCIA, { esadministrador: "Sí" });
    expect((await get(headers, "/api/personas")).statusCode).toBe(200);
    expect((await get(headers, "/api/me")).json().esAdmin).toBe(true);
    await ponerPersona(LUCIA, { esadministrador: "No" });
    expect((await get(headers, "/api/personas")).statusCode).toBe(403);
  });

  it("/api/personas marca como administradoras a quienes lo son en el legacy", async () => {
    await ponerPersona(ELENA, { esadministrador: "Sí" });
    await ponerPersona(IVAN, { esadministrador: "No" });
    const personas = (await get(await sesionDe(app, MARTA), "/api/personas")).json().personas as {
      email: string;
      esAdmin: boolean;
    }[];
    const por = Object.fromEntries(personas.map((p) => [p.email, p.esAdmin]));
    expect(por[ELENA]).toBe(true);
    expect(por[IVAN]).toBe(false);
    expect(por[MARTA]).toBe(true);
  });
});

describe("S5: entrar en la Lanzadera", () => {
  const duplicar = (correo: string, activado: number) =>
    conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, activado, esadministrador)
        VALUES (${correo}, ${activado}, 'Sí')`.execute(db),
    );

  it("con dos filas que solo cambian en mayúsculas no entra, sea cual sea la activa", async () => {
    await duplicar(LUCIA.toUpperCase(), 0);
    try {
      expect((await login(app, LUCIA)).statusCode).toBe(401);
      await ponerPersona(LUCIA.toUpperCase(), { activado: -1 });
      expect((await login(app, LUCIA)).statusCode).toBe(401);
    } finally {
      await conBd((db) =>
        sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${LUCIA.toUpperCase()}`.execute(db),
      );
    }
  });

  it("los espacios alrededor del correo del legacy no impiden entrar", async () => {
    await ponerPersona(LUCIA, { correousuario: ` ${LUCIA} ` });
    try {
      expect((await meDe(LUCIA)).aplicaciones).toHaveLength(7);
    } finally {
      await ponerPersona(` ${LUCIA} `, { correousuario: LUCIA });
    }
  });

  it.each([
    ["no está activada", { activado: 0 }],
    ["tiene fecha de baja", { fechabaja: new Date("2026-01-01T00:00:00Z") }],
    ["tiene fecha de bloqueo", { fechabloqueo: new Date("2026-01-01T00:00:00Z") }],
  ] as [string, Record<string, number | Date>][])(
    "no entra quien %s: mismo 401, sin sesión, sin tocar el contador y con el mismo coste",
    async (_caso, cambio) => {
      await ponerPersona(LUCIA, cambio);
      const antesSesiones = await sesiones();
      vi.mocked(verify).mockClear();
      const res = await login(app, LUCIA);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(GENERICO);
      expect(res.cookies).toHaveLength(0);
      expect(vi.mocked(verify)).toHaveBeenCalledTimes(1);
      expect(await sesiones()).toEqual(antesSesiones);
      expect((await fallos(LUCIA)).fallos_login).toBe(0);

      // Idéntico a una contraseña incorrecta de una persona activa y a un correo desconocido.
      vi.mocked(verify).mockClear();
      const mala = await login(app, JORGE, "incorrecta");
      expect({ status: mala.statusCode, cuerpo: mala.json() }).toEqual({
        status: 401,
        cuerpo: GENERICO,
      });
      expect(vi.mocked(verify)).toHaveBeenCalledTimes(1);
      vi.mocked(verify).mockClear();
      await login(app, DESCONOCIDA);
      expect(vi.mocked(verify)).toHaveBeenCalledTimes(1);
    },
  );

  it("no entra quien no tiene fila en el legacy, con el mismo 401", async () => {
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
    vi.mocked(verify).mockClear();
    const res = await login(app, LUCIA);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(GENERICO);
    expect(vi.mocked(verify)).toHaveBeenCalledTimes(1);
    expect((await sesiones()).length).toBe(0);
    expect((await fallos(LUCIA)).fallos_login).toBe(0);
  });

  it("toda persona activa entra, tenga los permisos que tenga, y el correo se compara con lower()", async () => {
    await quitarPermisos(LUCIA);
    expect((await login(app, LUCIA)).statusCode).toBe(204);
    await ponerPersona(JORGE, { correousuario: JORGE.toUpperCase() });
    try {
      await fijarPermisos(JORGE.toUpperCase(), EXPEDIENTES, { esusuariosinacceso: "Sí" });
      const me = await meDe(JORGE);
      // Sus filas llevan el correo en mayúsculas: se encuentran igualmente y SinAcceso quita Expedientes.
      expect(claves(me.aplicaciones)).toEqual(["condor", "registros"]);
      expect(claves(me.otrasAplicaciones)).toContain("expedientes");
    } finally {
      await ponerPersona(JORGE.toUpperCase(), { correousuario: JORGE });
    }
  });

  it("una persona sin ningún permiso entra y ve todas las aplicaciones como sin acceso", async () => {
    await quitarPermisos(LUCIA);
    const me = await meDe(LUCIA);
    expect(me.aplicaciones).toEqual([]);
    expect(claves(me.otrasAplicaciones)).toEqual(CLAVES);
  });

  it.each([
    ["activado", { activado: 0 }],
    ["fechabaja", { fechabaja: new Date("2026-01-01T00:00:00Z") }],
    ["fechabloqueo", { fechabloqueo: new Date("2026-01-01T00:00:00Z") }],
  ] as [string, Record<string, number | Date>][])(
    "una sesión abierta deja de valer en la siguiente petición (%s), con la respuesta de «sin sesión»",
    async (_campo, cambio) => {
      const headers = await sesionDe(app, LUCIA);
      const otra = await sesionDe(app, LUCIA);
      const activa = await sesionDe(app, MARTA);
      const ajenas = await conBd((db) =>
        db
          .selectFrom("sesiones as s")
          .innerJoin("usuarios as u", "u.id", "s.usuario_id")
          .select("s.id")
          .where("u.email", "!=", LUCIA)
          .execute(),
      );
      expect((await get(headers, "/api/me")).statusCode).toBe(200);
      await ponerPersona(LUCIA, cambio);
      const sin = await app.inject({ method: "GET", url: "/api/me" });
      for (const url of ["/api/me", "/api/resumen"]) {
        const res = await get(headers, url);
        expect(res.statusCode).toBe(401);
        expect(res.json()).toEqual(SIN_SESION);
        expect(res.json()).toEqual(sin.json());
      }
      expect(await sesiones()).toEqual(ajenas);
      await ponerPersona(LUCIA, { activado: -1, fechabaja: null, fechabloqueo: null });
      expect((await get(headers, "/api/me")).statusCode).toBe(401);
      expect((await get(otra, "/api/me")).statusCode).toBe(401);
      expect((await get(activa, "/api/me")).statusCode).toBe(200);
    },
  );
});

describe("S6: /api/me", () => {
  it("las aplicaciones llevan los siete permisos y ya no hay perfil", async () => {
    const me = await meDe(LUCIA);
    expect(() => meSchema.parse(me)).not.toThrow();
    expect(me.aplicaciones[0]).toEqual({
      clave: "expedientes",
      nombre: "Expedientes",
      descripcion: expect.any(String),
      permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true },
      url: null,
    });
    for (const a of me.aplicaciones) expect(a).not.toHaveProperty("perfil");
    for (const a of me.otrasAplicaciones) expect(a).not.toHaveProperty("permisos");
  });

  /** Marta ve como Jorge; devuelve su cabecera y el id de Jorge. */
  async function verComoJorge() {
    const headers = await sesionDe(app, MARTA);
    const sujetoId = (
      await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", JORGE).executeTakeFirstOrThrow(),
      )
    ).id;
    const iniciar = () =>
      app.inject({
        method: "POST",
        url: "/api/suplantacion",
        headers,
        payload: { sujetoId, motivo: "Comprobar el menú de otra persona", minutos: 15 },
      });
    return { headers, iniciar };
  }
  const ultima = () =>
    conBd((db) =>
      db
        .selectFrom("suplantaciones")
        .select(["fin_real", "finalizada_por"])
        .orderBy("id", "desc")
        .limit(1)
        .executeTakeFirst(),
    );

  it("si dan de baja a la persona vista, la suplantación se revoca en la siguiente petición", async () => {
    const { headers, iniciar } = await verComoJorge();
    expect((await iniciar()).statusCode).toBe(201);
    await ponerPersona(JORGE, { activado: 0 });
    const me = (await get(headers, "/api/me")).json();
    expect(me.suplantacion).toBeNull();
    expect(me.esAdmin).toBe(true);
    expect(await ultima()).toMatchObject({ finalizada_por: "revocada" });
  });

  it("si dan de baja a quien suplanta, pierde la sesión y la suplantación queda revocada", async () => {
    const { headers, iniciar } = await verComoJorge();
    expect((await iniciar()).statusCode).toBe(201);
    await ponerPersona(MARTA, { activado: 0 });
    expect((await get(headers, "/api/me")).statusCode).toBe(401);
    expect(await ultima()).toMatchObject({ finalizada_por: "revocada" });
    expect(await sesiones()).toEqual([]);
  });

  it("no se puede ver como una persona de baja", async () => {
    const { iniciar } = await verComoJorge();
    const antes = await ultima();
    await ponerPersona(JORGE, { fechabaja: new Date("2026-01-01T00:00:00Z") });
    const res = await iniciar();
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Esa persona no está activa." });
    expect(await ultima()).toEqual(antes);
  });

  it("bajo suplantación todo es de la persona vista, administradora incluida", async () => {
    const headers = await sesionDe(app, MARTA);
    const sujetoId = (
      await conBd((db) =>
        db.selectFrom("usuarios").select("id").where("email", "=", JORGE).executeTakeFirstOrThrow(),
      )
    ).id;
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId, motivo: "Comprobar el menú de otra persona", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const me = (await get(headers, "/api/me")).json();
    expect(me.esAdmin).toBe(false);
    expect(claves(me.aplicaciones)).toEqual(["expedientes", "condor", "registros"]);
    expect(me.suplantacion).not.toBeNull();
    const resumen = (await get(headers, "/api/resumen")).json();
    expect(claves(resumen.aplicaciones)).toEqual(["expedientes", "condor", "registros"]);
  });

  it("el resumen sigue la misma regla de acceso que el menú", async () => {
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuariotecnico: "Sí", esusuariosinacceso: "Sí" });
    const resumen = (await get(await sesionDe(app, LUCIA), "/api/resumen")).json();
    expect(claves(resumen.aplicaciones)).not.toContain("expedientes");
  });
});
