import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import {
  conBd,
  crearApp,
  fijarPermisos,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

const ID_EXPEDIENTES =
  APLICACIONES_LEGACY.find((a) => a.clave === "expedientes")?.idaplicacion ?? 0;
const NO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };
const SUPLANTANDO = {
  error: "No se pueden consultar las aplicaciones mientras se ve o se actúa como otra persona.",
};
/** La contraseña de la aplicación, inventada: no debe aparecer en ninguna respuesta ni en ningún registro. */
const SECRETO = `secreto-${randomBytes(6).toString("hex")}`;
const CLAVES_LISTA = ["id", "nombre", "nombreCorto", "titulo"];
const CLAVES_FICHA = [
  "archivoDatos",
  "carpeta",
  "carpetaDocumentacion",
  "carpetaTemporal",
  "comando",
  "conIconoEnLanzadera",
  "directorioAyuda",
  "directorioIconos",
  "directorioRecursos",
  "ejecutable",
  "enOficina",
  "enPruebas",
  "funcionPublicacion",
  "icono",
  "iconoArbol",
  "iconoLanzadera",
  "id",
  "nombre",
  "nombreCorto",
  "titulo",
  "urlDirectorioIconos",
];

// Ids propios, lejos de los del catálogo; se retiran al terminar cada prueba.
const BASE = 9200 + Math.floor(Math.random() * 500);
const COMPLETA = BASE;
const VACIA = BASE + 1;
const PROPIOS = [COMPLETA, VACIA, BASE + 2, BASE + 3, BASE + 4, BASE + 5];

