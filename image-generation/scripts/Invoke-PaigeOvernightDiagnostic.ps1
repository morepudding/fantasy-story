$ErrorActionPreference='Stop'
$scripts=$PSScriptRoot
$projectRoot=(Resolve-Path (Join-Path $scripts '..\..')).Path
$python=Join-Path $projectRoot 'tools\comfyui\ComfyUI_windows_portable\python_embeded\python.exe'
& $python (Join-Path $scripts 'create_paige_study_references.py')
$completed=$false
try {
    foreach($mode in @('dynamic','lowvram','novram')) {
        & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host
        & (Join-Path $scripts 'Start-ComfyUI.ps1') -MemoryMode $mode -IdentityMode | Out-Host
        & (Join-Path $scripts 'Wait-ComfyUI.ps1') | Out-Host
        try { & (Join-Path $scripts 'Generate-PaigeOvernightDiagnostic.ps1');$completed=$true;break }
        catch { if($_.Exception.Message-notmatch'(?i)(CUDA.*out of memory|out of memory|Allocation on device)'){throw};Write-Warning "OOM en mode $mode; reprise dans le mode suivant." }
    }
    if(-not$completed){throw 'Étude interrompue après les trois modes mémoire.'}
    & $python (Join-Path $scripts 'create_paige_overnight_report.py')
} finally { & (Join-Path $scripts 'Stop-ComfyUI.ps1') | Out-Host }
