import { describe, expect, it } from "vitest";
import { ErrorApi, mensajeDe, mensajeError, SIN_CONEXION } from "./errores";

describe("mensajeError", () => {
  it("usa la frase del servidor y dice que no se ha cambiado nada", () => {
    expect(mensajeError(409, "La ronda ya tiene su ficha de prueba.", true)).toBe(
      "La ronda ya tiene su ficha de prueba. No se ha cambiado nada.",
    );
    expect(
      mensajeError(422, "Hace falta al menos una PR vinculada para pasar a prueba.", true),
    ).toContain("No se ha cambiado nada.");
  });

  it("una lectura rechazada no afirma que no se cambió nada", () => {
    expect(mensajeError(404, undefined, false)).not.toContain("No se ha cambiado nada");
  });

  it("sin respuesta: en lectura es la conexión; en escritura no se sabe si se guardó", () => {
    expect(mensajeError(0, undefined, false)).toBe(SIN_CONEXION);
    const e = mensajeError(0, undefined, true);
    expect(e).toContain("no se sabe si el cambio se guardó");
    expect(e).not.toContain("No se ha cambiado nada");
  });

  it("explica por separado el tamaño, el tipo, la sesión y la confirmación", () => {
    expect(mensajeError(413, undefined, true)).toContain("5 MB");
    expect(mensajeError(415, undefined, true)).toContain("PNG o JPEG");
    expect(mensajeError(401, undefined, false)).toMatch(/sesión.*recargue la página/);
    expect(mensajeError(401, undefined, true)).toContain("No se ha cambiado nada.");
    expect(mensajeError(428, undefined, true)).toContain("confirmar");
  });

  it("un error del servidor no se atribuye a la persona", () => {
    expect(mensajeError(500, undefined, true)).toContain("El servidor ha fallado.");
  });

  it("mensajeDe toma el texto de un ErrorApi y trata lo demás como corte", () => {
    expect(mensajeDe(new ErrorApi(409, "x"), true)).toBe("x");
    expect(mensajeDe(new TypeError("fetch"), false)).toBe(SIN_CONEXION);
  });
});
