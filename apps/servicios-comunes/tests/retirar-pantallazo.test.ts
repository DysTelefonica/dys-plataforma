import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { actorDePersona } from "../src/server/reglas.js";
import { APLICACIONES } from "./ayudas.js";
import { type Abierto, abrirBanco, type Cliente } from "./maquinas-ayudas.js";
import { atajos, crearBaseDeDatos, JPEG, PNG, type Quien, vaciar } from "./tablero-ayudas.js";

const MOTIVO = "Se subió por error la captura de otra pantalla.";
const MOMENTO = "2026-12-16T09:30:00.000Z";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let t: ReturnType<typeof atajos>;
let todo: Cliente;
let lineas: string[];
let real: PuertoAlmacenAnexos;
const almacenFalla = { borrar: false };

/** El almacén de la prueba: el de carpeta, pero con un borrado que puede fallar. */
const almacen: PuertoAlmacenAnexos = {
  guardar: (clave, contenido, opciones) => real.guardar(clave, contenido, opciones),
  recibir: (clave, contenido, opciones) => real.recibir(clave, contenido, opciones),
  leer: (clave) => real.leer(clave),
  existe: (clave) => real.existe(clave),
  borrar: async (clave) => {
    if (almacenFalla.borrar) throw new ErrorAlmacenAnexos("error-escritura", "fallo simulado");
    return real.borrar(clave);
  },
};

async function abrir(opciones: Parameters<typeof abrirBanco>[1] = {}) {
  lineas = [];
  const sink = { write: (l: string) => void lineas.push(l) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    version: "test",
    level: "INFO",
    stdout: sink,
    stderr: sink,
  });
  a = await abrirBanco(bd, { logger, almacen, ...opciones });
  real = adaptadorAnexosFs(a.banco.raiz);
  t = atajos(a.banco);
}

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  almacenFalla.borrar = false;
  await abrir();
  todo = await a.darDeAlta("ia-todo", ["leer", "actualizar", "administrar"]);
});
afterEach(async () => {
  await a.cerrar();
});

/** Todo lo que cambia una retirada: las filas, el historial y los ficheros. */
const foto = async () =>
  JSON.stringify([
    ...(await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos", "pantallazos"].map(
        async (tabla) =>
          (
            await sql.raw(`SELECT * FROM desarrollo.${tabla} ORDER BY 1, 2`).execute(bd.db)
          ).rows,
      ),
    )),
    (await a.banco.ficheros()).sort(),
  ]);

