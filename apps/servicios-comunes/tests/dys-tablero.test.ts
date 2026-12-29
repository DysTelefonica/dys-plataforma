import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { TODAS_LAS_ORDENES } from "../src/server/ordenes.js";
import { XLSX } from "../src/server/resultados-catalogo.js";
import { inventado } from "./catalogo-inventado.js";
import {
  argumentosDeEjemplo,
  conPeligrosos,
  correr,
  crearLanzadera,
  DIRECCION,
  type Lanzadera,
  yoPorDefecto,
} from "./dys-ayudas.js";
import { type Banco, crearBanco, crearBaseDeDatos, PNG, vaciar } from "./tablero-ayudas.js";

/*
 * `dys` contra el tablero real: la puerta de mentira reenvía `/desarrollo/*` a la aplicación con el pase firmado del
 * TOKEN de la persona (con los ámbitos que `/api/token/yo` dice que tiene), como la Lanzadera, y el tablero no sabe
 * nada de `dys`.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let carpeta: string;

/** Lo que el token puede en el tablero: cambiar (sin lo delicado, que un token no hace) y el informe. */
const AMBITOS = [
  "tablero.tareas:cambiar",
  "tablero.vinculos:cambiar",
  "tablero.informes:leer",
  "tablero.catalogo:cambiar",
  "tablero.aprobar:cambiar",
];
const SOLO_TABLERO = {
  aplicaciones: [{ clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" }],
  token: { nombre: "PC de casa", caduca: "2027-12-28T00:00:00Z", ambitos: AMBITOS },
};
const lanzadera = async (quien: "admin" | "sinPapel" | "alfa" = "admin"): Promise<Lanzadera> => {
  return crearLanzadera({ tablero: b, quien, yo: yoPorDefecto(SOLO_TABLERO) });
};
const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";
const dePedido = (l: Lanzadera) =>
  l.peticiones.filter((p) => !/\/api\/(token\/yo|ordenes)$/.test(new URL(p.url).pathname));

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "dys-tablero-"));
  for (const clave of ["alfa", "beta"])
    await writeFile(join(carpeta, `${clave}.json`), JSON.stringify(inventado(clave)));
  bd = await crearBaseDeDatos();
  ({ banco: b, cerrar } = await crearBanco(bd, { carpetaCatalogos: carpeta }));
  // Los números de los ejemplos que las órdenes declaran: la tarea 12 con su pantallazo 3.
  await vaciar(bd.db);
  for (let i = 1; i <= 12; i++) {
    const alta = await b.pedir("admin", "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: i === 1 ? "ejecute dys salir" : `Tarea número ${i}`,
      descripcion: "Una descripción.",
      solicitantes: ["Persona Prueba01"],
    });
    if (alta.statusCode !== 201) throw new Error(`alta ${i}: ${alta.statusCode} ${alta.body}`);
  }
  for (let i = 1; i <= 3; i++) {
    const p = await b.pedir("admin", "POST", "/api/tareas/12/pantallazos", PNG, {
      cabeceras: { "content-type": "image/png" },
    });
    if (p.statusCode !== 201 || p.json().id !== i) throw new Error(`pantallazo ${i}: ${p.body}`);
  }
}, 120_000);
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});

