import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { verify } from "@node-rs/argon2";
import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  altaCliente,
  ErrorClientes,
  listarClientes,
  revocarCliente,
  rotarCliente,
} from "../src/server/clientes.js";
import { ejecutarClientes } from "../src/server/clientes-orden.js";
import type { Database } from "../src/server/db.js";
import { crearBaseDeDatos } from "./tablero-ayudas.js";

const DIA_MS = 24 * 60 * 60 * 1000;
const AHORA = new Date("2026-12-15T10:00:00.000Z");
const ahora = () => AHORA;
const SECRETO = /^secreto \(.*\): ([A-Za-z0-9_-]{43})$/m;

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await sql`TRUNCATE desarrollo.clientes CASCADE`.execute(bd.db);
});

const fila = (id: string) =>
  bd.db
    .selectFrom("desarrollo.clientes")
    .selectAll()
    .where("client_id", "=", id)
    .executeTakeFirst();
const dias = (fecha: Date) => (fecha.getTime() - AHORA.getTime()) / DIA_MS;

describe("altaCliente", () => {
  it("guarda solo el hash argon2, con versión 1, y el secreto caduca a los 365 días sin `administrar`", async () => {
    const { secreto, caducaEn } = await altaCliente(bd.db, ahora, {
      clientId: "ia-uno",
      nombre: "Cliente Uno",
      alcances: ["actualizar", "leer", "leer"],
    });
    expect(secreto).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const f = await fila("ia-uno");
    expect(f).toMatchObject({
      client_id: "ia-uno",
      nombre: "Cliente Uno",
      // Sin repetidos y en el orden canónico.
      alcances: ["leer", "actualizar"],
      autorizado_por: null,
      version_secreto: 1,
      revocado_en: null,
    });
    expect(f?.secreto_hash).toMatch(/^\$argon2id\$/);
    expect(f?.secreto_hash).not.toContain(secreto);
    expect(await verify(f?.secreto_hash as string, secreto)).toBe(true);
    expect(dias(f?.secreto_caduca_en as Date)).toBe(365);
    expect(caducaEn).toEqual(f?.secreto_caduca_en);
  });

  it("con `administrar` exige quién lo autoriza, lo guarda y caduca a los 90 días", async () => {
    await expect(
      altaCliente(bd.db, ahora, {
        clientId: "ia-admin",
        nombre: "Admin",
        alcances: ["leer", "administrar"],
      }),
    ).rejects.toThrow("--autorizado-por");
    expect(await fila("ia-admin")).toBeUndefined();
    await altaCliente(bd.db, ahora, {
      clientId: "ia-admin",
      nombre: "Admin",
      alcances: ["leer", "actualizar", "administrar"],
      autorizadoPor: "Propietario",
    });
    const f = await fila("ia-admin");
    expect(f?.autorizado_por).toBe("Propietario");
    expect(dias(f?.secreto_caduca_en as Date)).toBe(90);
  });

  it.each([
    ["sin alcances", { alcances: [] }],
    ["con un alcance desconocido", { alcances: ["borrar"] }],
    ["con un client_id con mayúsculas", { clientId: "IA-Uno" }],
    ["con un client_id demasiado corto", { clientId: "ia" }],
    ["con un nombre vacío", { nombre: "   " }],
    ["con un nombre de más de 90 caracteres", { nombre: "x".repeat(91) }],
    ["con un nombre con caracteres de control", { nombre: "Uno\u0000Dos" }],
  ])("rechaza un cliente %s y no escribe nada", async (_caso, extra) => {
    await expect(
      altaCliente(bd.db, ahora, {
        clientId: "ia-malo",
        nombre: "Malo",
        alcances: ["leer"],
        ...extra,
      } as never),
    ).rejects.toBeInstanceOf(ErrorClientes);
    expect(await listarClientes(bd.db)).toEqual([]);
  });

  it("no pisa a un cliente que ya existe", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-dos", nombre: "Dos", alcances: ["leer"] });
    const antes = await fila("ia-dos");
    await expect(
      altaCliente(bd.db, ahora, {
        clientId: "ia-dos",
        nombre: "Otro",
        alcances: ["leer", "actualizar"],
      }),
    ).rejects.toThrow("ya existe");
    expect(await fila("ia-dos")).toEqual(antes);
  });
});

