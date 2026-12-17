# [PDV.AGT] R3 - Lo usan instalar.ps1 y desinstalar.ps1 (con ". detener.ps1"). Texto sin acentos (PowerShell 5.1).
# Detiene el programa en orden: primero su vigilante (para que no lo vuelva a levantar), despues le pide salir
# (cierra la conexion con la impresora en orden: la Star queda libre en ~3 s) y solo si no sale, lo fuerza.
# Forzarlo sin pedir dejo a la Star ocupada mas de 200 s en 1 de 3 pruebas (2026-12-17).
function Stop-ProgramaCaja($dir) {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($dir) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  try {
    $rq = [Net.WebRequest]::Create('http://127.0.0.1:17411/v1/salir')
    $rq.Method = 'POST'; $rq.ContentLength = 0; $rq.Proxy = $null; $rq.Timeout = 2000
    $rq.Headers.Add('Origin', 'https://megadulcessuite.com')
    $ll = Join-Path $dir 'agente-caja.llave'
    if (Test-Path $ll) { $rq.Headers.Add('X-Caja-Llave', ([IO.File]::ReadAllText($ll)).Trim()) }
    $rq.GetResponse().Close()
  } catch { }
  foreach ($i in 1..10) {
    $vivos = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($dir) })
    if (-not $vivos.Count) { return }
    Start-Sleep -Milliseconds 300
  }
  $vivos | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