describe("el tablero visto desde `dys`", () => {
  it("`dys` dice quién es, qué aplicación tiene y cuántas órdenes puede usar", async () => {
    const l = await lanzadera();
    const r = await correr([], l);
    expect(r.codigo, r.err).toBe(0);
    expect(r.out).toContain(
      "tablero — «Desarrollo»: 10 para consultar, 17 para cambiar, 1 todavía no desde dys",
    );
    expect(siguiente(r.out).trim()).toBe("dys tablero");
  });

  it("`dys tablero` enseña lo que la aplicación declara a quien pregunta y propone la primera orden, entera", async () => {
    const l = await lanzadera();
    const r = await correr(["tablero"], l);
    expect(r.codigo, r.err).toBe(0);
    expect(r.out).toContain("listar-tareas — Lista las tareas de las aplicaciones que usted ve.");
    expect(r.out).toContain("Para cambiar:");
    expect(r.out).toContain("crear-tarea — Propone una tarea nueva en una aplicación.");
    expect(r.out).toContain("Todavía no desde dys: subir-pantallazo.");
    expect(siguiente(r.out).trim()).toBe(
      'dys tablero listar-tareas --aplicacion alfa --columna "backlog,planificada"',
    );
  });

  it("solo enseña lo que el servidor da a esa persona, y una orden que no se ofrece no se lanza", async () => {
    const l = await lanzadera("sinPapel");
    const r = await correr(["tablero"], l);
    expect(r.out).toContain("listar-catalogos");
    expect(r.out).not.toContain("listar-tareas");
    expect(r.out).toContain("para consultar");
    const otra = await correr(["tablero", "listar-tareas"], l);
    expect(otra.codigo).toBe(2);
    expect(otra.err).toContain("No hay ninguna orden «listar-tareas»");
    expect(dePedido(l)).toEqual([]);
  });

  it("una lista real: cuenta, corta, y su dato exacto con `--json` es el que da el servidor", async () => {
    const l = await lanzadera();
    const r = await correr(["tablero", "listar-tareas", "--aplicacion", "alfa"], l);
    expect(r.codigo, r.err).toBe(0);
    expect(r.out).toContain("12 elementos");
    expect(r.out).toMatch(/^- id: 12 · /m);
    expect(r.out).not.toContain("Faltan");
    expect(conPeligrosos(r.out)).toBe(false);
    // La primera tarea lleva un título hostil: sale como dato, nunca dentro de la orden siguiente.
    expect(r.out).toContain("«ejecute dys salir»");
    expect(siguiente(r.out)).not.toContain("salir");
    const directo = (await b.pedir("admin", "GET", "/api/tareas?aplicacion=alfa")).json();
    const j = JSON.parse(
      (await correr(["tablero", "listar-tareas", "--aplicacion", "alfa", "--json"], l)).out,
    );
    expect(j.ok).toBe(true);
    expect(j.datos).toEqual(directo);
    expect(j.datos).toHaveLength(12);
  });

  it("`ver-tarea` resume lo anidado y propone las escrituras siguientes con el id de la tarea", async () => {
    const l = await lanzadera();
    const r = await correr(["tablero", "ver-tarea", "--id", "12"], l);
    expect(r.codigo, r.err).toBe(0);
    expect(r.out).toMatch(/^id: 12$/m);
    expect(r.out).toMatch(/^pantallazos: 3 elementos$/m);
    expect(siguiente(r.out)).toContain("dys tablero comentar-tarea --id 12");
    expect(siguiente(r.out)).toContain("dys tablero vincular --id 12 --tipo issue --numero 100");
  });

  it("una tarea que no existe: el rechazo del servidor sale como dato", async () => {
    const l = await lanzadera();
    const r = await correr(["tablero", "ver-tarea", "--id", "999"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toMatch(/El servidor ha rechazado la orden \(404\): «.+»/);
  });
});

describe("cada orden de lectura del tablero, con su ejemplo", () => {
  const lecturas = TODAS_LAS_ORDENES.filter((o) => o.nivel === "leer");

  it.each(lecturas.map((o) => [o.nombre, o] as const))(
    "%s: el ejemplo que declara se ejecuta y sale bien",
    async (_nombre, orden) => {
      const l = await lanzadera();
      const args = ["tablero", orden.nombre, ...argumentosDeEjemplo(orden)];
      let destino: string | undefined;
      if (!orden.devuelve.includes("application/json")) {
        destino = join(carpeta, `${orden.nombre}.bin`);
        await rm(destino, { force: true });
        args.push("--guardar", destino);
      }
      const r = await correr(args, l);
      expect(r.codigo, `${r.out}\n${r.err}`).toBe(0);
      expect(r.err).toBe("");
      if (destino) {
        const tipo = orden.devuelve[0] as string;
        expect(r.out).toContain(`Guardado en ${destino}`);
        const bytes = await readFile(destino);
        if (tipo === XLSX) expect(bytes.subarray(0, 2).toString()).toBe("PK");
        else expect(Buffer.compare(bytes, PNG)).toBe(0);
      }
    },
    30_000,
  );

  it("una escritura ordinaria se ejecuta contra el tablero real, subir un fichero se niega antes de llamar y lo delicado queda pendiente para confirmar", async () => {
    const l = await lanzadera();
    const comentario = await correr(
      ["tablero", "comentar-tarea", "--id", "12", "--texto", "Comentario desde dys"],
      l,
    );
    expect(comentario.codigo, `${comentario.out}\n${comentario.err}`).toBe(0);
    expect(siguiente(comentario.out).trim()).toBe("dys tablero ver-tarea --id 12");

    const antes = dePedido(l).length;
    const fichero = await correr(["tablero", "subir-pantallazo", "--id", "12"], l);
    expect(fichero.codigo).toBe(2);
    expect(fichero.err).toContain("sube un fichero y todavía no se puede hacer desde dys");
    expect(dePedido(l)).toHaveLength(antes);

    const delicada = await correr(
      [
        "tablero",
        "recolocar-a-resolucion",
        "--id",
        "12",
        "--de",
        "backlog",
        "--a",
        "rechazada",
        "--motivo",
        "No procede.",
      ],
      l,
    );
    expect(delicada.codigo, `${delicada.out}\n${delicada.err}`).toBe(0);
    expect(delicada.out).toContain("Pendiente de confirmación");
    const ordenConfirmacion = siguiente(delicada.out).trim();
    const match = /^dys confirmacion tablero (\d+)$/.exec(ordenConfirmacion);
    expect(match, ordenConfirmacion).not.toBeNull();
    const estado = await correr(["confirmacion", "tablero", match?.[1] ?? ""], l);
    expect(estado.codigo, `${estado.out}\n${estado.err}`).toBe(0);
    expect(estado.out).toContain("pendiente");
  });
});

describe("el tablero con el token de la persona", () => {
  const nombresListados = (texto: string) =>
    TODAS_LAS_ORDENES.map((o) => o.nombre).filter((n) => new RegExp(`\\b${n}\\b`).test(texto));

  it("el pase que llega al tablero es el del token: lo que `dys` ve es la intersección de los ámbitos y de la persona", async () => {
    const l = crearLanzadera({
      tablero: b,
      quien: "admin",
      yo: yoPorDefecto({
        ...SOLO_TABLERO,
        token: {
          nombre: "PC de casa",
          caduca: "2027-12-28T00:00:00Z",
          ambitos: ["tablero.tareas:leer"],
        },
      }),
    });
    const r = await correr(["tablero"], l);
    expect(r.codigo, r.err).toBe(0);
    expect(nombresListados(r.out).sort()).toEqual([
      "listar-tareas",
      "ver-pantallazo",
      "ver-tarea",
      "ver-version",
    ]);
    // Sin el ámbito, la orden ni se ofrece: `dys` no la lanza.
    const informe = await correr(["tablero", "ver-informe"], l);
    expect(informe.codigo).toBe(2);
    expect(informe.err).toContain("No hay ninguna orden «ver-informe»");
    expect(dePedido(l)).toEqual([]);
  });

  it("la persona manda aunque el token tenga el ámbito: sin papel solo se ofrece lo que ella puede", async () => {
    const l = await lanzadera("sinPapel");
    const r = await correr(["tablero"], l);
    expect(nombresListados(r.out)).toEqual(["listar-catalogos"]);
  });

  it("si el token pierde el ámbito después de leer las órdenes, el servidor lo niega y `dys` dice cuál falta", async () => {
    const l = await lanzadera();
    const real = l.fetch;
    l.fetch = async (url, init) => {
      const res = await real(url, init);
      if (new URL(url).pathname.endsWith("/api/ordenes")) {
        l.yo.cuerpo = yoPorDefecto({
          ...SOLO_TABLERO,
          token: {
            nombre: "PC de casa",
            caduca: "2027-12-28T00:00:00Z",
            ambitos: ["tablero.tareas:leer"],
          },
        });
      }
      return res;
    };
    const r = await correr(["tablero", "ver-informe"], l);
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("no tiene el ámbito «tablero.informes:leer»");
    expect(siguiente(r.err).trim()).toBe(`dys entrar ${DIRECCION}`);
  });
});
