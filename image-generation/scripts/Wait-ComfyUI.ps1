param([int]$TimeoutSeconds = 180)
. (Join-Path $PSScriptRoot 'Common.ps1')
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
do {
    if (Test-ComfyReady) {
        Write-Host 'ComfyUI est prêt sur http://127.0.0.1:8188'
        exit 0
    }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $deadline)

$tail = if (Test-Path (Join-Path $script:LogsRoot 'comfyui.stderr.log')) { Get-Content (Join-Path $script:LogsRoot 'comfyui.stderr.log') -Tail 40 | Out-String } else { '' }
throw "ComfyUI n'est pas prêt après $TimeoutSeconds secondes.`n$tail"
