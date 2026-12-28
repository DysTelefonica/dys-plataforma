import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { ErrorAlmacen } from "../src/cli/dys/almacen-windows.js";
import { leerOculto } from "../src/cli/dys/terminal.js";
import {
  almacenEnMemoria,
  correr,
  crearLanzadera,
  DIRECCION,
  estadoFichas,
  json,
  TOKEN,
} from "./dys-ayudas.js";

const nuevo = () => crearLanzadera({ fichas: estadoFichas() });
const siguiente = (texto: string) => texto.split("Siguiente paso:")[1] ?? "";

describe("`dys entrar`", () => {
  it("sin una terminal de verdad no espera: dice que lo haga la persona en una ventana suya, y no toca nada", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria();
    const r = await correr(["entrar", DIRECCION], l, { almacen, terminal: false });
    expect(r.codigo).toBe(1);
    expect(r.out).toBe("");
    expect(r.err).toContain("necesita una terminal de verdad");
    expect(r.err).toContain("en una ventana suya");
    expect(siguiente(r.err).trim()).toBe(`dys entrar ${DIRECCION}`);
    expect(almacen.actual).toBeUndefined();
    expect(l.peticiones).toEqual([]);
    const j = JSON.parse((await correr(["entrar", DIRECCION, "--json"], l, { almacen })).out);
    expect(j.ok).toBe(false);
    expect(j.error.codigo).toBe("sin_terminal");
  });

  it("pide el token, lo prueba contra la Lanzadera antes de guardarlo y lo guarda con su dirección", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria();
    const r = await correr(["entrar", `${DIRECCION}/`], l, {
      almacen,
      terminal: true,
      pedirToken: async () => TOKEN,
    });
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("Ha entrado como «Persona Prueba01»");
    expect(siguiente(r.out).trim()).toBe("dys");
    expect(almacen.actual).toEqual({ direccion: DIRECCION, token: TOKEN });
    expect(r.out + r.err).not.toContain(TOKEN);
    expect(l.peticiones.map((p) => [new URL(p.url).pathname, p.cabeceras.authorization])).toEqual([
      ["/api/token/yo", `Bearer ${TOKEN}`],
    ]);
  });

  it("el mismo token con el que se entra lo usa la orden siguiente, sin guardar nada más", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria();
    await correr(["entrar", DIRECCION], l, {
      almacen,
      terminal: true,
      pedirToken: async () => TOKEN,
    });
    const r = await correr(["fichas"], l, { almacen });
    expect(r.codigo).toBe(0);
    expect(l.conToken().length).toBe(3);
  });

  it("un token mal formado se rechaza antes de llamar a nadie, sin repetirlo y sin guardar nada", async () => {
    for (const escrito of ["", "hola", "dys_corto", `${TOKEN}x`, TOKEN.replace("dys_", "xxx_")]) {
      const l = nuevo();
      const almacen = almacenEnMemoria();
      const r = await correr(["entrar", DIRECCION], l, {
        almacen,
        terminal: true,
        pedirToken: async () => escrito,
      });
      expect(r.codigo, escrito).toBe(2);
      expect(r.err).toContain("no tiene la forma de un token de dys");
      if (escrito.length > 3) expect(r.err).not.toContain(escrito);
      expect(almacen.actual).toBeUndefined();
      expect(l.peticiones).toEqual([]);
    }
  });

  it("un token que la Lanzadera no acepta no se guarda, y se dice por qué", async () => {
    const l = nuevo();
    l.yo.fallo = json(401, { codigo: "token_retirado" });
    const almacen = almacenEnMemoria({ direccion: DIRECCION, token: "dys_anterior" });
    const r = await correr(["entrar", DIRECCION], l, {
      almacen,
      terminal: true,
      pedirToken: async () => TOKEN,
    });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("Este token fue retirado");
    expect(r.err).not.toContain(TOKEN);
    expect(almacen.actual).toEqual({ direccion: DIRECCION, token: "dys_anterior" });
  });

  it("un token puesto en la orden se rechaza sin repetirlo, en cualquier orden y opción, y no se llama a nadie", async () => {
    const intentos = [
      ["entrar", DIRECCION, TOKEN],
      ["entrar", TOKEN],
      ["entrar", DIRECCION, "--token", TOKEN],
      ["entrar", DIRECCION, `--token=${TOKEN}`],
      ["entrar", DIRECCION, "--token"],
      ["fichas", "listar-fichas", "--estado", TOKEN],
      ["fichas", "ver-ficha", `--numero=${TOKEN}`],
      ["--json", "fichas", `x${TOKEN}`],
    ];
    for (const args of intentos) {
      const l = nuevo();
      const almacen = almacenEnMemoria();
      const r = await correr(args, l, {
        almacen,
        terminal: true,
        pedirToken: async () => {
          throw new Error("no debía pedirse");
        },
      });
      const donde = args.join(" ").replaceAll(TOKEN, "<token>");
      // Con `--json` el error sale como datos por la salida; sin él, por el error.
      const dicho = args.includes("--json") ? r.out : r.err;
      expect(r.codigo, donde).toBe(2);
      expect(dicho, donde).toContain("No ponga el token en la orden");
      expect(dicho, donde).toContain("en una ventana suya");
      expect(r.out + r.err, donde).not.toContain(TOKEN.slice(4, 20));
      if (!args.includes("--json")) expect(r.out, donde).toBe("");
      expect(almacen.actual, donde).toBeUndefined();
      expect(l.peticiones, donde).toEqual([]);
    }
    const j = JSON.parse((await correr(["entrar", TOKEN, "--json"], nuevo())).out);
    expect(JSON.stringify(j)).not.toContain(TOKEN.slice(4, 20));
    expect(j.error.codigo).toBe("token_en_la_orden");
  });

  it("solo admite la dirección de un servidor: https, o http en este mismo equipo, sin usuario ni camino", async () => {
    const malas: [string, string][] = [
      ["http://lanzadera.example", "debe empezar por https://"],
      ["ftp://lanzadera.example", "debe empezar por https://"],
      ["lanzadera.example", "no es una dirección válida"],
      ["https://usuario:clave@lanzadera.example", "sin usuario ni contraseña"],
      ["https://lanzadera.example/otra/parte", "solo el servidor"],
      ["https://lanzadera.example/?x=1", "solo el servidor"],
    ];
    for (const [direccion, frase] of malas) {
      const l = nuevo();
      const almacen = almacenEnMemoria();
      const r = await correr(["entrar", direccion], l, {
        almacen,
        terminal: true,
        pedirToken: async () => TOKEN,
      });
      expect(r.codigo, direccion).toBe(2);
      expect(r.err, direccion).toContain(frase);
      expect(r.err).not.toContain("usuario:clave");
      expect(almacen.actual).toBeUndefined();
      expect(l.peticiones).toEqual([]);
    }
    const sin = await correr(["entrar"], nuevo(), { terminal: true });
    expect(sin.codigo).toBe(2);
    expect(sin.err).toContain("Falta la dirección");
  });

  it("en este mismo equipo admite http, y lo guarda en minúsculas y sin barra final", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria();
    let preguntado = 0;
    const r = await correr(["entrar", "http://LOCALHOST:8080/"], l, {
      almacen,
      terminal: true,
      pedirToken: async () => {
        preguntado += 1;
        return TOKEN;
      },
    });
    // La Lanzadera de mentira vive en otra dirección: la entrada falla, pero la dirección se admitió.
    expect(preguntado).toBe(1);
    expect(r.codigo).toBe(1);
    expect(almacen.actual).toBeUndefined();
    expect(l.peticiones[0]?.url).toBe("http://localhost:8080/api/token/yo");
  });

  it("si el almacén de credenciales falla, lo dice sin enseñar el token y sin guardarlo en otro sitio", async () => {
    const l = nuevo();
    const roto = {
      ...almacenEnMemoria(),
      guardar: async () => {
        throw new ErrorAlmacen(
          "Este equipo no es Windows: dys solo guarda el token en el almacén de credenciales de Windows.",
        );
      },
    };
    const r = await correr(["entrar", DIRECCION], l, {
      almacen: roto,
      terminal: true,
      pedirToken: async () => TOKEN,
    });
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("no es Windows");
    expect(r.err).toContain("No se ha guardado nada");
    expect(r.out + r.err).not.toContain(TOKEN);
  });
});

