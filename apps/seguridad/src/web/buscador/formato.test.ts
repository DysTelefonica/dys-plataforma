import { describe, expect, it } from "vitest";
import { asuntoRelacion, textoOrigen, textoQuitarRelacion } from "./formato";

describe("texts of a relation", () => {
  it("tells which record is the origin, as seen from each of the two", () => {
    const otro = { tipoAlias: "Certificados", idRegistro: 7 };
    expect(textoOrigen({ ...otro, direccion: "origen" })).toBe(
      "Vinculado desde este registro, que es el origen",
    );
    expect(textoOrigen({ ...otro, direccion: "destino" })).toBe(
      "Vinculado hacia este registro. El origen es Certificados #7",
    );
  });

  it("tells a missing record apart from one without subject", () => {
    expect(asuntoRelacion({ asunto: "Prueba 01" })).toBe("Prueba 01");
    expect(asuntoRelacion({ asunto: null })).toBe("Sin asunto");
    expect(asuntoRelacion({ asunto: null, noEncontrado: true })).toBe(
      "No se encuentra este registro",
    );
  });

  it("explains what disappears when the relation is removed", () => {
    const nadaMas = "No se borra ningún registro ni documento adjunto.";
    expect(textoQuitarRelacion(false)).toBe(
      `La relación dejará de verse en los dos registros. ${nadaMas}`,
    );
    expect(textoQuitarRelacion(false, true)).toBe(
      `La relación dejará de verse en este registro. El otro ya no se encuentra. ${nadaMas}`,
    );
    const repetida =
      "Estos dos registros están relacionados más de una vez: se quitará solo esta relación y las demás se conservan.";
    expect(textoQuitarRelacion(true)).toBe(`${repetida} ${nadaMas}`);
    expect(textoQuitarRelacion(true, true)).toBe(
      `${repetida} El otro ya no se encuentra. ${nadaMas}`,
    );
  });
});
