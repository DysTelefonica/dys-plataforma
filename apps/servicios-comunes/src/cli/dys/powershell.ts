import { spawn } from "node:child_process";

/*
 * Corre un guion fijo de PowerShell: va a la vista en `-Command` (una orden codificada la bloquean muchos
 * antivirus) y los datos entran por la entrada estándar, una línea cada uno. Quien lo llama codifica en base64 lo
 * que cruza, así la codificación de la consola no puede estropearlo, y decide qué mensaje enseñar si falla. Un dato
 * nunca va en los argumentos, en el entorno, en un fichero ni en un error: uno de ellos es el token.
 */

const ESPERA_MS = 30_000;

/** PowerShell no ha respondido bien (no está, tardó demasiado o el guion falló). No lleva ningún dato. */
export class ErrorPowerShell extends Error {}

export function correrPowerShell(guion: string, lineas: string[]): Promise<string> {
  const raiz = process.env.SystemRoot;
  const programa = raiz
    ? `${raiz}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : "powershell.exe";
  return new Promise((resolver, rechazar) => {
    let salida = "";
    let terminado = false;
    const fin = (accion: () => void) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(reloj);
      accion();
    };
    const hijo = spawn(programa, ["-NoProfile", "-NonInteractive", "-Command", guion], {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    const reloj = setTimeout(() => {
      hijo.kill();
      fin(() => rechazar(new ErrorPowerShell("tiempo agotado")));
    }, ESPERA_MS);
    hijo.stdout.setEncoding("ascii");
    hijo.stdout.on("data", (trozo: string) => {
      salida += trozo;
    });
    hijo.on("error", () => fin(() => rechazar(new ErrorPowerShell("no se pudo ejecutar"))));
    hijo.on("close", (codigo) =>
      fin(() =>
        codigo === 0
          ? resolver(salida.trim())
          : rechazar(new ErrorPowerShell(`terminó con el código ${codigo}`)),
      ),
    );
    hijo.stdin.on("error", () => {});
    hijo.stdin.end(`${lineas.join("\n")}\n`);
  });
}
