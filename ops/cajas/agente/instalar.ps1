# [PDV.AGT] R3 - Instala el programa de la caja en esta PC (D5: lo instala Sistemas, caja por caja).
#
#   powershell -ExecutionPolicy Bypass -File instalar.ps1 -Impresora 192.168.0.240   instala o actualiza
#   powershell -ExecutionPolicy Bypass -File instalar.ps1 -Buscar                    busca impresoras en la red
#   powershell -ExecutionPolicy Bypass -File instalar.ps1 -Reemparejar               borra la llave: la caja se empareja de nuevo
#   -Columnas 42   caracteres por renglon de la impresora (42 = Star de red; otra impresora se mide con un ticket de prueba)
#
# Copia el programa a %LOCALAPPDATA%\MegaDulces\CajaAgente, lo deja arrancando solo al entrar a Windows (carpeta Inicio)
# y lo arranca ya. Esta hecho para no pedir administrador (todavia no probado sin el). Actualizar conserva la llave y la impresora, salvo que se den de nuevo.
# Se corre desde la carpeta que arma armar-instalador.js (trae node.exe). Pide Windows 10 u 11 de 64 bits.
# Texto sin acentos a proposito: un .ps1 sin BOM los rompe en PowerShell 5.1.
param(
  [string]$Impresora,
  [int]$PuertoImpresora = 9100,
  [int]$Columnas = 42,
  [switch]$Reemparejar,
  [switch]$Buscar
)
$ErrorActionPreference = 'Stop'
$origen = Split-Path -Parent $MyInvocation.MyCommand.Path
$destino = Join-Path $env:LOCALAPPDATA 'MegaDulces\CajaAgente'
$acceso = Join-Path ([Environment]::GetFolderPath('Startup')) 'Programa de la caja Mega Dulces.lnk'
$PUERTO = 17411
$SUITE = 'https://megadulcessuite.com'

function Stop-Instalacion($msg) { Write-Host "NO SE INSTALO: $msg" -ForegroundColor Red; exit 1 }

# El saludo del programa (sin llave): version, impresora y si contesta. $null si no esta corriendo.
function Get-SaludoPrograma {
  try {
    $rq = [Net.WebRequest]::Create("http://127.0.0.1:$PUERTO/v1/hola")
    $rq.Proxy = $null; $rq.Timeout = 1500
    $rq.Headers.Add('Origin', $SUITE)
    $rd = New-Object IO.StreamReader($rq.GetResponse().GetResponseStream())
    $t = $rd.ReadToEnd(); $rd.Close()
    return ($t | ConvertFrom-Json)
  } catch { return $null }
}

# ---- Buscar: quien contesta en el puerto de impresion (9100) en la red de esta PC ----
if ($Buscar) {
  $redes = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixLength -ge 24 }
  if (-not $redes) { Stop-Instalacion 'esta PC no tiene una red /24 donde buscar.' }
  # La Star BSC10 de red acepta una conexion a la vez: si el programa ya la tiene, en la busqueda no aparece.
  $ya = Get-SaludoPrograma
  if ($ya) { Write-Host "El programa de esta PC ya usa la impresora $($ya.impresora) (contesta: $($ya.responde)). Esa no aparece abajo: acepta una conexion a la vez." -ForegroundColor Yellow }
  foreach ($r in $redes) {
    $base = ($r.IPAddress -split '\.')[0..2] -join '.'
    Write-Host "Buscando en $base.1 a $base.254 (puerto $PuertoImpresora)..."
    $intentos = foreach ($n in 1..254) {
      # No se toca la impresora que el programa ya usa. El 2026-12-17, despues de tocarla con el programa conectado (y de
      # desinstalar), la Star dejo de aceptar al programa: acepta una conexion a la vez y no suelta la vieja. Causa sin aislar.
      if ($ya -and $ya.impresora -match "^red $([regex]::Escape("$base.$n")):") { continue }
      $c = New-Object Net.Sockets.TcpClient
      @{ ip = "$base.$n"; c = $c; t = $c.ConnectAsync("$base.$n", $PuertoImpresora) }
    }
    Start-Sleep -Milliseconds 2500
    $hallados = foreach ($i in $intentos) { if ($i.t.Status -eq 'RanToCompletion' -and $i.c.Connected) { $i.ip }; $i.c.Close() }
    if ($hallados) { foreach ($h in $hallados) { Write-Host "  contesta: $h" -ForegroundColor Green } }
    else { Write-Host '  nadie contesta en ese puerto.' -ForegroundColor Yellow }
  }
  Write-Host 'Cual es la de tickets: la que diga su IP en la hoja de configuracion (apagar, FEED apretado y prender).'
  exit 0
}

