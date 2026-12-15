import { describe, expect, it } from "vitest";
import { serializarGuardados, vaciarEsperas } from "./guardado-serie";

/** Servidor simulado: cada PUT tarda lo que diga su cola y el último en llegar gana. */
function servidor(retardos: number[]) {
  const estado = { final: "", enVuelo: 0, maxEnVuelo: 0, llamadas: [] as string[] };
  const guardar = async (_id: string, valor: string) => {
    estado.llamadas.push(valor);
    estado.enVuelo++;
    estado.maxEnVuelo = Math.max(estado.maxEnVuelo, estado.enVuelo);
    await new Promise((r) => setTimeout(r, retardos.shift() ?? 0));
    estado.final = valor;
    estado.enVuelo--;
  };
  return { estado, guardar };
}

describe("serializarGuardados", () => {
  it("un guardado lento no pisa a uno posterior", async () => {
    const { estado, guardar } = servidor([40, 0]);
    const enviar = serializarGuardados(guardar);
    const a = enviar("EXP-1", "decision");
    const b = enviar("EXP-1", "decision+comentario");
    await Promise.all([a, b]);
    expect(estado.final).toBe("decision+comentario");
    expect(estado.maxEnVuelo).toBe(1);
  });

  it("solo envía el último de los estados pendientes", async () => {
    const { estado, guardar } = servidor([30, 0, 0]);
    const enviar = serializarGuardados(guardar);
    await Promise.all([enviar("EXP-1", "1"), enviar("EXP-1", "2"), enviar("EXP-1", "3")]);
    expect(estado.llamadas).toEqual(["1", "3"]);
    expect(estado.final).toBe("3");
  });

  it("las claves distintas no se esperan entre sí", async () => {
    const { estado, guardar } = servidor([30, 0]);
    const enviar = serializarGuardados(guardar);
    await Promise.all([enviar("A", "a"), enviar("B", "b")]);
    expect(estado.maxEnVuelo).toBe(2);
  });

  it("un fallo no impide enviar el estado más reciente y se informa si es el último", async () => {
    let n = 0;
    const recibidos: string[] = [];
    const enviar = serializarGuardados(async (_c, v: string) => {
      recibidos.push(v);
      if (n++ === 0) throw new Error("red");
    });
    const a = enviar("A", "1");
    const b = enviar("A", "2");
    await expect(Promise.all([a, b])).resolves.toBeDefined();
    expect(recibidos).toEqual(["1", "2"]);
    await expect(enviar("A", "3")).resolves.toBeUndefined();
    const fallar = serializarGuardados(async () => {
      throw new Error("red");
    });
    await expect(fallar("A", "x")).rejects.toThrow("red");
  });
});

describe("vaciarEsperas", () => {
  it("envía ya cada guardado que esperaba su turno, una sola vez, y deja de esperar", () => {
    const esperas = new Map<string, number>([
      ["EXP-8", 1],
      ["EXP-14", 2],
    ]);
    const enviados: string[] = [];
    vaciarEsperas(esperas, (id) => {
      enviados.push(id);
      esperas.delete(id); // como hace el envío real al cancelar su temporizador
    });
    expect(enviados).toEqual(["EXP-8", "EXP-14"]);
    expect(esperas.size).toBe(0);
    vaciarEsperas(esperas, (id) => enviados.push(id));
    expect(enviados).toHaveLength(2);
  });

  it("sin guardados pendientes no envía nada", () => {
    const enviados: string[] = [];
    vaciarEsperas(new Map(), (id) => enviados.push(id));
    expect(enviados).toEqual([]);
  });

  it("el envío del vaciado respeta el orden por función: no adelanta a uno en vuelo", async () => {
    const { estado, guardar } = servidor([30, 0]);
    const enviar = serializarGuardados(guardar);
    const enVuelo = enviar("EXP-8", "decision");
    const esperas = new Map([["EXP-8", 1]]);
    vaciarEsperas(esperas, (id) => void enviar(id, "decision+comentario"));
    await enVuelo;
    await new Promise((r) => setTimeout(r, 60));
    expect(estado.llamadas).toEqual(["decision", "decision+comentario"]);
    expect(estado.maxEnVuelo).toBe(1);
    expect(estado.final).toBe("decision+comentario");
  });
});
