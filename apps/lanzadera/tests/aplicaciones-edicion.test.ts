import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import {
  type DatosAplicacion,
  EFECTOS_APLICACION,
  NOMBRES_PROTEGIDOS,
} from "../src/shared/aplicaciones.js";
import {
  conBd,
  crearApp,
  injectSinOrigen,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  sesionDe,
} from "./helpers.js";
import { crearAppConTokens } from "./tokens-ayudas.js";

const ID = 9301;
const OTRA = 9302;
const PASS = "valor-inventado";
const DATOS: DatosAplicacion = {
  nombre: "Aplicación Uno",
  nombreCorto: "Uno",
  ejecutable: "uno.accde",
  archivoDatos: "uno_datos.accdb",
  carpeta: "Carpeta Uno",
  carpetaTemporal: "Temporal Uno",
  carpetaDocumentacion: null,
  directorioIconos: "iconos",
  directorioRecursos: "recursos",
  iconoArbol: "arbol.ico",
  icono: "uno.ico",
  iconoLanzadera: "uno.bmp",
  enPruebas: false,
  enOficina: false,
  conIconoEnLanzadera: true,
};

const vaciar = () => conBd((db) => sql`DELETE FROM lanzadera_legacy.tbaplicaciones`.execute(db));
const insertar = (id: number, nombre: string, nombreCorto: string, db?: Kysely<Database>) => {
  const orden = sql`INSERT INTO lanzadera_legacy.tbaplicaciones
    (idaplicacion, nombreaplicacion, nombrecorto, nombreejecutable, nombrearchivodatos, nombrecarpeta,
     nombrecarpetatemporal, nombredirectorioiconos, nombredirectoriorecursos, nombreiconoparaarbol, nombreicono,
     nombreiconolanzadera, enpruebas, ejecucionenoficina, coniconoenlanzadera, tituloaplicacion, comando, pass)
    VALUES (${id}, ${nombre}, ${nombreCorto}, 'uno.accde', 'uno_datos.accdb', 'Carpeta Uno', 'Temporal Uno',
     'iconos', 'recursos', 'arbol.ico', 'uno.ico', 'uno.bmp', 'No', 'No', 'Sí', 'Título', 'orden', ${PASS})`;
  return db ? orden.execute(db) : conBd((bd) => orden.execute(bd));
};
const auditoria = () =>
  conBd((db) => db.selectFrom("auditoria_aplicaciones").selectAll().orderBy("id").execute());
