import { spawn } from "node:child_process";
import type { Almacen } from "./tipos.js";

/*
 * El almacén de credenciales de Windows, por `powershell.exe` y un guion fijo que llama a CredWriteW, CredReadW y
 * CredDeleteW. La dirección va como nombre de usuario de la credencial y el token como su secreto.
 *
 * El token solo viaja por la entrada estándar de PowerShell al guardar y solo vuelve por su salida estándar al leer:
 * nunca en los argumentos, en el entorno, en un fichero ni en un error. Todo lo que cruza va en base64 de UTF-8, así
 * que la codificación de la consola (PowerShell 5.1 usa la del sistema) no puede estropearlo. Este fichero no importa
 * nada que no sea de Node, para poder probarse solo.
 */

const OBJETIVO = "dys";
const ESPERA_MS = 30_000;

/** Un fallo del almacén, con un mensaje que se puede enseñar tal cual: nunca lleva el token. */
export class ErrorAlmacen extends Error {}

const GUION = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DysCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredWrite(ref CREDENTIAL c, uint flags);
  [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredRead(string target, uint type, uint flags, out IntPtr c);
  [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredDelete(string target, uint type, uint flags);
  [DllImport("advapi32.dll")]
  static extern void CredFree(IntPtr buffer);

  public static void Save(string target, string user, string secret) {
    IntPtr blob = Marshal.StringToCoTaskMemUni(secret);
    try {
      CREDENTIAL c = new CREDENTIAL();
      c.Type = 1;
      c.TargetName = target;
      c.UserName = user;
      c.Persist = 2;
      c.CredentialBlobSize = (uint)(secret.Length * 2);
      c.CredentialBlob = blob;
      if (!CredWrite(ref c, 0)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    } finally {
      Marshal.ZeroFreeCoTaskMemUnicode(blob);
    }
  }

  public static string[] Load(string target) {
    IntPtr p;
    if (!CredRead(target, 1, 0, out p)) {
      int e = Marshal.GetLastWin32Error();
      if (e == 1168) return null;
      throw new System.ComponentModel.Win32Exception(e);
    }
    try {
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      string secret = c.CredentialBlobSize == 0 ? "" : Marshal.PtrToStringUni(c.CredentialBlob, (int)(c.CredentialBlobSize / 2));
      return new string[] { c.UserName, secret };
    } finally {
      CredFree(p);
    }
  }

  public static bool Remove(string target) {
    if (CredDelete(target, 1, 0)) return true;
    int e = Marshal.GetLastWin32Error();
    if (e == 1168) return false;
    throw new System.ComponentModel.Win32Exception(e);
  }
}
'@
function D([string]$s) { [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
function E([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
try {
  $op = [Console]::In.ReadLine()
  $target = D ([Console]::In.ReadLine())
  if ($op -eq 'guardar') {
    $user = D ([Console]::In.ReadLine())
    $secret = D ([Console]::In.ReadLine())
    [DysCred]::Save($target, $user, $secret)
    [Console]::Out.Write('OK')
  } elseif ($op -eq 'leer') {
    $r = [DysCred]::Load($target)
    if ($r -eq $null) {
      [Console]::Out.Write('NINGUNO')
    } else {
      $u = $r[0]
      $s = $r[1]
      [Console]::Out.Write('OK ' + (E $u) + ' ' + (E $s))
    }
  } elseif ($op -eq 'quitar') {
    if ([DysCred]::Remove($target)) { [Console]::Out.Write('OK') } else { [Console]::Out.Write('NINGUNO') }
  } else {
    exit 3
  }
} catch {
  [Console]::Error.Write('fallo')
  exit 1
}
`;

const base64 = (texto: string): string => Buffer.from(texto, "utf8").toString("base64");
const desdeBase64 = (texto: string): string => Buffer.from(texto, "base64").toString("utf8");

type Opciones = {
  /** El nombre de la credencial; las pruebas usan uno al azar. */
  objetivo?: string;
  plataforma?: string;
};

export function crearAlmacenWindows(opciones: Opciones = {}): Almacen {
  const objetivo = opciones.objetivo ?? OBJETIVO;
  const plataforma = opciones.plataforma ?? process.platform;

  function correr(lineas: string[]): Promise<string> {
    if (plataforma !== "win32") {
      return Promise.reject(
        new ErrorAlmacen(
          "Este equipo no es Windows: dys solo guarda el token en el almacén de credenciales de Windows y no lo guarda en ningún fichero.",
        ),
      );
    }
    const raiz = process.env.SystemRoot;
    const programa = raiz
      ? `${raiz}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
      : "powershell.exe";
    return new Promise((resolver, rechazar) => {
      const fallo = () =>
        new ErrorAlmacen(
          "No se ha podido usar el almacén de credenciales de Windows (PowerShell no ha respondido bien).",
        );
      let salida = "";
      let terminado = false;
      const fin = (accion: () => void) => {
        if (terminado) return;
        terminado = true;
        clearTimeout(reloj);
        accion();
      };
      const hijo = spawn(
        programa,
        // El guion va a la vista, sin codificar: una orden codificada la bloquean muchos antivirus.
        ["-NoProfile", "-NonInteractive", "-Command", GUION],
        { stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
      );
      const reloj = setTimeout(() => {
        hijo.kill();
        fin(() => rechazar(fallo()));
      }, ESPERA_MS);
      hijo.stdout.setEncoding("ascii");
      hijo.stdout.on("data", (trozo: string) => {
        salida += trozo;
      });
      hijo.on("error", () => fin(() => rechazar(fallo())));
      hijo.on("close", (codigo) =>
        fin(() => (codigo === 0 ? resolver(salida.trim()) : rechazar(fallo()))),
      );
      hijo.stdin.on("error", () => {});
      hijo.stdin.end(`${lineas.join("\n")}\n`);
    });
  }

  return {
    async leer() {
      const r = await correr(["leer", base64(objetivo)]);
      if (r === "NINGUNO") return undefined;
      const [ok, direccion, token] = r.split(" ");
      if (ok !== "OK" || direccion === undefined || token === undefined) {
        throw new ErrorAlmacen(
          "El almacén de credenciales de Windows ha respondido algo inesperado.",
        );
      }
      return { direccion: desdeBase64(direccion), token: desdeBase64(token) };
    },
    async guardar(credencial) {
      const r = await correr([
        "guardar",
        base64(objetivo),
        base64(credencial.direccion),
        base64(credencial.token),
      ]);
      if (r !== "OK") {
        throw new ErrorAlmacen(
          "El almacén de credenciales de Windows no ha guardado la credencial.",
        );
      }
    },
    async quitar() {
      const r = await correr(["quitar", base64(objetivo)]);
      return r === "OK";
    },
  };
}
