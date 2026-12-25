import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { PANTALLAZO_MAX_BYTES } from "../src/shared/tablero.js";
import { type Abierto, abrirBanco, type Cliente } from "./maquinas-ayudas.js";
import { crearBaseDeDatos, PNG, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let ia: Cliente;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
  a = await abrirBanco(bd);
  ia = await a.darDeAlta("ia-cuerpos", ["leer", "actualizar", "administrar"]);
});
afterEach(async () => {
  await a.cerrar();
});

const MUY_GRANDE = { error: "La petición es demasiado grande." };
const alta = (titulo: string) => ({ aplicacion: "alfa", titulo, descripcion: "Una descripción." });

describe("cuerpos JSON demasiado grandes", () => {
  it("una alta de más de 1 MB es 413 con un mensaje genérico y no crea nada", async () => {
    const res = await a.banco.pedir("admin", "POST", "/api/tareas", alta("x".repeat(2_000_000)));
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual(MUY_GRANDE);
    const { rows } = await sql`SELECT 1 FROM desarrollo.tareas`.execute(bd.db);
    expect(rows).toEqual([]);
  });

  it("lo mismo con una máquina y con el cuerpo del token", async () => {
    const maquina = await a.api(ia.token, "POST", "/api/tareas", alta("x".repeat(2_000_000)));
    expect(maquina.statusCode).toBe(413);
    expect(maquina.json()).toEqual(MUY_GRANDE);
    const token = await a.pedirToken("ia-cuerpos", "x".repeat(2_000_000));
    expect(token.statusCode).toBe(413);
    expect(token.json()).toEqual(MUY_GRANDE);
  });

  it("un pantallazo de más de 5 MB sigue diciendo que es el pantallazo", async () => {
    const id = (await a.banco.pedir("admin", "POST", "/api/tareas", alta("Con imagen"))).json().id;
    const res = await a.banco.pedir(
      "admin",
      "POST",
      `/api/tareas/${id}/pantallazos`,
      Buffer.concat([PNG, Buffer.alloc(PANTALLAZO_MAX_BYTES)]),
      { cabeceras: { "content-type": "image/png" } },
    );
    expect(res.statusCode).toBe(413);
    expect(res.json()).toEqual({ error: "El pantallazo supera el máximo permitido." });
  });
});

describe("Content-Type sin distinguir mayúsculas", () => {
  it.each(["Application/JSON", "APPLICATION/JSON; charset=UTF-8", "application/Json"])(
    "%s se lee como JSON",
    async (tipo) => {
      const res = await a.banco.pedir(
        "admin",
        "POST",
        "/api/tareas",
        Buffer.from(JSON.stringify(alta("Con tipo raro"))),
        {
          cabeceras: { "content-type": tipo },
        },
      );
      expect(res.statusCode).toBe(201);
    },
  );

  it("el cuerpo del token también", async () => {
    const res = await a.banco.app.inject({
      method: "POST",
      url: "/api/token",
      headers: { "content-type": "APPLICATION/JSON" },
      payload: JSON.stringify({ client_id: ia.id, client_secret: ia.secreto }),
    });
    expect(res.statusCode).toBe(200);
  });

  it("un tipo no admitido sigue siendo 415, escrito como se escriba", async () => {
    for (const tipo of ["application/xml", "Application/Xml"]) {
      const res = await a.banco.pedir("admin", "POST", "/api/tareas", Buffer.from("hola"), {
        cabeceras: { "content-type": tipo },
      });
      expect(res.statusCode, tipo).toBe(415);
    }
  });
});

describe("texto que finge otro texto", () => {
  it("un título con control de dirección es 400, no crea nada y el mensaje no cita el texto", async () => {
    const res = await a.banco.pedir("admin", "POST", "/api/tareas", alta("Informe\u202Egpj.exe"));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Petición no válida: titulo." });
    const { rows } = await sql`SELECT 1 FROM desarrollo.tareas`.execute(bd.db);
    expect(rows).toEqual([]);
  });

  it("un título con emojis unidos y tildes se guarda tal cual", async () => {
    const titulo = "Añadir 👩\u200D💻 al ¿listado?";
    const res = await a.banco.pedir("admin", "POST", "/api/tareas", alta(titulo));
    expect(res.statusCode).toBe(201);
    expect(res.json().titulo).toBe(titulo);
  });
});
