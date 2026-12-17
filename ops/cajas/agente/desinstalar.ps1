# [PDV.AGT] R3 - Quita el programa de la caja de esta PC: lo detiene en orden, quita su arranque y borra su carpeta
# (con la llave). Despues, la caja de la Suite vuelve a imprimir por el navegador. Texto sin acentos (PowerShell 5.1).
$destino = Join-Path $env:LOCALAPPDATA 'MegaDulces\CajaAgente'
$acceso = Join-Path ([Environment]::GetFolderPath('Startup')) 'Programa de la caja Mega Dulces.lnk'
$aqui = Split-Path -Parent $MyInvocation.MyCommand.Path

. (Join-Path $aqui 'detener.ps1')
Stop-ProgramaCaja $destino
if (Test-Path $acceso) { Remove-Item $acceso -Force }
if (Test-Path $destino) { Remove-Item $destino -Recurse -Force }

$queda = (Test-Path $acceso) -or (Test-Path $destino)
if ($queda) { Write-Host "No se pudo quitar todo: revisa $destino y $acceso" -ForegroundColor Red; exit 1 }
Write-Host 'Programa de la caja quitado de esta PC.' -ForegroundColor Green