const subir = async (id: number, cuerpo = PNG, tipo = "image/png") => {
  const res = await a.banco.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, cuerpo, {
    cabeceras: { "content-type": tipo },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as number;
};

const retirar = (
  id: number,
  pid: number | string,
  cuerpo: object = { motivo: MOTIVO },
  quien: Quien = "admin",
) => a.banco.pedir(quien, "POST", `/api/tareas/${id}/pantallazos/${pid}/retirar`, cuerpo);

const leer = (id: number, pid: number, quien: Quien = "alfa") =>
  a.banco.pedir(quien, "GET", `/api/tareas/${id}/pantallazos/${pid}`);

const auditoria = () =>
  lineas
    .map(
      (l) =>
        JSON.parse(l) as {
          event: { category: string; action: string };
          details?: Record<string, unknown>;
        },
    )
    .filter((e) => e.event.category === "audit");

const claveDe = async (pid: number) =>
  (
    await sql<{
      clave: string;
    }>`SELECT clave FROM desarrollo.pantallazos WHERE id = ${pid}`.execute(bd.db)
  ).rows[0]?.clave as string;

/** Una tarea de alfa en esa columna con dos pantallazos. */
async function conDos(columna: "backlog" | "desarrollo" | "prueba" | "aprobada" | "descartada") {
  let id: number;
  if (columna === "descartada") {
    id = await t.alta();
  } else {
    id = await t.en(columna === "aprobada" ? "prueba" : columna);
  }
  const uno = await subir(id);
  const dos = await subir(id, JPEG, "image/jpeg");
  if (columna === "aprobada") await t.ficha(id, { resultado: "aprobada", probado: "Probado." });
  if (columna === "descartada") {
    await a.banco.pedir("admin", "POST", `/api/tareas/${id}/descartar`, { motivo: "No procede." });
  }
  return { id, uno, dos };
}

describe("retirar un pantallazo", () => {
  it("la administradora general lo retira con su motivo: se marca, se cuenta aparte, queda en el historial y su fichero se borra", async () => {
    const { id, uno, dos } = await conDos("backlog");
    const clave = await claveDe(uno);
    expect(await real.existe(clave)).toBe(true);
    a.reloj.actual = new Date(MOMENTO);
    lineas.length = 0;

    const res = await retirar(id, uno);
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d.pantallazos).toMatchObject([
      { id: uno, retiradoEn: MOMENTO },
      { id: dos, retiradoEn: null },
    ]);
    expect(d.numPantallazos).toBe(1);
    expect(d.actualizadaEn).toBe(MOMENTO);
    expect(d.movimientos.at(-1)).toMatchObject({
      tipo: "retirar_pantallazo",
      autor: "Persona Prueba02",
      actor: null,
      ronda: null,
      de: null,
      a: null,
      texto: `Motivo: ${MOTIVO}`,
    });
    // Ni el nombre del fichero ni su clave salen en ninguna parte del detalle.
    expect(JSON.stringify(d)).not.toContain(clave);
    // El fichero se ha borrado de verdad; el otro sigue.
    expect(await real.existe(clave)).toBe(false);
    expect(await a.banco.ficheros()).toHaveLength(1);
    // La auditoría lleva solo identificadores y la ronda, nunca el motivo ni la clave del almacén.
    expect(auditoria().map((e) => e.event.action)).toEqual(["tarea.retirar_pantallazo"]);
    expect(auditoria()[0]?.details).toMatchObject({
      aplicacion: "alfa",
      pantallazo: uno,
      ronda: "propuesta",
    });
    expect(lineas.join("")).not.toContain(MOTIVO);
    expect(lineas.join("")).not.toContain(clave);
  });

  it("su dirección ya no lo sirve (404 sin tocar el almacén) y el otro sigue sirviéndose sin guardarse en el navegador", async () => {
    const { id, uno, dos } = await conDos("backlog");
    const antes = await leer(id, dos);
    expect(antes.statusCode).toBe(200);
    expect(antes.headers["cache-control"]).toBe("private, no-store");
    await retirar(id, uno);
    // Si el almacén se tocara, fallaría: la respuesta sale solo de la fila.
    const lecturas: string[] = [];
    const leerReal = real.leer;
    real.leer = async (clave) => {
      lecturas.push(clave);
      return leerReal(clave);
    };
    const res = await leer(id, uno, "admin");
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "El pantallazo se ha retirado." });
    expect(lecturas).toEqual([]);
    const otro = await leer(id, dos);
    expect(otro.statusCode).toBe(200);
    expect(otro.rawPayload.equals(JPEG)).toBe(true);
    expect(otro.headers["cache-control"]).toBe("private, no-store");
  });

  it.each([
    ["backlog", null, "de la propuesta"],
    ["desarrollo", null, "de la propuesta"],
    ["prueba", 1, "de la ronda 1"],
    ["aprobada", 1, "de la ronda 1"],
    ["descartada", null, "de la propuesta"],
  ] as const)("también en «%s» (ronda %j del historial)", async (columna, ronda, _donde) => {
    const { id, uno } = await conDos(columna);
    const res = await retirar(id, uno);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().columna).toBe(columna);
    expect(res.json().movimientos.at(-1)).toMatchObject({ tipo: "retirar_pantallazo", ronda });
    expect(await a.banco.ficheros()).toHaveLength(1);
  });

  it("un pantallazo de una ronda cerrada por su ficha también se retira, y la auditoría dice la ronda", async () => {
    const { id, uno } = await conDos("aprobada");
    lineas.length = 0;
    expect((await retirar(id, uno)).statusCode).toBe(200);
    expect(auditoria()[0]?.details).toMatchObject({ pantallazo: uno, ronda: 1 });
  });

  it("uno ya retirado: 409 y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    await retirar(id, uno);
    const antes = await foto();
    lineas.length = 0;
    const res = await retirar(id, uno, { motivo: "Otra vez." });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "El pantallazo ya está retirado." });
    expect(await foto()).toBe(antes);
    expect(auditoria()).toEqual([]);
  });

  it.each([
    ["sin motivo", {}],
    ["con el motivo en blanco", { motivo: "   " }],
    ["con un motivo de más de 1000 caracteres", { motivo: "x".repeat(1001) }],
    ["con un motivo que no es texto", { motivo: 7 }],
    ["con un campo que no existe", { motivo: MOTIVO, conservar: true }],
  ])("%s: 400 y nada cambia", async (_caso, cuerpo) => {
    const { id, uno } = await conDos("backlog");
    const antes = await foto();
    const res = await retirar(id, uno, cuerpo);
    expect(res.statusCode).toBe(400);
    expect(await foto()).toBe(antes);
    expect((await leer(id, uno)).statusCode).toBe(200);
  });

  it("uno que no existe, uno que no es de esta tarea o un identificador que no es un número: 404 y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    const otra = await t.alta();
    const ajeno = await subir(otra);
    const antes = await foto();
    for (const pid of [99999, ajeno, "abc", "1.5"]) {
      const res = await retirar(id, pid);
      expect(res.statusCode, String(pid)).toBe(404);
      expect(res.json(), String(pid)).toEqual({ error: "El pantallazo no existe." });
    }
    expect((await retirar(otra, uno)).statusCode).toBe(404);
    expect(await foto()).toBe(antes);
  });

  it("los pantallazos retirados no cuentan: el límite de 10 se mira sin ellos, aquí y en la tarjeta", async () => {
    const id = await t.alta();
    const pids: number[] = [];
    for (let i = 0; i < 10; i++) pids.push(await subir(id));
    expect(
      (
        await a.banco.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
          cabeceras: { "content-type": "image/png" },
        })
      ).statusCode,
    ).toBe(409);

    const d = (await retirar(id, pids[0] as number)).json();
    expect(d.numPantallazos).toBe(9);
    const lista = (await a.banco.pedir("alfa", "GET", "/api/tareas")).json();
    expect(lista[0].numPantallazos).toBe(9);
    // Se puede subir el que sí era, y entonces vuelve a estar lleno aunque haya 11 filas.
    await subir(id);
    expect((await t.detalle(id)).pantallazos).toHaveLength(11);
    expect((await t.detalle(id)).numPantallazos).toBe(10);
    const lleno = await a.banco.pedir("alfa", "POST", `/api/tareas/${id}/pantallazos`, PNG, {
      cabeceras: { "content-type": "image/png" },
    });
    expect(lleno.statusCode).toBe(409);
    expect(lleno.json().error).toContain("10");
  });
});

