import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY, validarAplicaciones } from "../src/server/aplicaciones-legacy.js";

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), "utf8");

describe("config/aplicaciones.json (S2)", () => {
  it("lista cada clave de la web con su idaplicacion, y no mapea el 21", () => {
    expect(Object.fromEntries(APLICACIONES_LEGACY.map((a) => [a.clave, a.idaplicacion]))).toEqual({
      riesgos: 5,
      brass: 6,
      nc: 8,
      registros: 10,
      seguridad: 16,
      hps: 17,
      contratos: 18,
      expedientes: 19,
      "agedys-eco": 2,
      "agedys-tec": 3,
      "solicitudes-hps": 22,
      condor: 23,
    });
    expect(APLICACIONES_LEGACY.map((a) => a.clave)).not.toContain("apgedys");
  });

  it("acepta una lista válida", () => {
    expect(validarAplicaciones([{ clave: "a", idaplicacion: 1 }])).toEqual([
      { clave: "a", idaplicacion: 1 },
    ]);
  });

  it.each([
    [
      "claves repetidas",
      [
        { clave: "a", idaplicacion: 1 },
        { clave: "a", idaplicacion: 2 },
      ],
    ],
    [
      "ids repetidos",
      [
        { clave: "a", idaplicacion: 1 },
        { clave: "b", idaplicacion: 1 },
      ],
    ],
    ["un id no entero", [{ clave: "a", idaplicacion: 1.5 }]],
    ["un id no positivo", [{ clave: "a", idaplicacion: 0 }]],
    ["una clave vacía", [{ clave: "", idaplicacion: 1 }]],
    ["un campo de más", [{ clave: "a", idaplicacion: 1, nombre: "x" }]],
    ["algo que no es una lista", { a: 1 }],
  ])("rechaza %s", (_caso, datos) => {
    expect(() => validarAplicaciones(datos)).toThrow();
  });

  it("la imagen incluye el fichero", () => {
    expect(leer("../Dockerfile")).toMatch(
      /COPY --from=build \/app\/apps\/lanzadera\/config \.\/config/,
    );
  });

  it('MIGRAR_REPLICA vale "1" en cada servicio que ejecuta migrate.js', () => {
    // app (entrypoint) y alta-admin.
    expect(leer("../compose.yml").match(/MIGRAR_REPLICA: "1"/g)).toHaveLength(2);
  });
});
