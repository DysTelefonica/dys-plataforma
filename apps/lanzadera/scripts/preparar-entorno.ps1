# Prepara el fichero .env local de la Lanzadera: pregunta los datos de la persona
# administradora y genera los secretos que falten. El fichero no se sube nunca: git lo ignora
# y el script se niega a escribirlo si no es asi.
#
# Uso, desde apps/lanzadera:
#   .\scripts\preparar-entorno.ps1
#   docker compose up -d --build
#   docker compose run --rm alta-admin
#
# Se puede repetir: conserva los secretos que ya existan y cambia solo los datos de la persona.
# Solo el usuario actual tendra acceso al fichero generado en Windows.
# Windows PowerShell 5.1. El fichero es ASCII a proposito (5.1 lee sin BOM como ANSI).

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$App = Split-Path -Parent $PSScriptRoot
$Ruta = Join-Path $App '.env'

function Fallar([string]$Mensaje) {
    Write-Host "No se ha escrito nada. $Mensaje" -ForegroundColor Red
    exit 1
}

& git -C $App check-ignore -q -- $Ruta
if ($LASTEXITCODE -ne 0) { Fallar 'git no ignora el fichero .env: podria subirse al repositorio.' }

function NuevoSecreto {
    $b = New-Object byte[] 36
    $g = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $g.GetBytes($b) } finally { $g.Dispose() }
    [Convert]::ToBase64String($b) -replace '[+/=]', ''
}

function LeerOculto([string]$Texto) {
    $s = Read-Host $Texto -AsSecureString
    $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}

# Valores que ya hubiera: los secretos se conservan, porque la base ya creada usa el suyo.
$valores = [ordered]@{}
if (Test-Path -LiteralPath $Ruta) {
    if ((Get-Item -Force -LiteralPath $Ruta).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        Fallar 'El destino debe ser un fichero local, no un enlace.'
    }
    foreach ($l in [IO.File]::ReadAllLines($Ruta)) {
        if ($l -match '^\s*([A-Z_][A-Z0-9_]*)\s*=(.*)$') { $valores[$Matches[1]] = $Matches[2].Trim().Trim("'") }
    }
}

$correo = (Read-Host 'Correo de la persona administradora').Trim().ToLowerInvariant()
if ($correo -notmatch '^[^@\s'']+@[^@\s'']+\.[^@\s'']+$') { Fallar 'El correo no es valido.' }
$nombre = (Read-Host 'Nombre y apellidos').Trim()
if (-not $nombre -or $nombre.Contains("'")) { Fallar 'El nombre no puede estar vacio ni llevar comillas simples.' }
$clave = LeerOculto 'Contrasena (12 caracteres o mas; no se muestra)'
if ($clave.Trim().Length -lt 12 -or $clave.Length -gt 200) { Fallar 'La contrasena debe tener entre 12 y 200 caracteres.' }
if ($clave.Contains("'") -or $clave.Contains('\')) { Fallar 'La contrasena no puede llevar comillas simples ni barras invertidas.' }
if ($clave -cne (LeerOculto 'Repite la contrasena')) { Fallar 'Las dos contrasenas no coinciden.' }

foreach ($s in 'POSTGRES_PASSWORD', 'SESSION_SECRET') {
    if (-not $valores.Contains($s) -or -not $valores[$s]) { $valores[$s] = NuevoSecreto }
}
$valores['LANZADERA_ADMIN_EMAIL'] = $correo
$valores['LANZADERA_ADMIN_NOMBRE'] = $nombre
$valores['LANZADERA_ADMIN_PASSWORD'] = $clave

# Entre comillas simples, docker compose toma cada valor tal cual (sin interpretar $).
$lineas = @($valores.Keys | ForEach-Object { "{0}='{1}'" -f $_, $valores[$_] })
# Aplicar los permisos antes de escribir los valores, tambien al repetir la preparacion.
$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().User
$permisos = [Security.AccessControl.FileSecurity]::new()
$permisos.SetAccessRuleProtection($true, $false)
$permisos.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($usuario, 'FullControl', 'Allow'))
if (-not (Test-Path -LiteralPath $Ruta)) {
    [IO.File]::Open($Ruta, 'CreateNew', 'Write', 'None').Dispose()
}
$archivo = [IO.FileInfo]::new($Ruta)
if ($PSVersionTable.PSEdition -eq 'Core') {
    [IO.FileSystemAclExtensions]::SetAccessControl($archivo, $permisos)
} else {
    $archivo.SetAccessControl($permisos)
}
[IO.File]::WriteAllLines($Ruta, $lineas, (New-Object Text.UTF8Encoding($false)))

Write-Host 'Fichero .env preparado. Siguiente:'
Write-Host '  docker compose up -d --build'
Write-Host '  docker compose run --rm alta-admin'
Write-Host 'Despues, entra en http://localhost:8000 y borra LANZADERA_ADMIN_PASSWORD del fichero.'
