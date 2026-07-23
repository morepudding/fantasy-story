param(
    [ValidateSet('dynamic','lowvram','novram')]
    [string]$MemoryMode = 'dynamic',
    [switch]$IdentityMode,
    [switch]$ControlNetGenerationMode
)
. (Join-Path $PSScriptRoot 'Common.ps1')
Initialize-ImageDirectories

if (Test-ComfyReady) {
    Write-Host 'ComfyUI écoute déjà sur http://127.0.0.1:8188'
    exit 0
}
if (-not (Test-Path $script:PythonExe)) { throw "Portable ComfyUI absente : $script:PythonExe" }

$stdout = Join-Path $script:LogsRoot 'comfyui.stdout.log'
$stderr = Join-Path $script:LogsRoot 'comfyui.stderr.log'
$arguments = @(
    '-s', (Join-Path $script:ComfyRoot 'main.py'),
    '--windows-standalone-build',
    '--listen', '127.0.0.1',
    '--port', '8188',
    '--disable-auto-launch',
    '--output-directory', $script:OutputRoot
)
if (-not $IdentityMode) { $arguments += '--disable-all-custom-nodes' }
if ($ControlNetGenerationMode) { $arguments += @('--disable-all-custom-nodes','--whitelist-custom-nodes','ComfyUI_IPAdapter_plus') }
if ($IdentityMode) { $arguments += @('--input-directory', (Join-Path $script:ImageRoot 'assets')) }
if ($MemoryMode -eq 'lowvram') { $arguments += '--lowvram' }
if ($MemoryMode -eq 'novram') { $arguments += '--novram' }

$process = Start-Process -FilePath $script:PythonExe -ArgumentList $arguments -WorkingDirectory $script:ComfyRoot -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
$process.Id | Set-Content -Path $script:PidFile -Encoding ascii
@{ pid=$process.Id; memoryMode=$MemoryMode; identityMode=[bool]$IdentityMode; startedAt=(Get-Date).ToUniversalTime().ToString('o') } |
    ConvertTo-Json | Set-Content -Path $script:StateFile -Encoding utf8
Write-Host "ComfyUI démarré (PID $($process.Id), mémoire $MemoryMode, navigateur désactivé)."
