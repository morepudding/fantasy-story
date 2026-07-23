. (Join-Path $PSScriptRoot 'Common.ps1')
Initialize-ImageDirectories
$configPath = Join-Path $script:ImageRoot 'config\paige-canonical.json'
$workflowPath = Join-Path $script:ImageRoot 'workflows\paige-canonical-portrait.json'
$config = Get-Content $configPath -Raw | ConvertFrom-Json

if ($config.canonicalDescription -match '^\[COLLER ICI') {
    throw 'DESCRIPTION_PAIGE_MANQUANTE: remplacez canonicalDescription dans image-generation/config/paige-canonical.json sans supprimer aucune caractéristique.'
}
if (-not (Test-ComfyReady)) { throw 'ComfyUI ne répond pas sur 127.0.0.1:8188.' }
$state = if (Test-Path $script:StateFile) { Get-Content $script:StateFile -Raw | ConvertFrom-Json } else { [pscustomobject]@{memoryMode='unknown'} }
$positive = $config.positivePromptTemplate.Replace('CANONICAL_DESCRIPTION', $config.canonicalDescription)
$comfyVersion = Get-ComfyVersion
$clientId = [guid]::NewGuid().ToString()

function New-ApiPrompt([long]$Seed, [int]$Width, [int]$Height, [string]$Prefix) {
    return [ordered]@{
        '1'=@{class_type='CheckpointLoaderSimple';inputs=@{ckpt_name=$config.checkpoint}}
        '2'=@{class_type='CLIPTextEncode';inputs=@{text=$positive;clip=@('1',1)}}
        '3'=@{class_type='CLIPTextEncode';inputs=@{text=$config.negativePrompt;clip=@('1',1)}}
        '4'=@{class_type='EmptyLatentImage';inputs=@{width=$Width;height=$Height;batch_size=1}}
        '5'=@{class_type='KSampler';inputs=@{seed=$Seed;steps=[int]$config.steps;cfg=[double]$config.cfg;sampler_name=$config.sampler;scheduler=$config.scheduler;denoise=1.0;model=@('1',0);positive=@('2',0);negative=@('3',0);latent_image=@('4',0)}}
        '6'=@{class_type='VAEDecode';inputs=@{samples=@('5',0);vae=@('1',2)}}
        '7'=@{class_type='SaveImage';inputs=@{filename_prefix=$Prefix;images=@('6',0)}}
    }
}

function Invoke-OneGeneration([long]$Seed, [int]$Width, [int]$Height, [string]$Prefix) {
    $body = @{client_id=$clientId;prompt=(New-ApiPrompt $Seed $Width $Height $Prefix)} | ConvertTo-Json -Depth 20
    $queued = Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/prompt" -ContentType 'application/json' -Body $body -TimeoutSec 60
    $promptId = $queued.prompt_id
    $deadline = (Get-Date).AddMinutes(20)
    $entry = $null
    do {
        Start-Sleep -Seconds 2
        $history = Invoke-RestMethod -Uri "$script:ServerUrl/history/$promptId" -TimeoutSec 30
        $property = $history.PSObject.Properties[$promptId]
        if ($property) {
            $entry = $property.Value
            if ($entry.status.completed) {
                $serialized = $entry.status.messages | ConvertTo-Json -Depth 20 -Compress
                if ($serialized -match 'execution_error') { throw "COMFY_EXECUTION_ERROR: $serialized" }
                $image = $entry.outputs.'7'.images | Select-Object -First 1
                if (-not $image) { throw "Aucune image retournée pour $promptId" }
                return $image
            }
        }
    } while ((Get-Date) -lt $deadline)
    throw "Délai de génération dépassé pour $promptId"
}

$summary = @()
for ($index = 0; $index -lt [int]$config.candidateCount; $index++) {
    $seed = [long]$config.seeds[$index]
    $number = $index + 1
    $success = $false
    foreach ($resolution in $config.resolutions) {
        $width = [int]$resolution.width
        $height = [int]$resolution.height
        $prefix = "_tmp/paige-$number-$seed-$width-$height"
        $started = Get-Date
        try {
            $image = Invoke-OneGeneration $seed $width $height $prefix
            $duration = ((Get-Date) - $started).TotalSeconds
            $source = Join-Path $script:OutputRoot (Join-Path $image.subfolder $image.filename)
            $baseName = 'paige-canonical-candidate-{0:D2}-seed-{1}' -f $number,$seed
            $pngPath = Join-Path $script:CandidateRoot "$baseName.png"
            $jsonPath = Join-Path $script:CandidateRoot "$baseName.json"
            Move-Item -LiteralPath $source -Destination $pngPath -Force
            $metadata = [ordered]@{
                candidate=$number; image=(Split-Path $pngPath -Leaf); positivePrompt=$positive; negativePrompt=$config.negativePrompt
                seed=$seed; checkpoint=$config.checkpoint; resolution=@{width=$width;height=$height}
                sampler=$config.samplerDisplayName; scheduler=(Get-Culture).TextInfo.ToTitleCase([string]$config.scheduler)
                steps=[int]$config.steps; cfg=[double]$config.cfg; durationSeconds=[math]::Round($duration,3)
                date=(Get-Date).ToUniversalTime().ToString('o'); comfyuiVersion=$comfyVersion; memoryMode=$state.memoryMode
                workflow='image-generation/workflows/paige-canonical-portrait.json'
            }
            $metadata | ConvertTo-Json -Depth 10 | Set-Content -Path $jsonPath -Encoding utf8
            $summary += $metadata
            Write-Host ("Candidat {0}/4 : {1}x{2}, seed {3}, {4:N1}s" -f $number,$width,$height,$seed,$duration)
            $success = $true
            break
        } catch {
            $message = $_.Exception.Message
            if ($message -match '(?i)(CUDA.*out of memory|out of memory|Allocation on device)') {
                Write-Warning "VRAM insuffisante à ${width}x${height}; essai de la résolution suivante."
                try { Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/free" -ContentType 'application/json' -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30 | Out-Null } catch {}
                continue
            }
            throw
        }
    }
    if (-not $success) { throw '[CUDA_OOM] Toutes les résolutions ont échoué.' }
}
$summary | ConvertTo-Json -Depth 10 | Set-Content -Path (Join-Path $script:LogsRoot 'last-generation.json') -Encoding utf8
Write-Host "Images produites : $script:CandidateRoot"
