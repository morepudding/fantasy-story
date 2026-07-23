Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$script:ImageRoot = Join-Path $script:ProjectRoot 'image-generation'
$script:PortableRoot = Join-Path $script:ProjectRoot 'tools\comfyui\ComfyUI_windows_portable'
$script:ComfyRoot = Join-Path $script:PortableRoot 'ComfyUI'
$script:PythonExe = Join-Path $script:PortableRoot 'python_embeded\python.exe'
$script:ModelPath = Join-Path $script:ComfyRoot 'models\checkpoints\RealVisXL_V5.0_Lightning_fp16.safetensors'
$script:OutputRoot = Join-Path $script:ImageRoot 'outputs'
$script:CandidateRoot = Join-Path $script:OutputRoot 'paige\canonical-candidates'
$script:LogsRoot = Join-Path $script:ImageRoot 'logs'
$script:PidFile = Join-Path $script:LogsRoot 'comfyui.pid'
$script:StateFile = Join-Path $script:LogsRoot 'comfyui-state.json'
$script:ServerUrl = 'http://127.0.0.1:8188'

function Initialize-ImageDirectories {
    @($script:CandidateRoot, $script:LogsRoot) | ForEach-Object {
        New-Item -ItemType Directory -Force -Path $_ | Out-Null
    }
}

function Get-ComfyVersion {
    $versionFile = Join-Path $script:ComfyRoot 'comfyui_version.py'
    if (Test-Path $versionFile) {
        $match = Select-String -Path $versionFile -Pattern '__version__\s*=\s*["'']([^"'']+)' | Select-Object -First 1
        if ($match) { return $match.Matches[0].Groups[1].Value }
    }
    return 'unknown'
}

function Test-ComfyReady {
    try {
        $null = Invoke-RestMethod -Uri "$script:ServerUrl/system_stats" -TimeoutSec 3
        return $true
    } catch { return $false }
}
