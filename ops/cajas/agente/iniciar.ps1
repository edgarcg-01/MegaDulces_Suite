# [PDV.AGT] R3 - Arranca el programa de la caja y lo vuelve a levantar si se cae.
#
# Lo lanza el acceso directo de la carpeta Inicio de Windows (lo crea instalar.ps1), oculto, al entrar el usuario.
# Si el programa ya esta corriendo (el puerto contesta), no hace nada: no quedan dos copias.
# Texto sin acentos a proposito: un .ps1 sin BOM los rompe en PowerShell 5.1.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfg = Join-Path $dir 'agente-caja.json'
$puerto = [int](Get-Content -Raw $cfg | ConvertFrom-Json).puerto

function Test-ProgramaCorriendo {
  $c = New-Object Net.Sockets.TcpClient
  try { $c.Connect('127.0.0.1', $puerto); return $true } catch { return $false } finally { $c.Close() }
}

if (Test-ProgramaCorriendo) { exit 0 }

while ($true) {
  $p = Start-Process -FilePath (Join-Path $dir 'node.exe') `
    -ArgumentList @(('"' + (Join-Path $dir 'agente-caja.js') + '"'), ('"' + $cfg + '"')) `
    -WorkingDirectory $dir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $dir 'agente.log') -RedirectStandardError (Join-Path $dir 'agente-error.log')
  $p.WaitForExit()
  # 2 = el puerto ya estaba ocupado por otra copia: esa sigue, esta se retira.
  if ($p.ExitCode -eq 2) { exit 0 }
  Start-Sleep -Seconds 5
}
