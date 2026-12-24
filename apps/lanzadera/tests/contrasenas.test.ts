import { describe, expect, it } from "vitest";
import { contrasenaDebil } from "../src/shared/contrasenas.js";
import { contrasenaNueva } from "./helpers.js";

describe("contraseñas fáciles de adivinar", () => {
  it.each([
    ["una palabra común con adornos", "Contraseña2026!"],
    ["dos palabras comunes", "admin-password"],
    ["el nombre de la aplicación", "MiLanzadera-x7Kq2vTz"],
    ["una secuencia de números", "123456789012"],
    ["una secuencia al revés", "0987654321zyx"],
    ["una fila del teclado", "qwertyuiop12"],
    ["un zigzag del teclado", "1q2w3e4r5t6y"],
    ["columnas del teclado", "1qaz2wsx3edc"],
    ["un carácter repetido", "aaaaaaaaaaaa"],
    ["un trozo repetido", "xk7xk7xk7xk7"],
  ])("rechaza %s", (_caso, password) => {
    expect(contrasenaDebil(password)).toBe(true);
  });

  it.each([
    ["una frase", "tortuga lenta bajo el puente"],
    ["una frase con una palabra común", "mi clave la guarda un búho"],
    ["una frase con palabras que contienen secuencias", "estudio nuestro hijo entre tres puertas"],
    ["una aleatoria de 12", "T7#mWq9!zRb4"],
    ["las aleatorias de las pruebas", contrasenaNueva()],
  ])("admite %s", (_caso, password) => {
    expect(contrasenaDebil(password)).toBe(false);
  });

  it("rechaza la que contiene el correo de la persona, y solo para ella", () => {
    const password = "Persona.Prueba24-T7#mWq9!zRb4";
    expect(contrasenaDebil(password, "persona.prueba24@ejemplo.invalid")).toBe(true);
    expect(contrasenaDebil(password, "otra@ejemplo.invalid")).toBe(false);
  });

  it("las partes del correo cuentan como palabras comunes", () => {
    expect(contrasenaDebil("persona-T7#mWq", "persona.prueba24@ejemplo.invalid")).toBe(true);
  });
});
