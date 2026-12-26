import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ejecutar } from "../src/cli/ejecutar.js";

/* Lo que baja `ver --descargar` se queda en la carpeta pedida, diga lo que diga el servidor. */

let raiz: string;
beforeEach(() => {
  raiz = mkdtempSync(join(tmpdir(), "cli-descarga-"));
  mkdirSync(join(raiz, "a", "b"), { recursive: true });
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

const RETIRADO = "2026-12-16T09:30:00.000Z";

/**
 * Un servidor inventado cuya única tarea tiene pantallazos con esos identificadores; `retirados` son los que se han
 * retirado y `entretanto`, los que se retiran después de leer la tarea.
 */
async function correr(
  args: string[],
  ids: unknown[],
  retirados: unknown[] = [],
  entretanto: unknown[] = [],
  motivo = "El pantallazo se ha retirado.",
) {
  const pedidas: string[] = [];
  let out = "";
  let err = "";
  const json = (cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), { headers: { "content-type": "application/json" } });
  const codigo = await ejecutar(args, {
    env: {
      DESARROLLO_URL: "https://servidor.example/desarrollo",
      DESARROLLO_CLIENT_ID: "ia-lector",
      DESARROLLO_CLIENT_SECRET: "secreto-de-ejemplo-0123456789",
    },
    fetch: async (u) => {
      const ruta = String(u).replace("https://servidor.example/desarrollo", "");
      if (ruta === "/api/token") return json({ access_token: "token-de-ejemplo" });
      if (ruta !== "/api/tareas/1") {
        pedidas.push(ruta);
        if (entretanto.some((id) => ruta.endsWith(`/pantallazos/${id}`))) {
          return new Response(JSON.stringify({ error: motivo }), {
            status: 404,
          });
        }
        return new Response("imagen");
      }
      return json({
        id: 1,
        codigo: "DES-0001",
        aplicacion: "alfa",
        titulo: "T",
        descripcion: "D",
        pantalla: "",
        columna: "backlog",
        ronda: null,
        autor: "Persona Prueba01",
        creadaEn: "2026-12-01T10:00:00.000Z",
        fechaPrevista: null,
        fechaRealizacion: null,
        solicitantes: ["Persona Prueba01"],
        resolutores: [],
        rondas: [],
        movimientos: [],
        pantallazos: ids.map((id) => ({
          id,
          ronda: null,
          tipo: "image/png",
          bytes: 6,
          retiradoEn: retirados.includes(id) ? RETIRADO : null,
        })),
      });
    },
    out: (t) => {
      out += t;
    },
    err: (t) => {
      err += t;
    },
    ahora: () => new Date("2026-12-15T10:00:00.000Z"),
    variablesCss: "",
  });
  return { codigo, out, err, pedidas };
}

const descargar = (ids: unknown[], retirados: unknown[] = [], entretanto: unknown[] = []) =>
  correr(["ver", "1", "--descargar", join(raiz, "a", "b", "bajadas")], ids, retirados, entretanto);

/** Todos los ficheros que han quedado, estén donde estén. */
const ficheros = () =>
  readdirSync(raiz, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.name);

describe("ver --descargar", () => {
  it("guarda cada pantallazo en la carpeta, con su número", async () => {
    const r = await descargar([7, 12]);
    expect(r.codigo).toBe(0);
    const carpeta = join(raiz, "a", "b", "bajadas");
    expect(readdirSync(carpeta).sort()).toEqual([
      "DES-0001-pantallazo-12.png",
      "DES-0001-pantallazo-7.png",
    ]);
    expect(readFileSync(join(carpeta, "DES-0001-pantallazo-7.png"), "utf8")).toBe("imagen");
  });

  it.each(["x/../../../fuera", "x\\..\\..\\..\\fuera", "../../1/ficha?", "7", 7.5, -1, 0, null])(
    "con el identificador %j no pide ni guarda nada, tampoco los buenos",
    async (id) => {
      const r = await descargar([7, id]);
      expect(r.codigo).toBe(1);
      expect(r.err).toContain(
        "El servidor ha enviado un pantallazo con un identificador no válido.",
      );
      expect(r.pedidas).toEqual([]);
      expect(ficheros()).toEqual([]);
      expect(existsSync(join(raiz, "a", "b", "bajadas"))).toBe(false);
    },
  );

  it("salta los retirados: no pide su dirección, guarda los demás y dice cuántos omitió", async () => {
    const r = await descargar([7, 12, 15], [12]);
    expect(r.codigo).toBe(0);
    expect(r.pedidas).toEqual(["/api/tareas/1/pantallazos/7", "/api/tareas/1/pantallazos/15"]);
    expect(readdirSync(join(raiz, "a", "b", "bajadas")).sort()).toEqual([
      "DES-0001-pantallazo-15.png",
      "DES-0001-pantallazo-7.png",
    ]);
    expect(r.out).toContain("Pantallazos guardados (2):");
    expect(r.out).toContain("Omitidos por estar retirados: 1.");
  });

  it("si todos están retirados no falla, no pide nada y lo dice", async () => {
    const r = await descargar([7, 12], [7, 12]);
    expect(r.codigo).toBe(0);
    expect(r.pedidas).toEqual([]);
    expect(ficheros()).toEqual([]);
    expect(r.out).toContain("No queda ningún pantallazo que bajar.");
    expect(r.out).not.toContain("La tarea no tiene pantallazos.");
    expect(r.out).toContain("Omitidos por estar retirados: 2.");
  });

  it("si uno se retira mientras se descarga, guarda los demás y lo cuenta como omitido", async () => {
    const r = await descargar([7, 12, 15], [], [12]);
    expect(r.codigo).toBe(0);
    expect(readdirSync(join(raiz, "a", "b", "bajadas")).sort()).toEqual([
      "DES-0001-pantallazo-15.png",
      "DES-0001-pantallazo-7.png",
    ]);
    expect(r.out).toContain("Omitidos por estar retirados: 1.");
  });

  it("cualquier otro 404 a media descarga sigue siendo un fallo", async () => {
    const orden = ["ver", "1", "--descargar", join(raiz, "a", "b", "bajadas")];
    const r = await correr(orden, [7, 12, 15], [], [12], "El pantallazo no existe.");
    expect(r.codigo).toBe(1);
    expect(r.err).toContain("El pantallazo no existe.");
    expect(r.out).not.toContain("Omitidos");
  });

  it("sin retirados no dice nada de ellos", async () => {
    const r = await descargar([7]);
    expect(r.out).not.toContain("retirados");
  });
});

describe("ver", () => {
  it("cuenta y lista solo los pantallazos que hay, y dice cuántos están retirados", async () => {
    const r = await correr(["ver", "1"], [7, 12, 15], [12]);
    expect(r.codigo).toBe(0);
    expect(r.out).toContain(
      "Pantallazos: 2 (ids 7, 15) · se bajan con --descargar <carpeta> · Retirados: 1",
    );
    expect(r.out).not.toContain("ids 7, 12");
    expect(r.pedidas).toEqual([]);
  });

  it("con todos retirados, ninguno disponible y cuántos se retiraron", async () => {
    const r = await correr(["ver", "1"], [7], [7]);
    expect(r.out).toContain("Pantallazos: 0 · Retirados: 1");
  });

  it("sin retirados, la línea es la de siempre", async () => {
    const r = await correr(["ver", "1"], [7, 12]);
    expect(r.out).toContain("Pantallazos: 2 (ids 7, 12) · se bajan con --descargar <carpeta>\n");
  });
});