describe("`dys salir`", () => {
  it("quita el token del equipo sin llamar a nadie, y dice cómo volver a entrar", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria({ direccion: DIRECCION, token: TOKEN });
    const r = await correr(["salir"], l, { almacen });
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("He quitado el token de este equipo.");
    expect(r.out).toContain("sigue siendo válido en la Lanzadera");
    expect(siguiente(r.out).trim()).toBe(`dys entrar ${DIRECCION}`);
    expect(almacen.actual).toBeUndefined();
    expect(l.peticiones).toEqual([]);
    expect(r.out + r.err).not.toContain(TOKEN);
  });

  it("sin token guardado lo dice y sale bien", async () => {
    const r = await correr(["salir"], nuevo(), { almacen: almacenEnMemoria() });
    expect(r.codigo).toBe(0);
    expect(r.out).toContain("No había ningún token guardado en este equipo.");
    const j = JSON.parse(
      (await correr(["salir", "--json"], nuevo(), { almacen: almacenEnMemoria() })).out,
    );
    expect(j).toMatchObject({ ok: true, datos: { quitado: false } });
  });
});

/** Un `stdin` de terminal de mentira: lo que se escribe entra por `data`. */
function terminalFalsa() {
  const entrada = Object.assign(new EventEmitter(), {
    isTTY: true,
    raw: [] as boolean[],
    pausado: false,
    setRawMode(v: boolean) {
      this.raw.push(v);
      return this;
    },
    resume() {
      this.pausado = false;
      return this;
    },
    pause() {
      this.pausado = true;
      return this;
    },
    setEncoding() {
      return this;
    },
  });
  let escrito = "";
  return {
    entrada,
    salida: {
      write: (t: string) => {
        escrito += t;
        return true;
      },
    },
    escrito: () => escrito,
  };
}

