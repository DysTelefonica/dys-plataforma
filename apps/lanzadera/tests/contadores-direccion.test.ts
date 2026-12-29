import { describe, expect, it } from "vitest";
import {
  BLOQUEO_MS,
  crearBloqueoPorDireccion,
  crearLimiteIp,
  MAX_FALLOS,
} from "../src/server/auth.js";

function fill(
  lock: ReturnType<typeof crearBloqueoPorDireccion>,
  user: number,
  ip: string,
  time = 0,
) {
  for (let n = 0; n < MAX_FALLOS; n++) lock.anotar(user, ip, time);
}

describe("Contadores por dirección", () => {
  it("conserva el tope, la separación por persona y la caducidad", () => {
    const lock = crearBloqueoPorDireccion();
    fill(lock, 1, "192.0.2.1");
    expect(lock.bloqueada(1, "192.0.2.1", 0)).toBe(true);
    expect(lock.bloqueada(2, "192.0.2.1", 0)).toBe(false);
    expect(lock.bloqueada(1, "192.0.2.2", 0)).toBe(false);
    expect(lock.bloqueada(1, "192.0.2.1", BLOQUEO_MS)).toBe(false);
    lock.anotar(1, "192.0.2.1", BLOQUEO_MS);
    expect(lock.bloqueada(1, "192.0.2.1", BLOQUEO_MS)).toBe(false);
  });

  it("limita el total compartido entre personas y conserva las parejas usadas recientemente", () => {
    const lock = crearBloqueoPorDireccion();
    fill(lock, 1, "192.0.2.1");
    fill(lock, 1, "192.0.2.2");
    for (let n = 2; n < 10_000; n++) lock.anotar(n, "192.0.2.1", 0);
    expect(lock.bloqueada(1, "192.0.2.1", 0)).toBe(true);
    lock.anotar(10_000, "192.0.2.1", 0);
    expect(lock.bloqueada(1, "192.0.2.1", 0)).toBe(true);
    expect(lock.bloqueada(1, "192.0.2.2", 0)).toBe(false);
  });

  it("olvida una dirección o todas las de una persona sin afectar a otra", () => {
    const lock = crearBloqueoPorDireccion();
    fill(lock, 1, "192.0.2.1");
    fill(lock, 1, "192.0.2.2");
    fill(lock, 2, "192.0.2.1");
    lock.olvidar(1, "192.0.2.1");
    expect(lock.bloqueada(1, "192.0.2.1", 0)).toBe(false);
    expect(lock.bloqueada(1, "192.0.2.2", 0)).toBe(true);
    lock.olvidar(1);
    expect(lock.bloqueada(1, "192.0.2.2", 0)).toBe(false);
    expect(lock.bloqueada(2, "192.0.2.1", 0)).toBe(true);
  });

  it("el límite general sigue devolviendo los intentos acertados", () => {
    const limit = crearLimiteIp(1);
    limit.anotar("192.0.2.1", 0);
    expect(limit.superado("192.0.2.1", 0)).toBe(true);
    limit.devolver("192.0.2.1");
    expect(limit.superado("192.0.2.1", 0)).toBe(false);
  });
});
