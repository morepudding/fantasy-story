. (Join-Path $PSScriptRoot 'Common.ps1')
Initialize-ImageDirectories
$configPath = Join-Path $script:ImageRoot 'config\paige-identity-tests.json'
$workflowPath = Join-Path $script:ImageRoot 'workflows\paige-identity-reference-test.json'
$config = Get-Content $configPath -Raw | ConvertFrom-Json
$identityOutput = Join-Path $script:OutputRoot 'paige\identity-tests'
New-Item -ItemType Directory -Force -Path $identityOutput | Out-Null
if (-not (Test-ComfyReady)) { throw 'ComfyUI ne répond pas sur 127.0.0.1:8188.' }
$nodes = Invoke-RestMethod "$script:ServerUrl/object_info"
if (-not $nodes.IPAdapterAdvanced) { throw "Le node IPAdapterAdvanced compatible n'est pas charge." }
$state = Get-Content $script:StateFile -Raw | ConvertFrom-Json
$clientId = [guid]::NewGuid().ToString()
$comfyVersion = (Invoke-RestMethod "$script:ServerUrl/system_stats").system.comfyui_version

function New-IdentityPrompt($test, [int]$width, [int]$height, [string]$prefix) {
    $positive = "$($config.facialIdentityPrompt). $($test.prompt). $($config.commonPrompt)."
    $prompt = [ordered]@{
        '1'=@{class_type='CheckpointLoaderSimple';inputs=@{ckpt_name=$config.checkpoint}}
        '2'=@{class_type='CLIPTextEncode';inputs=@{text=$positive;clip=@('1',1)}}
        '3'=@{class_type='CLIPTextEncode';inputs=@{text=$config.negativePrompt;clip=@('1',1)}}
        '4'=@{class_type='EmptyLatentImage';inputs=@{width=$width;height=$height;batch_size=1}}
        '8'=@{class_type='LoadImage';inputs=@{image=$config.referenceImage}}
        '9'=@{class_type='CLIPVisionLoader';inputs=@{clip_name=$config.clipVisionModel}}
        '10'=@{class_type='IPAdapterModelLoader';inputs=@{ipadapter_file=$config.ipAdapterModel}}
        '11'=@{class_type='IPAdapterAdvanced';inputs=@{model=@('1',0);ipadapter=@('10',0);image=@('8',0);clip_vision=@('9',0);weight=[double]$config.ipAdapterWeight;weight_type=$config.ipAdapterWeightType;combine_embeds=$config.combineEmbeds;start_at=[double]$config.startAt;end_at=[double]$config.endAt;embeds_scaling=$config.embedsScaling}}
        '5'=@{class_type='KSampler';inputs=@{seed=[long]$test.seed;steps=[int]$config.steps;cfg=[double]$config.cfg;sampler_name=$config.sampler;scheduler=$config.scheduler;denoise=1.0;model=@('11',0);positive=@('2',0);negative=@('3',0);latent_image=@('4',0)}}
        '6'=@{class_type='VAEDecode';inputs=@{samples=@('5',0);vae=@('1',2)}}
        '7'=@{class_type='SaveImage';inputs=@{filename_prefix=$prefix;images=@('6',0)}}
    }
    return @{apiPrompt=$prompt;positivePrompt=$positive}
}

function Invoke-IdentityGeneration($test, [int]$width, [int]$height) {
    $prefix = "_identity_tmp/test-$($test.id)-$($test.slug)-$($test.seed)-$width-$height"
    $spec = New-IdentityPrompt $test $width $height $prefix
    $body = @{client_id=$clientId;prompt=$spec.apiPrompt} | ConvertTo-Json -Depth 30
    $queued = Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/prompt" -ContentType 'application/json' -Body $body -TimeoutSec 60
    $promptId = $queued.prompt_id
    $deadline = (Get-Date).AddMinutes(30)
    $entry = $null
    do {
        Start-Sleep -Seconds 2
        $history = Invoke-RestMethod "$script:ServerUrl/history/$promptId" -TimeoutSec 30
        $property = $history.PSObject.Properties[$promptId]
        if ($property -and $property.Value.status.completed) { $entry=$property.Value; break }
    } while ((Get-Date) -lt $deadline)
    if (-not $entry) { throw "Délai dépassé pour le test $($test.id)." }
    $messages = $entry.status.messages | ConvertTo-Json -Depth 30 -Compress
    if ($messages -match 'execution_error') { throw "COMFY_EXECUTION_ERROR: $messages" }
    $image = $entry.outputs.'7'.images | Select-Object -First 1
    if (-not $image) { throw "Aucune image pour le test $($test.id)." }
    return @{image=$image;positivePrompt=$spec.positivePrompt;promptId=$promptId}
}