describe("quién puede retirar", () => {
  it("quien tramita la aplicación: 403; otra aplicación: 404; sin papel: 403; y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    const antes = await foto();
    lineas.length = 0;
    expect((await retirar(id, uno, { motivo: MOTIVO }, "alfa")).statusCode).toBe(403);
    expect((await retirar(id, uno, { motivo: MOTIVO }, "alfa2")).statusCode).toBe(403);
    expect((await retirar(id, uno, { motivo: MOTIVO }, "beta")).statusCode).toBe(404);
    expect((await retirar(id, uno, { motivo: MOTIVO }, "sinPapel")).statusCode).toBe(403);
    expect(await foto()).toBe(antes);
    expect(auditoria()).toEqual([]);
  });

  it("una máquina, con todos los alcances, recibe 403 porque la ruta es solo de personas, y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    const antes = await foto();
    const res = await a.api(todo.token, "POST", `/api/tareas/${id}/pantallazos/${uno}/retirar`, {
      motivo: MOTIVO,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Esta operación es solo para personas." });
    expect(await foto()).toBe(antes);
  });

  it.each(["ver", "actuar"] as const)(
    "quien administra y suplanta en modo «%s» no puede: 403 y nada cambia",
    async (modo) => {
      const { id, uno } = await conDos("backlog");
      const antes = await foto();
      const suplantacion = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09", modo };
      const url = `/api/tareas/${id}/pantallazos/${uno}/retirar`;
      const cabeceras = { "x-confirmar-actuar": "1" };
      const como = (quien: Quien) =>
        a.banco.pedir(
          quien,
          "POST",
          url,
          { motivo: MOTIVO },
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
    expect(actorDePersona(admin, aplicaciones).puede("retirarPantallazo", "alfa")).toBe(true);
    for (const modo of ["ver", "actuar"] as const) {
      const suplantacion = {
        actor: { id: "900", nombre: "Persona Prueba09" },
        sujeto: { id: admin.usuarioId, nombre: admin.nombre },
        modo,
      };
      const actor = actorDePersona({ ...admin, suplantacion }, aplicaciones);
      expect(actor.puede("retirarPantallazo", "alfa"), modo).toBe(false);
    }
  });

  it("si la aplicación ya no está configurada, 409 y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    const filas = async () => (await sql`SELECT * FROM desarrollo.pantallazos`.execute(bd.db)).rows;
    const pantallazos = JSON.stringify(await filas());
    await a.cerrar();
    await abrir({ aplicaciones: APLICACIONES.filter((x) => x.clave !== "alfa") });
    const res = await retirar(id, uno);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("ya no está configurada");
    expect(JSON.stringify(await filas())).toBe(pantallazos);
  });
});