describe("el token se pide sin enseñarlo", () => {
  it("lee hasta Intro, admite borrar y pegar, y no escribe nada de lo tecleado", async () => {
    const t = terminalFalsa();
    const p = leerOculto(t.entrada, t.salida, "Token: ");
    t.entrada.emit("data", "dys_ab");
    t.entrada.emit("data", "\u007fc\b");
    t.entrada.emit("data", "xy\u001b[A\r\n");
    expect(await p).toBe("dys_axy");
    expect(t.escrito()).toBe("Token: \n");
    expect(t.entrada.raw).toEqual([true, false]);
    expect(t.entrada.pausado).toBe(true);
    expect(t.entrada.listenerCount("data")).toBe(0);
  });

  it("Ctrl+C la cancela y deja la terminal como estaba", async () => {
    const t = terminalFalsa();
    const p = leerOculto(t.entrada, t.salida, "Token: ");
    t.entrada.emit("data", "dys_a");
    t.entrada.emit("data", "\u0003");
    await expect(p).rejects.toThrow(/cancelado/);
    expect(t.entrada.raw).toEqual([true, false]);
    expect(t.entrada.pausado).toBe(true);
    expect(t.entrada.listenerCount("data")).toBe(0);
    expect(t.escrito()).not.toContain("dys_a");
  });

  it("Ctrl+D antes de escribir nada también la cancela", async () => {
    const t = terminalFalsa();
    const p = leerOculto(t.entrada, t.salida, "Token: ");
    t.entrada.emit("data", "\u0004");
    await expect(p).rejects.toThrow(/cancelado/);
    expect(t.entrada.raw).toEqual([true, false]);
  });

  it("si la entrada se cierra o falla, también la deja como estaba", async () => {
    const t = terminalFalsa();
    const p = leerOculto(t.entrada, t.salida, "Token: ");
    t.entrada.emit("end");
    await expect(p).rejects.toThrow(/cancelado/);
    expect(t.entrada.raw).toEqual([true, false]);
  });

  it("`entrar` cancelado con Ctrl+C no guarda nada y lo dice sin código de fallo del servicio", async () => {
    const l = nuevo();
    const almacen = almacenEnMemoria();
    const r = await correr(["entrar", DIRECCION], l, {
      almacen,
      terminal: true,
      pedirToken: async () => {
        throw new Error("Cancelado.");
      },
    });
    expect(r.codigo).toBe(1);
    expect(almacen.actual).toBeUndefined();
    expect(l.peticiones).toEqual([]);
  });
});