$results = @()
foreach ($test in $config.tests) {
    $success = $false
    foreach ($resolution in $config.resolutions) {
        $width=[int]$resolution.width; $height=[int]$resolution.height; $started=Get-Date
        try {
            $generated = Invoke-IdentityGeneration $test $width $height
            $duration=((Get-Date)-$started).TotalSeconds
            $source=Join-Path $script:OutputRoot (Join-Path $generated.image.subfolder $generated.image.filename)
            $base='paige-identity-test-{0:D2}-{1}-seed-{2}' -f [int]$test.id,$test.slug,[long]$test.seed
            $png=Join-Path $identityOutput "$base.png"; $json=Join-Path $identityOutput "$base.json"
            Move-Item -LiteralPath $source -Destination $png -Force
            $metadata=[ordered]@{
                testId=[int]$test.id; scenario=$test.slug; image=(Split-Path $png -Leaf); referenceImage=$config.referenceProjectPath
                referenceRole='canonical facial identity reference'; positivePrompt=$generated.positivePrompt; negativePrompt=$config.negativePrompt
                seed=[long]$test.seed; checkpoint=$config.checkpoint; resolution=@{width=$width;height=$height}; batchSize=1
                sampler=$config.samplerDisplayName; scheduler='Karras'; steps=[int]$config.steps; cfg=[double]$config.cfg
                identitySolution='IP-Adapter Plus Face SDXL ViT-H'; ipAdapterModel=$config.ipAdapterModel; ipAdapterSha256=$config.ipAdapterSha256
                clipVisionModel=$config.clipVisionModel; clipVisionSha256=$config.clipVisionSha256; ipAdapterWeight=[double]$config.ipAdapterWeight
                weightType=$config.ipAdapterWeightType; embedsScaling=$config.embedsScaling; pluginRepository=$config.pluginRepository; pluginCommit=$config.pluginCommit
                durationSeconds=[math]::Round($duration,3); date=(Get-Date).ToUniversalTime().ToString('o'); comfyuiVersion=$comfyVersion
                memoryMode=$state.memoryMode; resolutionReduced=($width -ne [int]$config.resolutions[0].width -or $height -ne [int]$config.resolutions[0].height)
                workflow='image-generation/workflows/paige-identity-reference-test.json'; promptId=$generated.promptId
            }
            $metadata|ConvertTo-Json -Depth 15|Set-Content -Path $json -Encoding utf8
            $results += $metadata; Write-Host ("Test {0}/4 : {1}x{2}, seed {3}, {4:N1}s" -f $test.id,$width,$height,$test.seed,$duration)
            $success=$true; break
        } catch {
            if ($_.Exception.Message -match '(?i)(CUDA.*out of memory|out of memory|Allocation on device)') {
                Write-Warning "OOM pour le test $($test.id) à ${width}x${height}; réduction automatique."
                try { Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/free" -ContentType 'application/json' -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30|Out-Null } catch {}
                continue
            }
            throw
        }
    }
    if (-not $success) { throw "[CUDA_OOM] Toutes les resolutions du test d'identite ont echoue." }
}
$results|ConvertTo-Json -Depth 15|Set-Content (Join-Path $script:LogsRoot 'last-identity-tests.json') -Encoding utf8
Write-Host "Tests d'identite produits : $identityOutput"
