import { describe, expect, it } from "vitest";
import {
  claveIp,
  crearLimitador,
  type Limitador,
  type OpcionesLimite,
} from "../src/server/limite-token.js";

const opciones = (extra: Partial<OpcionesLimite> = {}): OpcionesLimite => ({
  ip: { max: 3, ventanaMs: 60_000 },
  cliente: { max: 5, ventanaMs: 60_000 },
  trabajoIp: { max: 50, ventanaMs: 60_000 },
  confianzaMs: 600_000,
  maxClaves: 4,
  ...extra,
});

const reloj = () => {
  const r = { t: 1_000_000 };
  return { r, ahora: () => new Date(r.t) };
};

/** Un intento que sale bien: admitido y, ya verificado, devuelve su plaza de fallo. */
const entrar = (l: Limitador, ip: string, cliente?: string) => {
  const v = l.admitir(ip, cliente);
  if (v.ok) v.acierto();
  return v.ok;
};

describe("límite de frecuencia del token: fallos", () => {
  it("admite hasta el máximo de fallos por IP, rechaza el siguiente y dice cuántos segundos faltan (redondeo hacia arriba)", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    for (let i = 0; i < 3; i++) expect(l.admitir("10.0.0.1").ok).toBe(true);
    expect(l.admitir("10.0.0.1")).toEqual({ ok: false, reintentarEnSegundos: 60 });
    r.t += 59_500;
    expect(l.admitir("10.0.0.1")).toEqual({ ok: false, reintentarEnSegundos: 1 });
    r.t += 500;
    expect(l.admitir("10.0.0.1").ok).toBe(true);
  });

  it("las entradas correctas no gastan la cuota de fallos, por IP ni por cliente", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    for (let i = 0; i < 40; i++) expect(entrar(l, "10.0.0.1", "cli"), String(i)).toBe(true);
    // Los fallos siguen teniendo sus 3 plazas intactas.
    expect([1, 2, 3, 4].map(() => l.admitir("10.0.0.1", "cli").ok)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("un acierto devuelve solo su plaza: dos fallos y muchos aciertos dejan una plaza de fallo", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    l.admitir("10.0.0.1", "cli");
    l.admitir("10.0.0.1", "cli");
    for (let i = 0; i < 10; i++) entrar(l, "10.0.0.1", "cli");
    expect([1, 2].map(() => l.admitir("10.0.0.1", "cli").ok)).toEqual([true, false]);
  });

  it("devolver la plaza dos veces no la devuelve dos veces", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    l.admitir("10.0.0.1");
    const v = l.admitir("10.0.0.1");
    l.admitir("10.0.0.1");
    if (v.ok) {
      v.acierto();
      v.acierto();
    }
    expect([1, 2].map(() => l.admitir("10.0.0.1").ok)).toEqual([true, false]);
  });

  it("anular devuelve la plaza de fallo, pero no la de trabajo ni recuerda la IP", () => {
    const { ahora } = reloj();
    const limites = {
      cliente: { max: 1, ventanaMs: 60_000 },
      trabajoIp: { max: 3, ventanaMs: 60_000 },
    };
    const l = crearLimitador(ahora, opciones(limites));
    for (let i = 0; i < 2; i++) {
      const v = l.admitir("10.0.0.1", "cli");
      expect(v.ok, String(i)).toBe(true);
      if (v.ok) v.anular();
    }
    // Un fallo desde otra IP agota al cliente: la primera no está recordada y también espera.
    expect(l.admitir("10.0.0.2", "cli").ok).toBe(true);
    expect(l.admitir("10.0.0.1", "cli").ok).toBe(false);
    // Las anuladas sí gastaron trabajo: queda una plaza de las tres.
    expect([1, 2].map(() => l.admitir("10.0.0.1").ok)).toEqual([true, false]);
  });

  it("las peticiones a la vez cuentan antes de terminar: con un tope de 3, la cuarta se rechaza aunque ninguna haya acabado", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    const veredictos = Array.from({ length: 6 }, () => l.admitir("10.0.0.1", "cli"));
    expect(veredictos.map((v) => v.ok)).toEqual([true, true, true, false, false, false]);
    // Al terminar bien una, su plaza queda libre para la siguiente.
    const primero = veredictos[0];
    if (primero?.ok) primero.acierto();
    expect(l.admitir("10.0.0.1", "cli").ok).toBe(true);
    expect(l.admitir("10.0.0.1", "cli").ok).toBe(false);
  });

  it("los rechazos no se cuentan: insistir no prolonga la ventana", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    for (let i = 0; i < 3; i++) l.admitir("10.0.0.1");
    for (let i = 0; i < 100; i++) {
      r.t += 500;
      l.admitir("10.0.0.1");
    }
    // 50 s después del inicio de la ventana: sigue la misma, que acaba a los 60 s.
    expect(l.admitir("10.0.0.1")).toEqual({ ok: false, reintentarEnSegundos: 10 });
  });

  it("un intento frenado por la IP no gasta cuota del cliente, ni al revés", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ ip: { max: 1, ventanaMs: 60_000 } }));
    expect(l.admitir("10.0.0.1", "cli").ok).toBe(true);
    for (let i = 0; i < 20; i++) expect(l.admitir("10.0.0.1", "cli").ok).toBe(false);
    // Al cliente solo le constaba 1 fallo: otras IP lo usan hasta sus 5.
    const admitidos = ["10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5", "10.0.0.6"].filter(
      (ip) => l.admitir(ip, "cli").ok,
    );
    expect(admitidos).toHaveLength(4);
    const l2 = crearLimitador(ahora, opciones({ cliente: { max: 1, ventanaMs: 60_000 } }));
    expect(l2.admitir("10.0.0.1", "cli").ok).toBe(true);
    expect(l2.admitir("10.0.0.2", "cli").ok).toBe(false);
    // La IP .2 no gastó cuota por ese rechazo: con otro cliente (de 1 plaza) pasa el primero, y solo ese.
    expect([1, 2, 3].map(() => l2.admitir("10.0.0.2", "otro").ok)).toEqual([true, false, false]);
  });

  it("sin cliente (cuerpo sin client_id) solo cuenta la IP", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    for (let i = 0; i < 3; i++) l.admitir("10.0.0.1");
    expect(l.tamanos()).toMatchObject({ ip: 1, cliente: 0 });
  });
});

