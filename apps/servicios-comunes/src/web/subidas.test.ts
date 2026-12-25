import { describe, expect, it } from "vitest";
import { avanzarAlta, type Elemento, faltan, subirPendientes, unaALaVez } from "./subidas";

const el = (id: string): Elemento => ({
  id,
  nombre: `${id}.png`,
  tipo: "image/png",
  bytes: 10,
  archivo: new Blob(["x"]),
  estado: "pendiente",
});
const msg = (e: unknown) => (e instanceof Error ? e.message : "?");

describe("cola de subida", () => {
  it("sube de uno en uno y en orden", async () => {
    const orden: string[] = [];
    let activas = 0;
    let maxima = 0;
    const r = await subirPendientes(
      [el("a"), el("b"), el("c")],
      async (e) => {
        activas++;
        maxima = Math.max(maxima, activas);
        await Promise.resolve();
        orden.push(e.id);
        activas--;
      },
      msg,
    );
    expect(orden).toEqual(["a", "b", "c"]);
    expect(maxima).toBe(1);
    expect(r.every((e) => e.estado === "subido")).toBe(true);
  });

  it("si uno falla, los demás se suben y el fallido dice por qué", async () => {
    const r = await subirPendientes(
      [el("a"), el("b"), el("c")],
      async (e) => {
        if (e.id === "b") throw new Error("503");
      },
      msg,
    );
    expect(r.map((e) => e.estado)).toEqual(["subido", "fallido", "subido"]);
    expect(r[1]?.error).toBe("503");
    expect(faltan(r).map((e) => e.id)).toEqual(["b"]);
  });

  it("un reintento solo sube lo que falta", async () => {
    const primera = await subirPendientes(
      [el("a"), el("b")],
      async (e) => {
        if (e.id === "b") throw new Error("503");
      },
      msg,
    );
    const intentos: string[] = [];
    const segunda = await subirPendientes(primera, async (e) => void intentos.push(e.id), msg);
    expect(intentos).toEqual(["b"]);
    expect(faltan(segunda)).toEqual([]);
  });
});

describe("alta con pantallazos", () => {
  it("si falla la subida de uno, la tarea se conserva y el reintento no crea otra", async () => {
    let creadas = 0;
    const crear = async () => ++creadas + 40;
    let falla = true;
    const subidos: string[] = [];
    const subir = async (_t: number, e: Elemento) => {
      if (e.id === "b" && falla) throw new Error("se cortó");
      subidos.push(e.id);
    };
    const inicial = { tareaId: null, elementos: [el("a"), el("b"), el("c")] };
    const uno = await avanzarAlta(inicial, crear, subir, msg);
    expect(uno.tareaId).toBe(41);
    expect(faltan(uno.elementos).map((e) => e.id)).toEqual(["b"]);
    expect(subidos).toEqual(["a", "c"]);

    falla = false;
    const dos = await avanzarAlta(uno, crear, subir, msg);
    expect(creadas).toBe(1);
    expect(dos.tareaId).toBe(41);
    expect(subidos).toEqual(["a", "c", "b"]);
    expect(faltan(dos.elementos)).toEqual([]);
  });

  it("si no se puede crear la tarea, no se sube nada y se propaga el error", async () => {
    const subir = async () => {
      throw new Error("no debería llamarse");
    };
    await expect(
      avanzarAlta(
        { tareaId: null, elementos: [el("a")] },
        async () => {
          throw new Error("422");
        },
        subir,
        msg,
      ),
    ).rejects.toThrow("422");
  });

  it("sin pantallazos solo crea la tarea", async () => {
    const r = await avanzarAlta(
      { tareaId: null, elementos: [] },
      async () => 7,
      async () => {},
      msg,
    );
    expect(r).toEqual({ tareaId: 7, elementos: [] });
  });
});

describe("unaALaVez", () => {
  it("un doble clic no lanza dos operaciones", async () => {
    let llamadas = 0;
    const crear = unaALaVez(async () => {
      llamadas++;
      await new Promise((r) => setTimeout(r, 5));
      return "ok";
    });
    const [a, b] = await Promise.all([crear(), crear()]);
    expect(llamadas).toBe(1);
    expect([a, b]).toEqual(["ok", undefined]);
    expect(await crear()).toBe("ok");
    expect(llamadas).toBe(2);
  });

  it("tras un fallo vuelve a admitir la operación", async () => {
    let n = 0;
    const f = unaALaVez(async () => {
      if (++n === 1) throw new Error("falló");
      return n;
    });
    await expect(f()).rejects.toThrow("falló");
    expect(await f()).toBe(2);
  });
});
