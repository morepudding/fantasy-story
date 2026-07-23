param([switch]$RequireServer)
. (Join-Path $PSScriptRoot 'Common.ps1')
Initialize-ImageDirectories

$expectedHash = 'FABCADD9330DCC4F9702063428D40B9D4D07168D8ACEFC819B8D1D9DB466B3EC'
if (-not (Test-Path $script:PythonExe)) { throw "Python portable absent : $script:PythonExe" }
if (-not (Test-Path $script:ModelPath)) { throw "Checkpoint absent : $script:ModelPath" }
$model = Get-Item $script:ModelPath
if ($model.Length -ne 6938065512) { throw "Taille inattendue du checkpoint : $($model.Length) octets" }
$actualHash = (& $script:PythonExe -c "import hashlib,sys; h=hashlib.sha256(); f=open(sys.argv[1],'rb'); [h.update(b) for b in iter(lambda:f.read(16*1024*1024),b'')]; print(h.hexdigest().upper())" $script:ModelPath | Select-Object -Last 1)
if ($actualHash -ne $expectedHash) { throw "SHA-256 invalide : $actualHash" }

$cuda = & $script:PythonExe -c "import json,torch; print(json.dumps({'torch':torch.__version__,'cuda':torch.version.cuda,'available':torch.cuda.is_available(),'gpu':torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,'vram':torch.cuda.get_device_properties(0).total_memory if torch.cuda.is_available() else 0}))"
$cudaInfo = $cuda | Select-Object -Last 1 | ConvertFrom-Json
if (-not $cudaInfo.available) { throw 'CUDA indisponible dans la portable.' }

$result = [ordered]@{ comfyuiVersion=(Get-ComfyVersion); checkpoint=$script:ModelPath; checkpointSha256=$actualHash.ToLowerInvariant(); torch=$cudaInfo.torch; cuda=$cudaInfo.cuda; gpu=$cudaInfo.gpu; vramBytes=$cudaInfo.vram; serverReady=(Test-ComfyReady) }
if ($RequireServer -and -not $result.serverReady) { throw 'Le serveur ComfyUI ne répond pas.' }
if ($result.serverReady) {
    $connections = Get-NetTCPConnection -LocalPort 8188 -State Listen -ErrorAction SilentlyContinue
    if (-not $connections -or ($connections | Where-Object LocalAddress -ne '127.0.0.1')) { throw 'ComfyUI écoute ailleurs que sur 127.0.0.1:8188.' }
    $result.serverGpu = (Invoke-RestMethod -Uri "$script:ServerUrl/system_stats").devices[0].name
}
$result | ConvertTo-Json -Depth 5