describe("límite de frecuencia del token: trabajo total por IP", () => {
  it("cuenta todos los intentos que llegan a verificarse, aciertos incluidos, y dice cuánto esperar", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ trabajoIp: { max: 5, ventanaMs: 60_000 } }));
    for (let i = 0; i < 5; i++) expect(entrar(l, "10.0.0.1", "cli")).toBe(true);
    expect(l.admitir("10.0.0.1", "cli")).toEqual({ ok: false, reintentarEnSegundos: 60 });
    // Otra IP, con el mismo cliente, no se ve afectada.
    expect(entrar(l, "10.0.0.2", "cli")).toBe(true);
    r.t += 60_000;
    expect(entrar(l, "10.0.0.1", "cli")).toBe(true);
  });

  it("los rechazados por el tope de trabajo no lo prolongan ni gastan cuota de fallos", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ trabajoIp: { max: 2, ventanaMs: 60_000 } }));
    entrar(l, "10.0.0.1", "cli");
    entrar(l, "10.0.0.1", "cli");
    for (let i = 0; i < 50; i++) {
      r.t += 500;
      expect(l.admitir("10.0.0.1", "cli").ok).toBe(false);
    }
    expect(l.admitir("10.0.0.1", "cli")).toEqual({ ok: false, reintentarEnSegundos: 35 });
    // Del cliente no se anotó ningún fallo por esos rechazos.
    r.t += 35_000;
    expect([1, 2].map(() => l.admitir("10.0.0.1", "cli").ok)).toEqual([true, true]);
  });
});

