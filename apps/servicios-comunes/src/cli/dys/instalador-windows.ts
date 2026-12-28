import { join } from "node:path";
import { ErrorInstalador } from "./instalar.js";
import { correrPowerShell, ErrorPowerShell } from "./powershell.js";
import type { Instalador, PathUsuario } from "./tipos.js";

/*
 * El `Path` del usuario en el registro de Windows (`HKCU\Environment`, valor `Path`), por `powershell.exe` y un
 * guion fijo. Se lee sin expandir las %VARIABLES% y se escribe del mismo tipo que tenía (String o ExpandString): leerlo
 * con las variables expandidas y volver a escribirlo las dejaría fijas. Tras escribir se avisa a las ventanas
 * abiertas (WM_SETTINGCHANGE) para que las nuevas vean el cambio. Un valor que no es texto no se toca.
 *
 * La clave y el nombre del valor se pueden cambiar para que las pruebas no toquen nunca el `Path` de verdad.
 */

const CLAVE = "Environment";
const VALOR = "Path";

const GUION = `
$ErrorActionPreference = 'Stop'
function D([string]$s) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
function E([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
try {
  $op = [Console]::In.ReadLine()
  $clave = D ([Console]::In.ReadLine())
  $nombre = D ([Console]::In.ReadLine())
  if ($op -eq 'leer') {
    $k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($clave, $false)
    if ($k -eq $null) {
      [Console]::Out.Write('NINGUNO')
    } else {
      try {
        $v = $k.GetValue($nombre, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if ($v -eq $null) {
          [Console]::Out.Write('NINGUNO')
        } else {
          $t = $k.GetValueKind($nombre).ToString()
          if ($t -ne 'String' -and $t -ne 'ExpandString') { exit 4 }
          [Console]::Out.Write('OK ' + $t + ' ' + (E $v))
        }
      } finally {
        $k.Close()
      }
    }
  } elseif ($op -eq 'escribir') {
    $tipo = [Console]::In.ReadLine()
    $nuevo = D ([Console]::In.ReadLine())
    if ($tipo -ne 'String' -and $tipo -ne 'ExpandString') { exit 3 }
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DysEntorno {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint msg, UIntPtr wParam, string lParam, uint flags, uint timeout, out UIntPtr result);
  public static void Avisar() {
    UIntPtr r;
    SendMessageTimeout((IntPtr)0xffff, 0x1A, UIntPtr.Zero, "Environment", 2, 5000, out r);
  }
}
'@
    $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($clave)
    try {
      $k.SetValue($nombre, $nuevo, [Microsoft.Win32.RegistryValueKind]$tipo)
    } finally {
      $k.Close()
    }
    [DysEntorno]::Avisar()
    [Console]::Out.Write('OK')
  } else {
    exit 3
  }
} catch {
  [Console]::Error.Write('fallo')
  exit 1
}
`;

const base64 = (texto: string): string => Buffer.from(texto, "utf8").toString("base64");

type Opciones = {
  /** La carpeta de instalación; por defecto, `%LOCALAPPDATA%\Programs\dys`. */
  carpeta?: string;
  /** La clave bajo `HKEY_CURRENT_USER`; las pruebas usan una al azar. */
  clave?: string;
  valor?: string;
  plataforma?: string;
};

export function crearInstaladorWindows(opciones: Opciones = {}): Instalador {
  const clave = opciones.clave ?? CLAVE;
  const valor = opciones.valor ?? VALOR;
  const plataforma = opciones.plataforma ?? process.platform;
  const local = process.env.LOCALAPPDATA;
  const carpeta = opciones.carpeta ?? (local ? join(local, "Programs", "dys") : "");

  async function correr(lineas: string[]): Promise<string> {
    if (plataforma !== "win32")
      throw new ErrorInstalador("Este equipo no es Windows: dys solo se instala en Windows.");
    try {
      return await correrPowerShell(GUION, [
        lineas[0] as string,
        base64(clave),
        base64(valor),
        ...lineas.slice(1),
      ]);
    } catch (e) {
      if (e instanceof ErrorPowerShell)
        throw new ErrorInstalador("No se ha podido usar el registro de Windows para el Path.");
      throw e;
    }
  }

  return {
    carpeta,
    async leerPath() {
      const r = await correr(["leer"]);
      if (r === "NINGUNO") return undefined;
      const [ok, tipo, texto = ""] = r.split(" ");
      if (ok !== "OK" || (tipo !== "String" && tipo !== "ExpandString")) {
        throw new ErrorInstalador("El registro de Windows ha respondido algo inesperado.");
      }
      return { valor: Buffer.from(texto, "base64").toString("utf8"), tipo };
    },
    async escribirPath(path: PathUsuario) {
      const r = await correr(["escribir", path.tipo, base64(path.valor)]);
      if (r !== "OK") throw new ErrorInstalador("El registro de Windows no ha guardado el Path.");
    },
  };
}
