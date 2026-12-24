import pg from "pg";
import { afterEach, expect, it, vi } from "vitest";
import { createDb } from "../src/server/db.js";

afterEach(() => {
  vi.restoreAllMocks();
});

/** El error que `pg` emite en el pool cuando falla una conexión inactiva, con un mensaje que no debe registrarse. */
const fallo = (code: string) => Object.assign(new Error("clave=secreto-de-prueba"), { code });

function poolSinRegistro() {
  const on = vi.spyOn(pg.Pool.prototype, "on");
  createDb("postgres://nadie@127.0.0.1:1/ninguna");
  const pool = on.mock.contexts[0] as pg.Pool;
  const salida: string[] = [];
  const anotar = (trozo: unknown) => {
    salida.push(String(trozo));
    return true;
  };
  vi.spyOn(process.stdout, "write").mockImplementation(anotar);
  vi.spyOn(process.stderr, "write").mockImplementation(anotar);
  const consola = vi.spyOn(console, "error").mockImplementation(() => {});
  return { pool, salida, consola };
}

it("sin registro propio, el fallo de una conexión inactiva sale por el registro estructurado y sin su mensaje", () => {
  const { pool, salida, consola } = poolSinRegistro();
  pool.emit("error", fallo("08006"), {} as pg.PoolClient);
  const texto = salida.join("");
  const lineas = texto.trim().split("\n");
  expect(lineas).toHaveLength(1);
  expect(JSON.parse(lineas[0] ?? "")).toMatchObject({
    event: { action: "dependency.pool_error" },
    error: { code: "08006" },
  });
  expect(texto).not.toContain("secreto-de-prueba");
  expect(consola).not.toHaveBeenCalled();
});

it("el corte ordenado de PostgreSQL (57P01) no se registra", () => {
  const { pool, salida, consola } = poolSinRegistro();
  pool.emit("error", fallo("57P01"), {} as pg.PoolClient);
  expect(salida).toEqual([]);
  expect(consola).not.toHaveBeenCalled();
});
