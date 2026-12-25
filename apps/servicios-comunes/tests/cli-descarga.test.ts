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

/** Un servidor inventado cuya única tarea tiene pantallazos con esos identificadores. */
async function descargar(ids: unknown[]) {
  const pedidas: string[] = [];
  let out = "";
  let err = "";
  const json = (cuerpo: unknown) =>
    new Response(JSON.stringify(cuerpo), { headers: { "content-type": "application/json" } });
  const codigo = await ejecutar(["ver", "1", "--descargar", join(raiz, "a", "b", "bajadas")], {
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
        pantallazos: ids.map((id) => ({ id, ronda: null, tipo: "image/png", bytes: 6 })),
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
});