# ---- 1. Lo que pide, antes de tocar nada ----
$v = [Environment]::OSVersion.Version
if ($v.Major -lt 10) { Stop-Instalacion "esta PC tiene Windows $($v.Major).$($v.Minor); el programa pide Windows 10 u 11." }
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Instalacion 'esta PC tiene Windows de 32 bits; el programa pide 64 bits.' }
foreach ($f in 'node.exe', 'agente-caja.js', 'iniciar.ps1', 'desinstalar.ps1', 'detener.ps1') {
  if (-not (Test-Path (Join-Path $origen $f))) { Stop-Instalacion "falta $f junto a este instalador: arma la carpeta con armar-instalador.js." }
}
$cfg = Join-Path $destino 'agente-caja.json'
if ($Impresora) {
  $ip = $null
  if (-not [Net.IPAddress]::TryParse($Impresora, [ref]$ip)) { Stop-Instalacion "$Impresora no es una IP. Ejemplo: -Impresora 192.168.0.240" }
  if ($Columnas -lt 24 -or $Columnas -gt 80) { Stop-Instalacion "-Columnas va de 24 a 80 caracteres por renglon." }
} elseif (-not (Test-Path $cfg)) {
  Stop-Instalacion 'falta -Impresora <IP de la impresora de tickets>. Si no la sabes, usa -Buscar.'
}

# ---- 2. Detener la copia que corre, en orden ----
. (Join-Path $origen 'detener.ps1')
Stop-ProgramaCaja $destino
if (Get-SaludoPrograma) { Stop-Instalacion "otro programa ocupa el puerto $PUERTO (una copia fuera de $destino). Cierralo y vuelve a correr esto." }

# ---- 3. Copiar y configurar ----
New-Item -ItemType Directory -Force -Path $destino | Out-Null
foreach ($f in 'node.exe', 'agente-caja.js', 'iniciar.ps1', 'desinstalar.ps1', 'detener.ps1') { Copy-Item (Join-Path $origen $f) (Join-Path $destino $f) -Force }
if ($Impresora) {
  $json = '{"puerto":' + $PUERTO + ',"origenes":["' + $SUITE + '"],"impresora":{"tipo":"red","host":"' + $Impresora + '","puerto":' + $PuertoImpresora + ',"columnas":' + $Columnas + '}}'
  # Sin BOM: Node no lee un JSON que empieza con BOM.
  [IO.File]::WriteAllText($cfg, $json, (New-Object Text.UTF8Encoding $false))
}
if ($Reemparejar) { Remove-Item (Join-Path $destino 'agente-caja.llave') -Force -ErrorAction SilentlyContinue }

# ---- 4. Arranque solo al entrar a Windows ----
$ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$args0 = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $destino 'iniciar.ps1') + '"'
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($acceso)
$lnk.TargetPath = $ps; $lnk.Arguments = $args0; $lnk.WorkingDirectory = $destino; $lnk.WindowStyle = 7
$lnk.Description = 'Programa de la caja de la Suite Mega Dulces: ticket y gaveta'
$lnk.Save()

# ---- 5. Arrancar ya y comprobar ----
Start-Process -FilePath $ps -ArgumentList $args0 -WindowStyle Hidden
$h = $null
foreach ($i in 1..20) { Start-Sleep -Milliseconds 500; $h = Get-SaludoPrograma; if ($h -and $h.responde) { break } }
if (-not $h) {
  $err = Join-Path $destino 'agente-error.log'
  $detalle = if (Test-Path $err) { (Get-Content $err -Raw) } else { '' }
  Stop-Instalacion "se copio pero no arranco. $detalle"
}
Write-Host ''
Write-Host "Programa de la caja $($h.version) instalado en $destino" -ForegroundColor Green
Write-Host '  Arranca solo al entrar a Windows.'
if ($h.responde) { Write-Host "  Impresora $($h.impresora): contesta." -ForegroundColor Green }
else { Write-Host "  Impresora $($h.impresora): NO CONTESTA. Revisa que este prendida, con su cable y que la IP sea la de su hoja." -ForegroundColor Yellow }
if ($h.emparejado) { Write-Host '  Ya esta emparejado con una caja.' }
else { Write-Host '  Falta emparejar: en la caja de la Suite, Turno y equipo > Conectar gaveta, y dar Permitir al aviso de Chrome.' }
exit 0
