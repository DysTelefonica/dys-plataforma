/*
 * Pide un texto sin enseñarlo: la terminal en modo directo, sin eco, y nada de lo tecleado se escribe. Solo se
 * llama con una terminal de verdad. Pase lo que pase (Intro, Ctrl+C, Ctrl+D, la entrada que se cierra) la terminal
 * queda como estaba.
 */

export type EntradaTerminal = {
  setRawMode(modo: boolean): unknown;
  setEncoding(codificacion: "utf8"): unknown;
  resume(): unknown;
  pause(): unknown;
  on(evento: "data", oyente: (trozo: string) => void): unknown;
  on(evento: "end" | "close", oyente: () => void): unknown;
  off(evento: "data", oyente: (trozo: string) => void): unknown;
  off(evento: "end" | "close", oyente: () => void): unknown;
};

export function leerOculto(
  entrada: EntradaTerminal,
  salida: { write(texto: string): unknown },
  pregunta: string,
): Promise<string> {
  return new Promise((resolver, rechazar) => {
    let texto = "";
    // Una secuencia de teclas especiales (las flechas): ESC, `[` y lo que sigue hasta una letra no se escribe.
    let secuencia: "no" | "esc" | "csi" = "no";
    const cancelar = () =>
      terminar(() => rechazar(new Error("Se ha cancelado la entrada del token.")));

    const alDato = (trozo: string) => {
      for (const letra of trozo) {
        if (secuencia === "esc") {
          secuencia = letra === "[" ? "csi" : "no";
          continue;
        }
        if (secuencia === "csi") {
          if (letra >= "@" && letra <= "~") secuencia = "no";
          continue;
        }
        if (letra === "\u001b") secuencia = "esc";
        else if (letra === "\r" || letra === "\n") return terminar(() => resolver(texto));
        else if (letra === "\u0003") return cancelar();
        else if (letra === "\u0004" && texto === "") return cancelar();
        else if (letra === "\u007f" || letra === "\b") texto = [...texto].slice(0, -1).join("");
        else if (letra >= " ") texto += letra;
      }
    };
    const alCerrar = () => cancelar();

    function terminar(accion: () => void) {
      entrada.off("data", alDato);
      entrada.off("end", alCerrar);
      entrada.off("close", alCerrar);
      entrada.setRawMode(false);
      entrada.pause();
      salida.write("\n");
      accion();
    }

    salida.write(pregunta);
    entrada.setRawMode(true);
    entrada.setEncoding("utf8");
    entrada.on("data", alDato);
    entrada.on("end", alCerrar);
    entrada.on("close", alCerrar);
    entrada.resume();
  });
}