/** La tabla entera, también lo que no se edita, y su auditoría. */
const foto = async () => ({
  filas: await conBd(
    async (db) =>
      (
        await sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbaplicaciones
          ORDER BY idaplicacion`.execute(db)
      ).rows,
  ),
  auditoria: await auditoria(),
});

let app: FastifyInstance;
let cookie: string;
beforeEach(async () => {
  await limpiarSuplantaciones();
  await vaciar();
  app = await crearApp();
  await vaciar();
  await insertar(ID, "Aplicación Uno", "Uno");
  cookie = (await sesionDe(app, MARTA)).cookie;
});
afterEach(async () => {
  await app.close();
  await vaciar();
});

const enviar = (
  cambios: Record<string, unknown>,
  { id = ID as number | string, anterior = DATOS, headers = { cookie } as object } = {},
) =>
  app.inject({
    method: "PUT",
    url: `/api/admin/aplicaciones/${id}`,
    headers: { ...headers },
    payload: { anterior, nuevo: { ...anterior, ...cambios } },
  });
/** El cambio se rechaza con ese cuerpo y ni la tabla ni la auditoría cambian. */
const rechazado = async (
  peticion: () => ReturnType<typeof enviar>,
  estado: number,
  cuerpo = {},
) => {
  const antes = await foto();
  const res = await peticion();
  expect(res.statusCode, res.body).toBe(estado);
  expect(res.json()).toMatchObject(cuerpo);
  expect(res.body).not.toContain(PASS);
  expect(await foto()).toEqual(antes);
};

describe("guardar la ficha de una aplicación", () => {
  it("guarda lo cambiado, recortado, y anota solo esas columnas con su valor anterior y el nuevo", async () => {
    const { filas } = await foto();
    const previas = (await auditoria()).length;
    const res = await enviar({
      nombre: "  Aplicación Dos ",
      carpetaDocumentacion: "Documentos",
      enOficina: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      datos: {
        ...DATOS,
        nombre: "Aplicación Dos",
        carpetaDocumentacion: "Documentos",
        enOficina: true,
      },
    });
    const despues = await foto();
    // Lo demás de la fila, también la contraseña, queda como estaba.
    expect(despues.filas).toEqual([
      {
        ...filas[0],
        nombreaplicacion: "Aplicación Dos",
        nombrecarpetadocumentacion: "Documentos",
        ejecucionenoficina: "Sí",
      },
    ]);
    expect(despues.auditoria.slice(previas)).toEqual([
      {
        id: expect.anything(),
        momento: expect.any(Date),
        actor_id: expect.any(Number),
        accion: "aplicacion_datos_cambiados",
        idaplicacion: ID,
        detalle: {
          nombreaplicacion: { anterior: "Aplicación Uno", nuevo: "Aplicación Dos" },
          nombrecarpetadocumentacion: { anterior: null, nuevo: "Documentos" },
          ejecucionenoficina: { anterior: "No", nuevo: "Sí" },
        },
      },
    ]);
  });

  it("sin cambios responde 200 y no escribe ni anota", () =>
    rechazado(() => enviar({ nombre: " Aplicación Uno " }), 200, { datos: DATOS }));

  it("si la fila ha cambiado desde que se mostró, 409 con lo de ahora", () =>
    rechazado(
      () => enviar({ icono: "dos.ico" }, { anterior: { ...DATOS, carpeta: "Otra" } }),
      409,
      { actual: DATOS, error: expect.stringContaining("han cambiado") },
    ));

  it.each([
    [{ nombre: " " }, { nombre: "«Nombre» es obligatorio." }],
    [{ iconoArbol: null }, { iconoArbol: "«Icono para el árbol» es obligatorio." }],
    [{ enPruebas: null }, { enPruebas: "Elija «Sí» o «No» en «En pruebas»." }],
    [
      { carpeta: "x".repeat(256), carpetaDocumentacion: "a\nb" },
      {
        carpeta: "«Carpeta» admite hasta 255 caracteres, sin caracteres de control.",
        carpetaDocumentacion:
          "«Carpeta de documentación» admite hasta 255 caracteres, sin caracteres de control.",
      },
    ],
  ])("un dato que no vale (caso %#) da 400 con el mensaje de su campo", (cambios, campos) =>
    rechazado(() => enviar(cambios), 400, { campos }),
  );

  it("admite 255 caracteres", async () => {
    expect((await enviar({ carpeta: "x".repeat(255) })).statusCode).toBe(200);
  });

  it("un cuerpo con otros datos, como la contraseña, o un identificador que no vale se rechazan", async () => {
    await rechazado(() => enviar({ pass: "otra" }), 400, { error: "Los datos no son válidos." });
    await rechazado(() => enviar({ enOficina: "Quizá" }), 400);
    await rechazado(() => enviar({}, { id: "0" }), 400, { error: "Identificador no válido." });
    await rechazado(() => enviar({}, { id: OTRA }), 404, { error: "La aplicación no existe." });
  });

  it("el nombre y el nombre corto no se repiten, sin distinguir mayúsculas", async () => {
    await insertar(OTRA, "Aplicación Dos", "Dos");
    await rechazado(() => enviar({ nombre: "APLICACIÓN DOS", nombreCorto: "dos" }), 409, {
      campos: {
        nombre: "Ya hay otra aplicación con ese nombre.",
        nombreCorto: "Ya hay otra aplicación con ese nombre corto.",
      },
    });
  });

  /** Otra conexión hace algo en una transacción y la termina cuando `despues` acaba. */
  const mientras = async (
    hacer: (trx: Kysely<Database>) => Promise<unknown>,
    despues: () => Promise<void>,
  ) => {
    const db = createDb(loadDatabaseUrl());
    try {
      await db.transaction().execute(async (trx) => {
        await hacer(trx);
        await despues();
      });
    } finally {
      await db.destroy();
    }
  };

  it("si otra conexión guarda ese nombre a la vez, 409 y no se cambia nada", async () => {
    let respuesta: ReturnType<typeof enviar> | undefined;
    await mientras(
      (trx) => insertar(OTRA, "Aplicación Dos", "Dos", trx),
      async () => {
        respuesta = enviar({ nombre: "Aplicación Dos" });
        respuesta.then(
          () => {},
          () => {},
        );
        const esperando = () =>
          conBd(async (db) => {
            const { rows } = await sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db);
            return rows.length;
          });
        await expect.poll(esperando, { timeout: 4000 }).toBe(1);
      },
    );
    const res = await respuesta;
    expect(res?.statusCode, res?.body).toBe(409);
    expect(res?.json()).toEqual({
      error: "Ya hay otra aplicación con ese nombre o ese nombre corto.",
    });
    expect((await foto()).filas[0]).toMatchObject({ nombreaplicacion: "Aplicación Uno" });
  });

  it("si otra conexión retiene la fila, 503 sin escribir", () =>
    mientras(
      (trx) =>
        sql`SELECT 1 FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${ID} FOR UPDATE`.execute(
          trx,
        ),
      () =>
        rechazado(() => enviar({ icono: "dos.ico" }), 503, {
          error: expect.stringContaining("ocupada"),
        }),
    ));

  it("si no se puede anotar, no se cambia nada", async () => {
    const renombrar = (de: string, a: string) =>
      conBd((db) => sql`ALTER TABLE lanzadera.${sql.ref(de)} RENAME TO ${sql.ref(a)}`.execute(db));
    const antes = await foto();
    await renombrar("auditoria_aplicaciones", "apartada");
    try {
      expect((await enviar({ icono: "dos.ico" })).statusCode).toBe(500);
    } finally {
      await renombrar("apartada", "auditoria_aplicaciones");
    }
    expect(await foto()).toEqual(antes);
  });

  it("lo anotado no se puede modificar, borrar ni vaciar", async () => {
    expect((await enviar({ icono: "dos.ico" })).statusCode).toBe(200);
    const antes = await auditoria();
    for (const orden of [
      "UPDATE lanzadera.auditoria_aplicaciones SET accion = 'otra'",
      "DELETE FROM lanzadera.auditoria_aplicaciones",
      "TRUNCATE lanzadera.auditoria_aplicaciones",
    ]) {
      await expect(conBd((db) => sql.raw(orden).execute(db))).rejects.toThrow(
        "solo admite inserciones",
      );
    }
    expect(await auditoria()).toEqual(antes);
  });
});

describe("las cuatro que el Access busca por su nombre exacto", () => {
  it("son esas cuatro, con los identificadores del catálogo", () => {
    expect([...NOMBRES_PROTEGIDOS.values()]).toEqual([
      "Lanzadera",
      "EXPEDIENTES",
      "CONDOR",
      "No Conformidades Prueba",
    ]);
    for (const clave of ["expedientes", "condor"]) {
      const id = APLICACIONES_LEGACY.find((a) => a.clave === clave)?.idaplicacion ?? 0;
      expect(NOMBRES_PROTEGIDOS.get(id)?.toLowerCase()).toBe(clave);
    }
  });

  it.each([...NOMBRES_PROTEGIDOS])(
    "%i, «%s»: su nombre no se cambia y lo demás sí",
    async (id, nombre) => {
      // Por el identificador, aunque el nombre guardado sea otro; y por el nombre guardado, aunque el identificador lo sea.
      for (const [fila, guardado] of [
        [id, nombre],
        [id, "Guardada con otro nombre"],
        [OTRA, nombre.toUpperCase()],
      ] as const) {
        await conBd((db) =>
          sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion <> ${ID}`.execute(db),
        );
        await insertar(fila, guardado, "Protegida");
        const anterior = { ...DATOS, nombre: guardado, nombreCorto: "Protegida" };
        const motivo = `El nombre de «${nombre}» no se puede cambiar: la Lanzadera de Access busca esta aplicación por su nombre exacto y, con otro, dejaría de reconocerla.`;
        await rechazado(
          () => enviar({ nombre: "Nombre nuevo", icono: "dos.ico" }, { id: fila, anterior }),
          409,
          { error: motivo, campos: { nombre: motivo } },
        );
        const demas = await enviar(
          { nombreCorto: "Protegida 2", icono: "dos.ico" },
          { id: fila, anterior },
        );
        expect(demas.statusCode, demas.body).toBe(200);
      }
    },
  );

  it.each([...NOMBRES_PROTEGIDOS.values()])(
    "«%s» no se pone a otra aplicación, aunque falte la fila que lo lleva",
    (nombre) =>
      rechazado(() => enviar({ nombre: ` ${nombre.toLowerCase()} ` }), 409, {
        campos: {
          nombre: `El nombre «${nombre}» está reservado: la Lanzadera de Access reconoce por él a otra aplicación.`,
        },
      }),
  );
});

