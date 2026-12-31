import { connect } from "node:net";
import { expect } from "@playwright/test";
import { guardarSalida, test, titulo } from "./ayudas.js";

test(titulo("ED01"), async ({ servidor }) => {
  const peticion =
    "GET http://web.invalid/api/me HTTP/1.1\r\nHost: web.invalid\r\nConnection: close\r\n\r\n";
  const respuesta = await new Promise<string>((resolve, reject) => {
    const socket = connect(servidor.puerto, "127.0.0.1", () => socket.write(peticion));
    let texto = "";
    socket.setEncoding("utf8");
    socket.on("data", (trozo) => {
      texto += trozo;
    });
    socket.on("end", () => resolve(texto));
    socket.on("error", reject);
  });
  guardarSalida("ED01", `${peticion}${respuesta}\n`);
  const [cabeceras = "", cuerpo = ""] = respuesta.split("\r\n\r\n");
  expect(cabeceras.split("\r\n")[0]).toBe("HTTP/1.1 401 Unauthorized");
  expect(JSON.parse(cuerpo)).toEqual({ error: "Sesión no iniciada." });
});
