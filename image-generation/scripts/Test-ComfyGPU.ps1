. (Join-Path $PSScriptRoot 'Common.ps1')
if (-not (Test-ComfyReady)) { throw 'ComfyUI ne répond pas.' }
$prompt = [ordered]@{
    '1'=@{class_type='CheckpointLoaderSimple';inputs=@{ckpt_name='RealVisXL_V5.0_Lightning_fp16.safetensors'}}
    '2'=@{class_type='CLIPTextEncode';inputs=@{text='diagnostic neutral gray photographic texture, no person';clip=@('1',1)}}
    '3'=@{class_type='CLIPTextEncode';inputs=@{text='person, face, human';clip=@('1',1)}}
    '4'=@{class_type='EmptyLatentImage';inputs=@{width=128;height=128;batch_size=1}}
    '5'=@{class_type='KSampler';inputs=@{seed=1;steps=1;cfg=1.0;sampler_name='dpmpp_sde';scheduler='karras';denoise=1.0;model=@('1',0);positive=@('2',0);negative=@('3',0);latent_image=@('4',0)}}
    '6'=@{class_type='VAEDecode';inputs=@{samples=@('5',0);vae=@('1',2)}}
    '7'=@{class_type='SaveImage';inputs=@{filename_prefix='_diagnostic/comfyui-gpu-check';images=@('6',0)}}
}
$body = @{client_id=[guid]::NewGuid().ToString();prompt=$prompt} | ConvertTo-Json -Depth 20
$queued = Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/prompt" -ContentType 'application/json' -Body $body
$promptId = $queued.prompt_id
$deadline = (Get-Date).AddMinutes(10)
$entry = $null
do {
    Start-Sleep -Seconds 2
    $history = Invoke-RestMethod "$script:ServerUrl/history/$promptId"
    $property = $history.PSObject.Properties[$promptId]
    if ($property -and $property.Value.status.completed) { $entry=$property.Value; break }
} while ((Get-Date) -lt $deadline)
if (-not $entry) { throw 'Délai du diagnostic dépassé.' }
$messages = $entry.status.messages | ConvertTo-Json -Depth 20 -Compress
if ($messages -match 'execution_error') { throw $messages }
$image = $entry.outputs.'7'.images | Select-Object -First 1
$diagnosticPath = Join-Path $script:OutputRoot (Join-Path $image.subfolder $image.filename)
$gpuProcesses = nvidia-smi --query-compute-apps=pid,used_memory --format=csv,noheader
[pscustomobject]@{promptId=$promptId;checkpoint='RealVisXL_V5.0_Lightning_fp16.safetensors';temporaryImage=$diagnosticPath;gpuProcesses=$gpuProcesses} | ConvertTo-Json
Remove-Item -LiteralPath $diagnosticPath -Force