describe("el borrado del fichero es lo último", () => {
  it("si el borrado falla, no se da por retirado: ni fila, ni historial, ni auditoría, y se sigue sirviendo", async () => {
    const { id, uno } = await conDos("backlog");
    const antes = await foto();
    almacenFalla.borrar = true;
    lineas.length = 0;
    const res = await retirar(id, uno);
    expect(res.statusCode).toBe(500);
    expect(await foto()).toBe(antes);
    expect(auditoria()).toEqual([]);
    const lectura = await leer(id, uno);
    expect(lectura.statusCode).toBe(200);
    expect(lectura.rawPayload.equals(PNG)).toBe(true);
    expect((await t.detalle(id)).pantallazos[0].retiradoEn).toBeNull();

    // Al repetirlo con el almacén bien, se retira.
    almacenFalla.borrar = false;
    expect((await retirar(id, uno)).statusCode).toBe(200);
    expect((await leer(id, uno)).statusCode).toBe(404);
  });

  it("si la base falla al confirmar, ya sin fichero, queda en el registro solo con identificadores y repetir lo termina", async () => {
    const { id, uno } = await conDos("backlog");
    const clave = await claveDe(uno);
    const filas = async () => JSON.stringify(JSON.parse(await foto()).slice(0, 5));
    const antes = await filas();
    lineas.length = 0;
    // Una restricción que solo se comprueba al confirmar.
    await sql`CREATE FUNCTION desarrollo.prueba_falla() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'fallo simulado'; END $$`.execute(bd.db);
    await sql`CREATE CONSTRAINT TRIGGER prueba_falla AFTER UPDATE ON desarrollo.pantallazos
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION desarrollo.prueba_falla()`.execute(
      bd.db,
    );
    try {
      expect((await retirar(id, uno)).statusCode).toBe(500);
    } finally {
      await sql`DROP FUNCTION desarrollo.prueba_falla() CASCADE`.execute(bd.db);
    }
    expect(await filas()).toBe(antes);
    expect(await real.existe(clave)).toBe(false);
    expect(auditoria()).toEqual([]);
    const avisos = lineas.filter((l) => l.includes("pantallazo_sin_marcar"));
    expect(avisos).toHaveLength(1);
    expect(JSON.parse(avisos[0] as string).details).toMatchObject({ tarea: id, pantallazo: uno });
    for (const nada of [clave, MOTIVO, "Persona Prueba"]) expect(avisos[0]).not.toContain(nada);

    const res = await retirar(id, uno);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().pantallazos[0].retiradoEn).not.toBeNull();
  });

  it("si la carpeta del almacén no está, 503 y nada cambia", async () => {
    const { id, uno } = await conDos("backlog");
    const antes = await foto();
    const buena = real;
    real = adaptadorAnexosFs("Z:/carpeta/que/no/existe");
    try {
      const res = await retirar(id, uno);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: "El almacén de pantallazos no está configurado." });
    } finally {
      real = buena;
    }
    expect(await foto()).toBe(antes);
    expect((await leer(id, uno)).statusCode).toBe(200);
  });
});
