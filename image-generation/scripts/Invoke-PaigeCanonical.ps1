$ErrorActionPreference = 'Stop'
$scripts = $PSScriptRoot
$modes = @('dynamic','lowvram','novram')
$completed = $false
try {
    & (Join-Path $scripts 'Verify-ComfyUI.ps1') | Write-Host
    foreach ($mode in $modes) {
        & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host
        & (Join-Path $scripts 'Start-ComfyUI.ps1') -MemoryMode $mode | Out-Host
        & (Join-Path $scripts 'Wait-ComfyUI.ps1') | Out-Host
        & (Join-Path $scripts 'Verify-ComfyUI.ps1') -RequireServer | Write-Host
        try {
            & (Join-Path $scripts 'Generate-PaigeCandidates.ps1')
            $completed = $true
            break
        } catch {
            if ($_.Exception.Message -notmatch '^\[CUDA_OOM\]') { throw }
            Write-Warning "Échec VRAM en mode $mode; passage au mode suivant."
        }
    }
    if (-not $completed) { throw 'CUDA out of memory non résolue, y compris en mode novram à 512x768.' }
} finally {
    & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host
}