describe("límite de frecuencia del token: nadie deja sin token a otro", () => {
  it("fallos repartidos entre varias IP agotan al cliente solo hasta que acaba su ventana", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ cliente: { max: 4, ventanaMs: 60_000 } }));
    for (const ip of ["10.6.6.1", "10.6.6.2", "10.6.6.3", "10.6.6.4"]) l.admitir(ip, "cli");
    expect(l.admitir("10.0.0.9", "cli")).toEqual({ ok: false, reintentarEnSegundos: 60 });
    // Insistir no lo alarga.
    for (let i = 0; i < 30; i++) {
      r.t += 1_000;
      l.admitir("10.6.6.5", "cli");
    }
    expect(l.admitir("10.0.0.9", "cli")).toEqual({ ok: false, reintentarEnSegundos: 30 });
    r.t += 30_000;
    expect(l.admitir("10.0.0.9", "cli").ok).toBe(true);
  });

  it("una IP que ya entró con ese cliente no se ve frenada por los fallos que otras IP le causan", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ cliente: { max: 4, ventanaMs: 60_000 } }));
    expect(entrar(l, "10.0.0.9", "cli")).toBe(true);
    for (const ip of ["10.6.6.1", "10.6.6.2", "10.6.6.3", "10.6.6.4", "10.6.6.5"])
      l.admitir(ip, "cli");
    // Una IP desconocida está frenada; la de siempre sigue entrando.
    expect(l.admitir("10.0.0.77", "cli").ok).toBe(false);
    expect(entrar(l, "10.0.0.9", "cli")).toBe(true);
    // Pero no con otro cliente al que nunca entró.
    for (const ip of ["10.6.6.1", "10.6.6.2", "10.6.6.3", "10.6.6.4"]) l.admitir(ip, "otro");
    expect(l.admitir("10.0.0.9", "otro").ok).toBe(false);
    // Y la confianza caduca.
    r.t += 600_000;
    for (const ip of ["10.6.6.1", "10.6.6.2", "10.6.6.3", "10.6.6.4"]) l.admitir(ip, "cli");
    expect(l.admitir("10.0.0.9", "cli").ok).toBe(false);
  });

  it("la IP de confianza sigue sujeta a su propio tope de fallos y de trabajo", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones());
    entrar(l, "10.0.0.9", "cli");
    expect([1, 2, 3, 4].map(() => l.admitir("10.0.0.9", "cli").ok)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it("solo se recuerda una IP tras un acierto, nunca por un fallo", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ cliente: { max: 2, ventanaMs: 60_000 } }));
    l.admitir("10.0.0.9", "cli");
    l.admitir("10.6.6.1", "cli");
    expect(l.admitir("10.0.0.9", "cli").ok).toBe(false);
  });
});

describe("límite de frecuencia del token: memoria", () => {
  it("nunca hay más de maxClaves claves por tabla", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ maxClaves: 4 }));
    for (let i = 0; i < 500; i++) entrar(l, `10.0.${i >> 8}.${i & 255}`, `cliente-${i}`);
    expect(l.tamanos()).toEqual({ ip: 4, cliente: 4, trabajo: 4, confiables: 4 });
  });

  it("al llenarse se descartan primero las claves vencidas", () => {
    const { r, ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ maxClaves: 4 }));
    for (let i = 0; i < 4; i++) l.admitir(`10.0.0.${i}`, `cliente-${i}`);
    r.t += 61_000;
    l.admitir("10.0.9.9", "nuevo");
    expect(l.tamanos()).toMatchObject({ ip: 1, cliente: 1, trabajo: 1 });
  });

  it("perder una cuenta por falta de sitio nunca bloquea a nadie: solo da margen", () => {
    const { ahora } = reloj();
    const l = crearLimitador(ahora, opciones({ maxClaves: 2 }));
    expect(l.admitir("10.0.0.1").ok).toBe(true);
    l.admitir("10.0.0.2");
    l.admitir("10.0.0.3");
    expect(l.admitir("10.0.0.1").ok).toBe(true);
  });
});

describe("claveIp", () => {
  it("deja las IPv4 como están y desmonta las IPv4 mapeadas", () => {
    expect(claveIp("203.0.113.5")).toBe("203.0.113.5");
    expect(claveIp("::ffff:203.0.113.5")).toBe("203.0.113.5");
  });

  it("agrupa las IPv6 por su /64, escritas como se escriban", () => {
    const base = claveIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(claveIp("2001:0db8:0001:0002::1")).toBe(base);
    expect(claveIp("2001:DB8:1:2:ffff:ffff:ffff:ffff")).toBe(base);
    expect(claveIp("2001:db8:1:2::")).toBe(base);
    expect(claveIp("2001:db8:1:3::1")).not.toBe(base);
    expect(claveIp("fe80::1%eth0")).toBe(claveIp("fe80::2%eth1"));
  });

  it("un texto raro no lanza: se usa tal cual", () => {
    expect(() => claveIp("1:2:3:4:5:6:7:8:9")).not.toThrow();
    expect(() => claveIp("::1::2")).not.toThrow();
    expect(claveIp("")).toBe("");
  });
});
