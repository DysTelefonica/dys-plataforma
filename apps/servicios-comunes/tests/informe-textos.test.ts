import { expect, it } from "vitest";
import { ejecutar } from "../src/cli/ejecutar.js";
import type { Informe } from "../src/shared/informe.js";

const cifras = {
  hechas: 0,
  hechasSinFicha: 0,
  enCurso: 0,
  planificadas: 0,
  propuestas: 0,
  retrasadas: 0,
};
const informe = (nombre: string): Informe => ({
  version: 1,
  generadoEn: "2026-12-15T10:00:00Z",
  hoy: "2026-12-15",
  periodo: { desde: "2026-12-01", hasta: "2026-12-15" },
  aplicaciones: [{ clave: "alfa", nombre }],
  nombresIncluidos: true,
  trazabilidadIncluida: false,
  resumen: { ...cifras, total: 0, descartadas: 0, creadas: 0, sinAsignar: 0 },
  hecho: [],
  enCurso: [],
  loQueFalta: { planificadas: [], propuestas: [] },
  retrasadas: [],
  semanas: [],
  porAplicacion: [{ ...cifras, clave: "alfa", nombre, total: 0, descartadas: 0, semanas: [] }],
  porSolicitante: [{ ...cifras, nombre }],
  porResolutor: null,
});

async function salida(nombre: string, opciones: string[] = []) {
  let out = "";
  let err = "";
  const codigo = await ejecutar(["informe", "--nombres", ...opciones], {
    env: {
      DESARROLLO_URL: "https://ejemplo.invalid/desarrollo",
      DESARROLLO_CLIENT_ID: "ia-prueba",
      DESARROLLO_CLIENT_SECRET: "secreto-de-prueba",
    },
    fetch: async (url) =>
      new Response(
        JSON.stringify(
          String(url).endsWith("/api/token") ? { access_token: "token-prueba" } : informe(nombre),
        ),
        { status: 200 },
      ),
    out: (texto) => {
      out += texto;
    },
    err: (texto) => {
      err += texto;
    },
    ahora: () => new Date("2026-12-15T10:00:00Z"),
    variablesCss: "",
  });
  return { codigo, out, err };
}

it("el informe conserva nombres sencillos", async () => {
  const r = await salida("Aplicación de prueba");
  expect(r.codigo).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toContain("| Aplicación de prueba | 0 | 0 | 0 | 0 | 0 |");
});

it("el informe muestra signos y etiquetas como texto", async () => {
  const r = await salida("[Texto](https://ejemplo.invalid/x) <b>prueba</b> *nota* `dato` | &");
  expect(r.codigo).toBe(0);
  expect(r.err).toBe("");
  expect(r.out).toContain(
    "\\[Texto\\]\\(https://ejemplo.invalid/x\\) &lt;b&gt;prueba&lt;/b&gt; \\*nota\\* \\`dato\\` \\| &amp;",
  );
});

it("el informe JSON conserva los datos y presenta el texto aparte", async () => {
  const nombre = "[Texto](https://ejemplo.invalid/x) <b>prueba</b>";
  const r = await salida(nombre, ["--json"]);
  expect(r.codigo).toBe(0);
  expect(JSON.parse(r.out).aplicaciones).toEqual([{ clave: "alfa", nombre }]);
  expect(r.err).toContain("\\[Texto\\]\\(https://ejemplo.invalid/x\\) &lt;b&gt;prueba&lt;/b&gt;");
});