describe("rotar, revocar y listar", () => {
  it("rotar da un secreto nuevo, otro hash, la versión siguiente y reinicia la caducidad", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-rota", nombre: "Rota", alcances: ["leer"] });
    await sql`UPDATE desarrollo.clientes SET secreto_caduca_en = ${new Date(AHORA.getTime() + DIA_MS)} WHERE client_id = 'ia-rota'`.execute(
      bd.db,
    );
    const antes = await fila("ia-rota");
    const { secreto } = await rotarCliente(bd.db, ahora, "ia-rota");
    const despues = await fila("ia-rota");
    expect(despues?.secreto_hash).not.toBe(antes?.secreto_hash);
    expect(await verify(despues?.secreto_hash as string, secreto)).toBe(true);
    expect(despues?.version_secreto).toBe(2);
    expect(dias(despues?.secreto_caduca_en as Date)).toBe(365);
    expect((await rotarCliente(bd.db, ahora, "ia-rota")).secreto).not.toBe(secreto);
    expect((await fila("ia-rota"))?.version_secreto).toBe(3);
  });

  it("rotar un cliente con `administrar` reinicia a 90 días; uno inexistente o revocado da error", async () => {
    await altaCliente(bd.db, ahora, {
      clientId: "ia-admin",
      nombre: "Admin",
      alcances: ["administrar"],
      autorizadoPor: "Propietario",
    });
    await rotarCliente(bd.db, ahora, "ia-admin");
    expect(dias((await fila("ia-admin"))?.secreto_caduca_en as Date)).toBe(90);
    await expect(rotarCliente(bd.db, ahora, "no-existe")).rejects.toThrow("no existe");
    await revocarCliente(bd.db, ahora, "ia-admin");
    const antes = await fila("ia-admin");
    await expect(rotarCliente(bd.db, ahora, "ia-admin")).rejects.toThrow("revocado");
    expect(await fila("ia-admin")).toEqual(antes);
  });

  it("revocar solo afecta a ese cliente, y revocar dos veces o uno inexistente da error", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-uno", nombre: "Uno", alcances: ["leer"] });
    await altaCliente(bd.db, ahora, { clientId: "ia-dos", nombre: "Dos", alcances: ["leer"] });
    const otroAntes = await fila("ia-dos");
    await revocarCliente(bd.db, ahora, "ia-uno");
    expect((await fila("ia-uno"))?.revocado_en).toEqual(AHORA);
    expect(await fila("ia-dos")).toEqual(otroAntes);
    await expect(revocarCliente(bd.db, ahora, "ia-uno")).rejects.toThrow("ya estaba revocado");
    await expect(revocarCliente(bd.db, ahora, "no-existe")).rejects.toThrow("no existe");
  });

  it("alta, rotar y revocar dejan constancia, sin el secreto ni su hash; un intento rechazado, no", async () => {
    const alta = await altaCliente(bd.db, ahora, {
      clientId: "ia-audit",
      nombre: "Audit",
      alcances: ["leer", "administrar"],
      autorizadoPor: "Propietario",
    });
    const rotado = await rotarCliente(bd.db, ahora, "ia-audit");
    await revocarCliente(bd.db, ahora, "ia-audit");
    await expect(rotarCliente(bd.db, ahora, "ia-audit")).rejects.toThrow("revocado");
    await expect(revocarCliente(bd.db, ahora, "ia-audit")).rejects.toThrow("ya estaba");
    await expect(
      altaCliente(bd.db, ahora, { clientId: "ia-audit", nombre: "Otro", alcances: ["leer"] }),
    ).rejects.toThrow("ya existe");

    const hechos = await bd.db
      .selectFrom("desarrollo.clientes_movimientos")
      .selectAll()
      .orderBy("id")
      .execute();
    const comun = {
      client_id: "ia-audit",
      alcances: ["leer", "administrar"],
      autorizado_por: "Propietario",
      hecho_en: AHORA,
    };
    expect(hechos).toMatchObject([
      { ...comun, tipo: "alta", version_secreto: 1 },
      { ...comun, tipo: "rotar", version_secreto: 2 },
      { ...comun, tipo: "revocar", version_secreto: 2 },
    ]);
    const texto = JSON.stringify(hechos);
    for (const s of [alta.secreto, rotado.secreto, "argon2"]) expect(texto).not.toContain(s);
  });

  it("de dos rotaciones a la vez solo vale una: la otra da error y no deja constancia", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-doble", nombre: "Doble", alcances: ["leer"] });
    // Con la fila bloqueada, las dos leen la misma versión y esperan a escribir: así coinciden siempre.
    const enCurso = await bd.db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM desarrollo.clientes WHERE client_id = 'ia-doble' FOR UPDATE`.execute(
        trx,
      );
      const dos = Promise.allSettled([
        rotarCliente(bd.db, ahora, "ia-doble"),
        rotarCliente(bd.db, ahora, "ia-doble"),
      ]);
      await expect
        .poll(
          async () =>
            (
              await sql`SELECT 1 FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(bd.db)
            ).rows.length,
          { timeout: 10_000 },
        )
        .toBe(2);
      // Dentro de un objeto: devolver la promesa haría esperar a la transacción, que es la que las retiene.
      return { dos };
    });
    const intentos = await enCurso.dos;
    const bien = intentos.filter((i) => i.status === "fulfilled");
    const mal = intentos.filter((i) => i.status === "rejected");
    expect([bien.length, mal.length]).toEqual([1, 1]);
    expect(mal[0]?.reason).toBeInstanceOf(ErrorClientes);
    const f = await fila("ia-doble");
    expect(f?.version_secreto).toBe(2);
    expect(await verify(f?.secreto_hash as string, bien[0]?.value.secreto as string)).toBe(true);
    const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
      FROM desarrollo.clientes_movimientos WHERE client_id = 'ia-doble' AND tipo = 'rotar'`.execute(
      bd.db,
    );
    expect(rows[0]?.n).toBe(1);
  });

  it("listar no devuelve nunca el hash", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-uno", nombre: "Uno", alcances: ["leer"] });
    const lista = await listarClientes(bd.db);
    expect(lista).toHaveLength(1);
    expect(JSON.stringify(lista)).not.toContain("argon2");
    expect(Object.keys(lista[0] as object)).not.toContain("secreto_hash");
  });
});

describe("orden de línea: clientes", () => {
  const env = () => ({ ...process.env, DATABASE_URL: bd.url });
  async function ejecutar(...args: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const codigo = await ejecutarClientes(
      args,
      env(),
      { out: (t) => out.push(t), err: (t) => err.push(t) },
      ahora,
    );
    return { codigo, out: out.join("\n"), err: err.join("\n") };
  }

  it("listar distingue el secreto que caduca en este instante del que aún vale", async () => {
    await altaCliente(bd.db, ahora, { clientId: "ia-caduca", nombre: "Uno", alcances: ["leer"] });
    await altaCliente(bd.db, ahora, { clientId: "ia-vale", nombre: "Dos", alcances: ["leer"] });
    await sql`UPDATE desarrollo.clientes SET secreto_caduca_en = ${AHORA} WHERE client_id = 'ia-caduca'`.execute(
      bd.db,
    );
    const r = await ejecutar("listar");
    expect(r.codigo).toBe(0);
    const estado = (id: string) =>
      r.out
        .split("\n")
        .find((l) => l.startsWith(`${id}\t`))
        ?.split("\t")[3]
        ?.split(";")[0];
    expect([estado("ia-caduca"), estado("ia-vale")]).toEqual(["secreto caducado", "activo"]);
  });

  it("alta: imprime el secreto una sola vez, guarda su hash y sale con 0", async () => {
    const r = await ejecutar("alta", "ia-cli", "Cliente CLI", "--alcances", "leer,actualizar");
    expect(r.codigo).toBe(0);
    expect(r.err).toBe("");
    const secreto = SECRETO.exec(r.out)?.[1] as string;
    expect(secreto).toBeDefined();
    expect(r.out.split(secreto)).toHaveLength(2);
    const f = await fila("ia-cli");
    expect(await verify(f?.secreto_hash as string, secreto)).toBe(true);
    expect(r.out).toContain("alcances: leer,actualizar");
    expect(r.out).toContain("2027-12-15");
  });

  it("un --autorizado-por vacío sale con 2 y lo dice en castellano", async () => {
    const r = await ejecutar("alta", "ia-x", "X", "--alcances", "leer", "--autorizado-por", "");
    expect(r.codigo).toBe(2);
    expect(r.err).toContain("Falta quién lo autoriza.");
    expect(await fila("ia-x")).toBeUndefined();
  });

  it("alta con `administrar` sin --autorizado-por sale con 2 y no escribe; con él, caduca a los 90 días", async () => {
    const sin = await ejecutar("alta", "ia-admin", "Admin", "--alcances", "leer,administrar");
    expect(sin.codigo).toBe(2);
    expect(sin.err).toContain("--autorizado-por");
    expect(sin.out).toBe("");
    expect(await fila("ia-admin")).toBeUndefined();
    const con = await ejecutar(
      "alta",
      "ia-admin",
      "Admin",
      "--alcances",
      "leer,administrar",
      "--autorizado-por",
      "Propietario",
    );
    expect(con.codigo).toBe(0);
    expect(con.out).toContain("el secreto caduca el 2027-03-15");
    expect(dias((await fila("ia-admin"))?.secreto_caduca_en as Date)).toBe(90);
  });

  it.each([
    ["un alcance desconocido", ["alta", "ia-malo", "Malo", "--alcances", "leer,borrar"]],
    ["alcances vacíos", ["alta", "ia-malo", "Malo", "--alcances", ""]],
    ["sin --alcances", ["alta", "ia-malo", "Malo"]],
    ["sin nombre", ["alta", "ia-malo"]],
    ["sin orden", []],
    ["una orden desconocida", ["borrar", "x"]],
    ["una opción desconocida", ["rotar", "ia-malo", "--forzar"]],
    ["listar con argumentos", ["listar", "x"]],
    ["rotar sin client_id", ["rotar"]],
  ])("%s: sale con 2, muestra el uso y no escribe", async (_caso, args) => {
    const r = await ejecutar(...args);
    expect(r.codigo).toBe(2);
    expect(r.out).toBe("");
    expect(r.err).toContain("Uso: clientes");
    expect(await listarClientes(bd.db)).toEqual([]);
  });

  it("alta repetida, rotar o revocar lo que no existe: sale con 1 sin tocar nada", async () => {
    expect((await ejecutar("alta", "ia-dos", "Dos", "--alcances", "leer")).codigo).toBe(0);
    const antes = await fila("ia-dos");
    const repetido = await ejecutar("alta", "ia-dos", "Otro", "--alcances", "leer,actualizar");
    expect(repetido.codigo).toBe(1);
    expect(repetido.out).toBe("");
    expect(await fila("ia-dos")).toEqual(antes);
    expect((await ejecutar("rotar", "no-existe")).codigo).toBe(1);
    expect((await ejecutar("revocar", "no-existe")).codigo).toBe(1);
  });

  it("rotar y revocar: el secreto nuevo se imprime una vez; un revocado ya no se rota", async () => {
    await ejecutar("alta", "ia-rota", "Rota", "--alcances", "leer");
    const rotado = await ejecutar("rotar", "ia-rota");
    expect(rotado.codigo).toBe(0);
    const secreto = SECRETO.exec(rotado.out)?.[1] as string;
    expect(await verify((await fila("ia-rota"))?.secreto_hash as string, secreto)).toBe(true);
    expect((await ejecutar("revocar", "ia-rota")).codigo).toBe(0);
    expect((await fila("ia-rota"))?.revocado_en).toEqual(AHORA);
    expect((await ejecutar("rotar", "ia-rota")).codigo).toBe(1);
  });

  it("listar: clientes, alcances y estado, nunca hashes ni secretos", async () => {
    const alta = await ejecutar("alta", "ia-lista", "Cliente Lista", "--alcances", "leer");
    const secreto = SECRETO.exec(alta.out)?.[1] as string;
    await ejecutar("alta", "ia-revocado", "Revocado", "--alcances", "leer,actualizar");
    await ejecutar("revocar", "ia-revocado");
    const r = await ejecutar("listar");
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("ia-lista\tCliente Lista\tleer\tactivo");
    expect(r.out).toMatch(/ia-revocado\tRevocado\tleer,actualizar\trevocado el 2026-12-15/);
    expect(r.out).not.toContain("argon2");
    expect(r.out).not.toContain(secreto);
  });

  it("sin DATABASE_URL sale con 1 y lo dice, sin hacer nada", async () => {
    const out: string[] = [];
    const err: string[] = [];
    const codigo = await ejecutarClientes(
      ["listar"],
      {},
      { out: (t) => out.push(t), err: (t) => err.push(t) },
      ahora,
    );
    expect(codigo).toBe(1);
    expect(out).toEqual([]);
    expect(err.join("\n")).toContain("DATABASE_URL");
  });

  it("el ejecutable (clientes-cli.ts) funciona de punta a punta y devuelve su código de salida", () => {
    const base = join(import.meta.dirname, "..");
    const correr = (...args: string[]) =>
      spawnSync(process.execPath, ["--import", "tsx", "src/server/clientes-cli.ts", ...args], {
        cwd: base,
        env: { ...process.env, DATABASE_URL: bd.url },
        encoding: "utf8",
        timeout: 90_000,
      });
    const alta = correr("alta", "ia-proceso", "Proceso", "--alcances", "leer");
    expect(alta.status).toBe(0);
    expect(SECRETO.test(alta.stdout)).toBe(true);
    expect(correr("listar").stdout).toContain("ia-proceso");
    expect(correr("alta").status).toBe(2);
    expect(correr("rotar", "no-existe").status).toBe(1);
    // Cinco procesos de tsx, cada uno con su límite de 90 s: la prueba no depende del tiempo por defecto, que una
    // máquina cargada agota.
  }, 480_000);
});
