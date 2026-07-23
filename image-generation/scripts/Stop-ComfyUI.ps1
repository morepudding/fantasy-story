. (Join-Path $PSScriptRoot 'Common.ps1')
if (Test-ComfyReady) {
    try { Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/free" -ContentType 'application/json' -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 10 | Out-Null } catch {}
}
if (Test-Path $script:PidFile) {
    $comfyPid = [int](Get-Content $script:PidFile -Raw)
    $process = Get-Process -Id $comfyPid -ErrorAction SilentlyContinue
    if ($process) {
        Stop-Process -Id $comfyPid
        $process.WaitForExit(15000) | Out-Null
    }
    Remove-Item -LiteralPath $script:PidFile -Force -ErrorAction SilentlyContinue
}
Write-Host 'ComfyUI arrêté et modèles libérés.'
