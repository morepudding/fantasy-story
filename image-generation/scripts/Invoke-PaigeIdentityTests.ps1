$ErrorActionPreference='Stop'
$scripts=$PSScriptRoot
$projectRoot=(Resolve-Path (Join-Path $scripts '..\..')).Path
$python=Join-Path $projectRoot 'tools\comfyui\ComfyUI_windows_portable\python_embeded\python.exe'
$completed=$false
try {
    foreach($mode in @('dynamic','lowvram','novram')) {
        & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host
        & (Join-Path $scripts 'Start-ComfyUI.ps1') -MemoryMode $mode -IdentityMode | Out-Host
        & (Join-Path $scripts 'Wait-ComfyUI.ps1') | Out-Host
        try {
            & (Join-Path $scripts 'Generate-PaigeIdentityTests.ps1')
            $completed=$true
            break
        } catch {
            if($_.Exception.Message -notmatch '^\[CUDA_OOM\]'){throw}
            Write-Warning "Échec VRAM en mode $mode; passage au mode suivant."
        }
    }
    if(-not $completed){throw "OOM non resolue pour les tests d'identite."}
    & $python (Join-Path $scripts 'create_identity_contact_sheet.py')
} finally {
    & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host
}