let app: FastifyInstance;
beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearApp();
  await ponerPersona(MARTA, { usuariored: "uprueba01" });
});
afterEach(async () => {
  await conBd((db) =>
    sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (${sql.join(PROPIOS)})`.execute(
      db,
    ),
  );
  await app.close();
});

const insertar = (id: number, nombre: string, corto: string, titulo: string | null = null) =>
  conBd((db) =>
    sql`INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, tituloaplicacion, pass)
      VALUES (${id}, ${nombre}, ${corto}, ${titulo}, ${SECRETO})`.execute(db),
  );
const insertarCompleta = () =>
  conBd((db) =>
    sql`INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos, pass,
       nombrecarpeta, nombrefuncionpublicacion, nombrecarpetatemporal, tituloaplicacion,
       nombreiconoparaarbol, nombreicono, nombreiconolanzadera, ejecucionenoficina,
       nombrecarpetadocumentacion, nombredirectorioiconos, nombredirectorioayuda,
       nombredirectoriorecursos, urldirectorioiconoaplicacion, enpruebas, coniconoenlanzadera, comando)
      VALUES (${COMPLETA}, 'Aplicación completa', 'Completa', 'completa.exe', 'completa.accdb', ${SECRETO},
        'carpeta/de/prueba', 'PublicarCompleta', 'carpeta/temporal', 'Título completo',
        'arbol.ico', 'icono.ico', 'lanzadera.ico', 'No',
        'carpeta/documentacion', 'carpeta/iconos', 'carpeta/ayuda',
        'carpeta/recursos', 'https://ejemplo.invalid/iconos', 'Sí', 'Sí', 'ejecutar --opcion')`.execute(
      db,
    ),
  );

const get = (url: string, cookie?: string) =>
  app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
const comoAdmin = async (url: string) => get(url, (await sesionDe(app, MARTA)).cookie);
const LISTA = "/api/admin/aplicaciones";
const FICHA = (id: number | string) => `/api/admin/aplicaciones/${id}`;

/** Todo lo que podría cambiar una lectura: tras ella, nada. */
const foto = () =>
  conBd(async (db) => ({
    aplicaciones: (
      await sql`SELECT idaplicacion, nombreaplicacion, nombrecorto, pass, comando
        FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`.execute(db)
    ).rows,
    auditoria: await db.selectFrom("auditoria").selectAll().orderBy("id").execute(),
    administracion: await db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .orderBy("id")
      .execute(),
  }));

describe("S1 · quién puede leer las aplicaciones", () => {
  it("sin sesión responde 401", async () => {
    await insertarCompleta();
    for (const url of [LISTA, FICHA(COMPLETA)]) {
      const res = await get(url);
      expect(res.statusCode, url).toBe(401);
      expect(res.body, url).not.toContain("completa");
    }
  });

  it("una persona que no es administradora, también si administra una aplicación, recibe 403 sin datos", async () => {
    await insertarCompleta();
    await fijarPermisos(LUCIA, ID_EXPEDIENTES, { esusuarioadministrador: "Sí" });
    await ponerPersona(LUCIA, { esadministrador: "No" });
    for (const quien of [JORGE, LUCIA]) {
      const { cookie } = await sesionDe(app, quien);
      for (const url of [LISTA, FICHA(COMPLETA)]) {
        const res = await get(url, cookie);
        expect(res.statusCode, `${quien} ${url}`).toBe(403);
        expect(res.json()).toEqual(NO_ADMIN);
      }
    }
  });

  it("durante «Ver como» y «Actuar como» responde 403 y no cambia nada", async () => {
    await insertarCompleta();
    const { cookie } = await sesionDe(app, MARTA);
    const sujetoId = await conBd(
      async (db) =>
        (
          await db
            .selectFrom("usuarios")
            .select("id")
            .where("email", "=", LUCIA)
            .executeTakeFirstOrThrow()
        ).id,
    );
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId, motivo: "Comprobar las aplicaciones", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const antes = await foto();
    for (const url of [LISTA, FICHA(COMPLETA)]) {
      const res = await get(url, cookie);
      expect(res.statusCode, `ver ${url}`).toBe(403);
      expect(res.json()).toEqual(SUPLANTANDO);
    }
    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir el error con su perfil" },
    });
    expect(actuar.statusCode).toBe(200);
    for (const url of [LISTA, FICHA(COMPLETA)]) {
      const res = await get(url, cookie);
      expect(res.statusCode, `actuar ${url}`).toBe(403);
      expect(res.json()).toEqual(SUPLANTANDO);
      expect(res.body).not.toContain("completa");
    }
    // La plataforma audita lo que se pide actuando como otra persona; los datos de las aplicaciones, no cambian.
    expect((await foto()).aplicaciones).toEqual(antes.aplicaciones);
  });
});

describe("S2 · lista y ficha", () => {
  it("la lista trae id, nombre, nombre corto y título, por nombre en orden español", async () => {
    await insertar(BASE + 2, "Zeta", "Zeta corta", "Título Zeta");
    await insertar(BASE + 3, "Árbol", "Arbol corta");
    await insertar(BASE + 4, "Ñandú", "Ñandú corta");
    await insertar(BASE + 5, "Nube", "Nube corta");
    await insertar(COMPLETA, "alfa", "Alfa corta");
    const res = await comoAdmin(LISTA);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const { aplicaciones } = res.json() as {
      aplicaciones: { id: number; nombre: string; nombreCorto: string; titulo: string | null }[];
    };
    for (const a of aplicaciones) expect(Object.keys(a).sort()).toEqual([...CLAVES_LISTA].sort());
    // Las del catálogo de la web también están.
    expect(aplicaciones.length).toBeGreaterThan(PROPIOS.length);
    // Sin distinguir mayúsculas ni acentos y con la eñe tras la ene.
    expect(aplicaciones.filter((a) => PROPIOS.includes(a.id)).map((a) => a.nombre)).toEqual([
      "alfa",
      "Árbol",
      "Nube",
      "Ñandú",
      "Zeta",
    ]);
    expect(aplicaciones.find((a) => a.id === BASE + 2)).toEqual({
      id: BASE + 2,
      nombre: "Zeta",
      nombreCorto: "Zeta corta",
      titulo: "Título Zeta",
    });
    expect(aplicaciones.find((a) => a.id === BASE + 3)?.titulo).toBeNull();
  });

  it("la ficha de una aplicación trae sus datos y deja a null lo que no tiene valor", async () => {
    await insertarCompleta();
    await insertar(VACIA, "Aplicación vacía", "Vacía");
    const res = await comoAdmin(FICHA(COMPLETA));
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      id: COMPLETA,
      nombre: "Aplicación completa",
      nombreCorto: "Completa",
      titulo: "Título completo",
      ejecutable: "completa.exe",
      archivoDatos: "completa.accdb",
      carpeta: "carpeta/de/prueba",
      carpetaTemporal: "carpeta/temporal",
      carpetaDocumentacion: "carpeta/documentacion",
      directorioIconos: "carpeta/iconos",
      directorioAyuda: "carpeta/ayuda",
      directorioRecursos: "carpeta/recursos",
      urlDirectorioIconos: "https://ejemplo.invalid/iconos",
      iconoArbol: "arbol.ico",
      icono: "icono.ico",
      iconoLanzadera: "lanzadera.ico",
      comando: "ejecutar --opcion",
      funcionPublicacion: "PublicarCompleta",
      enPruebas: true,
      enOficina: false,
      conIconoEnLanzadera: true,
    });
    const vacia = (await comoAdmin(FICHA(VACIA))).json();
    expect(Object.keys(vacia).sort()).toEqual([...CLAVES_FICHA].sort());
    expect(vacia).toMatchObject({
      id: VACIA,
      nombre: "Aplicación vacía",
      nombreCorto: "Vacía",
      titulo: null,
      ejecutable: null,
      comando: null,
      enPruebas: null,
      enOficina: null,
      conIconoEnLanzadera: null,
    });
  });

  it("un identificador desconocido da 404 y uno mal formado, 400, sin datos", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const desconocida = await get(FICHA(2_000_000_000), cookie);
    expect(desconocida.statusCode).toBe(404);
    expect(desconocida.json()).toEqual({ error: "La aplicación no existe." });
    for (const id of ["abc", "0", "-1", "1.5", "0x10", "1e3", "99999999999", "%20", "1%20"]) {
      const res = await get(FICHA(id), cookie);
      expect(res.statusCode, id).toBe(400);
      expect(res.json(), id).toEqual({ error: "Identificador no válido." });
    }
  });

  it("solo lee: tras pedir la lista y la ficha no ha cambiado nada, ni se anota nada", async () => {
    await insertarCompleta();
    const antes = await foto();
    expect((await comoAdmin(LISTA)).statusCode).toBe(200);
    expect((await comoAdmin(FICHA(COMPLETA))).statusCode).toBe(200);
    expect((await comoAdmin(FICHA(2_000_000_000))).statusCode).toBe(404);
    expect(await foto()).toEqual(antes);
  });
});

describe("S4 · la contraseña de la aplicación no sale", () => {
  it("ni en la lista ni en la ficha, ni su nombre, ni en el registro del servidor", async () => {
    const registro = registroEnMemoria();
    await app.close();
    app = await crearApp(undefined, undefined, undefined, undefined, undefined, registro.logger);
    await insertarCompleta();
    const lista = await comoAdmin(LISTA);
    const ficha = await comoAdmin(FICHA(COMPLETA));
    await comoAdmin(FICHA(2_000_000_000));
    for (const res of [lista, ficha]) {
      expect(res.statusCode).toBe(200);
      expect(res.body).not.toContain(SECRETO);
      expect(res.body).not.toMatch(/pass|contrase/i);
      expect(res.rawPayload.toString()).not.toContain(SECRETO);
    }
    expect(registro.lineas.join("\n")).not.toContain(SECRETO);
    // Tampoco las carpetas ni el comando: enseñan cómo está montado el servidor.
    for (const dato of ["carpeta/de/prueba", "carpeta/temporal", "ejecutar --opcion"])
      expect(registro.lineas.join("\n")).not.toContain(dato);
    expect(registro.lineas.length).toBeGreaterThan(0);
  });
});
