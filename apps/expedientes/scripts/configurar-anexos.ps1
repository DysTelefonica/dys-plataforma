<#
.SYNOPSIS
  Añade o actualiza en un fichero de entorno las variables de la pestaña Anexos:
  ANEXOS_ALMACEN, ANEXOS_FS_RAIZ y ANEXOS_MAX_MB (src/server/config.ts).

.DESCRIPTION
  Pregunta cada valor, lo valida con las mismas reglas que el servidor y lo escribe en el fichero
  (por defecto, el .env de la aplicación). Si la variable ya está, sustituye su línea; si no,
  la añade al final. No muestra nunca el contenido del fichero ni los valores que ya tenía, y no toca
  ninguna otra variable. Escribe primero en un temporal y después lo sustituye, así que un fallo no deja
  el fichero a medias.

  Reglas (config.ts y README):
    - ANEXOS_ALMACEN: «fs» activa los anexos; «no» los desactiva (quita ANEXOS_ALMACEN y ANEXOS_FS_RAIZ: la app
      arranca y lo avisa en el log).
    - ANEXOS_FS_RAIZ: obligatoria con «fs»; la carpeta debe existir (la web nunca la crea). En desarrollo,
      una carpeta propia, nunca la de producción; la propuesta por defecto está fuera del repositorio
      (%LOCALAPPDATA%\expedientes-web\anexos).
    - ANEXOS_MAX_MB: entero de 1 a 10240; 50 por defecto.

.PARAMETER Fichero
  Fichero de entorno que se actualiza. Git debe ignorarlo. Por defecto, .env en la raíz de la aplicación.

.EXAMPLE
  pwsh -File scripts/configurar-anexos.ps1
  pwsh -File scripts/configurar-anexos.ps1 -Fichero .env.local
#>
[CmdletBinding()]
param(
  [string]$Fichero = (Join-Path (Split-Path -Parent $PSScriptRoot) ".env")
)

$ErrorActionPreference = "Stop"

$Fichero = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Fichero)
& git -C (Split-Path -Parent $Fichero) check-ignore -q -- $Fichero
if ($LASTEXITCODE -ne 0) { throw "Git debe ignorar el fichero de entorno. No se ha escrito nada." }

function Preguntar([string]$texto, [string]$defecto) {
  $sufijo = if ($defecto) { " [$defecto]" } else { "" }
  $valor = Read-Host "$texto$sufijo"
  if ([string]::IsNullOrWhiteSpace($valor)) { return $defecto }
  return $valor.Trim()
}

Write-Host "Configuración de anexos en: $Fichero"
Write-Host ""

# 1. Almacén
while ($true) {
  $almacen = Preguntar "ANEXOS_ALMACEN («fs» para activar los anexos; «no» para desactivarlos)" "fs"
  if ($almacen -eq "fs" -or $almacen -eq "no") { break }
  Write-Host "  Solo se admite «fs» o «no»." -ForegroundColor Yellow
}

$raiz = ""
$maxMb = "50"
if ($almacen -eq "fs") {
  # 2. Carpeta raíz
  $porDefecto = Join-Path $env:LOCALAPPDATA "expedientes-web\anexos"
  while ($true) {
    $raiz = Preguntar "ANEXOS_FS_RAIZ (carpeta donde cuelga ANEXOS/<id>/<nombre>)" $porDefecto
    if (-not $raiz) { Write-Host "  Con «fs» la carpeta es obligatoria." -ForegroundColor Yellow; continue }
    if (-not [System.IO.Path]::IsPathRooted($raiz)) {
      $raiz = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $raiz))
    }
    if (Test-Path -LiteralPath $raiz -PathType Container) { break }
    $crear = Preguntar "  La carpeta no existe (la web no la crea). ¿Crearla ahora? (s/n)" "s"
    if ($crear -match '^[sS]') {
      New-Item -ItemType Directory -Path $raiz -Force | Out-Null
      Write-Host "  Carpeta creada."
      break
    }
  }

  # 3. Tamaño máximo
  while ($true) {
    $maxMb = Preguntar "ANEXOS_MAX_MB (tamaño máximo de un anexo, de 1 a 10240)" "50"
    $n = 0
    if ([int]::TryParse($maxMb, [ref]$n) -and $n -ge 1 -and $n -le 10240) { break }
    Write-Host "  Debe ser un entero entre 1 y 10240." -ForegroundColor Yellow
  }
}

# Lo que se escribe: con «fs», las tres; sin almacén, se quitan ALMACEN y RAIZ (la raíz sin almacén impide
# arrancar) y se conserva o añade el tamaño.
$poner = [ordered]@{}
$quitar = @()
if ($almacen -eq "fs") {
  $poner["ANEXOS_ALMACEN"] = "fs"
  $poner["ANEXOS_FS_RAIZ"] = $raiz
  $poner["ANEXOS_MAX_MB"] = $maxMb
} else {
  $quitar = @("ANEXOS_ALMACEN", "ANEXOS_FS_RAIZ")
}

$lineas = @()
if (Test-Path -LiteralPath $Fichero) { $lineas = @(Get-Content -LiteralPath $Fichero -Encoding UTF8) }

$resultado = New-Object System.Collections.Generic.List[string]
$hechas = @{}
foreach ($linea in $lineas) {
  $m = [regex]::Match($linea, '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=')
  if ($m.Success) {
    $clave = $m.Groups[1].Value
    if ($quitar -contains $clave) { Write-Host "  $clave : quitada"; continue }
    if ($poner.Contains($clave)) {
      if (-not $hechas.ContainsKey($clave)) {
        $resultado.Add("$clave=$($poner[$clave])")
        $hechas[$clave] = $true
        Write-Host "  $clave : sustituida"
      }
      continue
    }
  }
  $resultado.Add($linea)
}
foreach ($clave in $poner.Keys) {
  if (-not $hechas.ContainsKey($clave)) {
    $resultado.Add("$clave=$($poner[$clave])")
    Write-Host "  $clave : añadida"
  }
}

$temporal = "$Fichero.tmp-$([guid]::NewGuid().ToString('N'))"
[System.IO.File]::WriteAllLines($temporal, $resultado, (New-Object System.Text.UTF8Encoding($false)))
Move-Item -LiteralPath $temporal -Destination $Fichero -Force

Write-Host ""
Write-Host "Hecho. Reinicie «pnpm dev» para que el servidor lea los valores nuevos."