it("piden confirmación, con su efecto escrito, los datos que rompen o cambian algo en Access", () => {
  const de = (tipo: string) =>
    Object.entries(EFECTOS_APLICACION)
      .filter(([, e]) => e.tipo === tipo && e.efecto.length > 0)
      .map(([campo]) => campo);
  expect(de("cambia")).toEqual(["carpetaTemporal"]);
  expect(de("rompe")).toEqual([
    "nombre",
    "ejecutable",
    "archivoDatos",
    "carpeta",
    "icono",
    "iconoLanzadera",
    "enOficina",
    "conIconoEnLanzadera",
  ]);
});

describe("quién puede modificarla", () => {
  it("sin sesión, 401; sin ser administradora global, 403", async () => {
    await rechazado(() => enviar({ icono: "dos.ico" }, { headers: {} }), 401);
    const lucia = await sesionDe(app, LUCIA);
    await rechazado(() => enviar({ icono: "dos.ico" }, { headers: lucia }), 403, {
      error: "Solo las personas administradoras pueden hacer esto.",
    });
  });

  it("nunca en «Ver como» ni en «Actuar como»", async () => {
    const { id: sujetoId } = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    for (const [url, payload, extra, motivo] of [
      ["/api/suplantacion", { sujetoId, motivo: "Comprobar la ficha", minutos: 15 }, {}, ""],
      // Tampoco con la confirmación que se pide al actuar.
      [
        "/api/suplantacion/actuar",
        { motivo: "Reproducir el error con su perfil" },
        { "x-confirmar-actuar": "1" },
        "No se pueden modificar las aplicaciones",
      ],
    ] as const) {
      const res = await app.inject({ method: "POST", url, headers: { cookie }, payload });
      expect(res.statusCode, res.body).toBeLessThan(300);
      await rechazado(() => enviar({ icono: "dos.ico" }, { headers: { cookie, ...extra } }), 403, {
        error: expect.stringContaining(motivo),
      });
    }
  });

  it("nunca con un token", async () => {
    await app.close();
    app = await crearAppConTokens([MARTA]);
    await rechazado(
      () =>
        injectSinOrigen(app, {
          method: "PUT",
          url: `/api/admin/aplicaciones/${ID}`,
          headers: { authorization: `Bearer dys_${"x".repeat(43)}` },
          payload: { anterior: DATOS, nuevo: { ...DATOS, icono: "dos.ico" } },
        }),
      403,
      { codigo: "token_no_admitido" },
    );
  });
});
