. (Join-Path $PSScriptRoot 'Common.ps1')
$configPath = Join-Path $script:ImageRoot 'config\paige-overnight-diagnostic.json'
$config = Get-Content $configPath -Raw | ConvertFrom-Json
$root = Join-Path $script:OutputRoot 'paige\overnight-diagnostic'
$statePath = Join-Path $root 'metadata\state.json'
$failuresPath = Join-Path $root 'metadata\failures.jsonl'
$runStarted = Get-Date

@('01-no-ipadapter','02-weight-full-reference','03-reference-crops','04-weight-type-and-schedule','05-robustness','contact-sheets','metadata','reports') |
    ForEach-Object { New-Item -ItemType Directory -Force -Path (Join-Path $root $_) | Out-Null }
if (-not (Test-ComfyReady)) { throw 'ComfyUI ne répond pas sur 127.0.0.1:8188.' }
$objectInfo = Invoke-RestMethod "$script:ServerUrl/object_info"
if (-not $objectInfo.IPAdapterAdvanced) { throw 'IPAdapterAdvanced absent.' }
$acceptedWeightTypes = @($objectInfo.IPAdapterAdvanced.input.required.weight_type[0])
if ($acceptedWeightTypes -notcontains 'ease out') { throw "La valeur 'ease out' n'est pas acceptée: $($acceptedWeightTypes -join ', ')" }
$comfyVersion = (Invoke-RestMethod "$script:ServerUrl/system_stats").system.comfyui_version
$runtimeState = Get-Content $script:StateFile -Raw | ConvertFrom-Json
$clientId = [guid]::NewGuid().ToString()

function Get-Scene([string]$id) { return $config.scenes | Where-Object id -eq $id | Select-Object -First 1 }
function New-Job($stage,$sceneId,$seed,$reference,$weight,$weightType,$endAt,$slug) {
    [pscustomobject]@{stage=$stage;sceneId=$sceneId;seed=[long]$seed;reference=$reference;weight=[double]$weight;weightType=$weightType;startAt=0.0;endAt=[double]$endAt;slug=$slug}
}

$jobs = [System.Collections.Generic.List[object]]::new()
foreach ($scene in $config.scenes) { $jobs.Add((New-Job '01-no-ipadapter' $scene.id $scene.seed 'none' 0 'disabled' 0 "$($scene.id.ToLower())-$($scene.slug)-no-ip")) }
foreach ($scene in $config.scenes) { foreach ($weight in @(0.55,0.70,0.85)) { $jobs.Add((New-Job '02-weight-full-reference' $scene.id $scene.seed 'full' $weight 'linear' 1 "$($scene.id.ToLower())-$($scene.slug)-full-w$($weight.ToString('0.00').Replace('.','p'))")) } }
foreach ($sceneId in @('B','C')) { $scene=Get-Scene $sceneId; foreach ($reference in @('full','head','face')) { $jobs.Add((New-Job '03-reference-crops' $scene.id $scene.seed $reference 0.70 'linear' 1 "$($scene.id.ToLower())-$($scene.slug)-$reference-w0p70")) } }
$sceneB=Get-Scene 'B'
foreach ($weight in @(0.65,0.75)) { foreach ($weightType in @('linear','ease out')) { foreach ($endAt in @(1.0,0.75)) { $wt=$weightType.Replace(' ','-');$end=$endAt.ToString('0.00').Replace('.','p');$jobs.Add((New-Job '04-weight-type-and-schedule' 'B' 530001 'head' $weight $weightType $endAt "b-dark-office-head-w$($weight.ToString('0.00').Replace('.','p'))-$wt-end$end")) } } }
$candidates = @(
    @{id='candidate-1';weight=0.65;weightType='linear';endAt=1.0},
    @{id='candidate-2';weight=0.75;weightType='linear';endAt=0.75},
    @{id='candidate-3';weight=0.65;weightType='ease out';endAt=0.75}
)
foreach ($candidate in $candidates) { foreach ($scene in $config.scenes) { $originalSeed=[long]$scene.seed;$secondSeed=$originalSeed+100;foreach ($seed in @($originalSeed,$secondSeed)) { $jobs.Add((New-Job '05-robustness' $scene.id $seed 'head' $candidate.weight $candidate.weightType $candidate.endAt "$($candidate.id)-$($scene.id.ToLower())-$($scene.slug)-seed-$seed")) } } }
if($jobs.Count-ne44){throw "Plan invalide: 44 jobs attendus, $($jobs.Count) obtenus."}

function Save-State($status,$current,$results,$started) {
    $state=[ordered]@{schemaVersion=1;status=$status;startedAt=$started.ToUniversalTime().ToString('o');updatedAt=(Get-Date).ToUniversalTime().ToString('o');totalPlanned=$jobs.Count;completed=@($results|Where-Object status -eq 'completed').Count;failed=@($results|Where-Object status -eq 'failed').Count;current=$current;results=@($results)}
    $state|ConvertTo-Json -Depth 20|Set-Content -LiteralPath $statePath -Encoding utf8
}
function New-PromptGraph($job,$scene,$prefix) {
    $positive="$($config.identityDescription) $($scene.sceneDescription). Editorial cinematic photorealism, credible natural skin texture."
    $nodes=[ordered]@{
        '1'=@{class_type='CheckpointLoaderSimple';inputs=@{ckpt_name=$config.checkpoint}}
        '2'=@{class_type='CLIPTextEncode';inputs=@{text=$positive;clip=@('1',1)}}
        '3'=@{class_type='CLIPTextEncode';inputs=@{text=$config.negativePrompt;clip=@('1',1)}}
        '4'=@{class_type='EmptyLatentImage';inputs=@{width=[int]$config.resolution.width;height=[int]$config.resolution.height;batch_size=1}}
    }
    $model=@('1',0)
    if ($job.reference -ne 'none') {
        $nodes['8']=@{class_type='LoadImage';inputs=@{image=$config.references.$($job.reference)}}
        $nodes['9']=@{class_type='CLIPVisionLoader';inputs=@{clip_name=$config.clipVisionModel}}
        $nodes['10']=@{class_type='IPAdapterModelLoader';inputs=@{ipadapter_file=$config.ipAdapterModel}}
        $nodes['11']=@{class_type='IPAdapterAdvanced';inputs=@{model=@('1',0);ipadapter=@('10',0);image=@('8',0);clip_vision=@('9',0);weight=$job.weight;weight_type=$job.weightType;combine_embeds=$config.combineEmbeds;start_at=$job.startAt;end_at=$job.endAt;embeds_scaling=$config.embedsScaling}}
        $model=@('11',0)
    }
    $nodes['5']=@{class_type='KSampler';inputs=@{seed=$job.seed;steps=[int]$config.steps;cfg=[double]$config.cfg;sampler_name=$config.sampler;scheduler=$config.scheduler;denoise=1.0;model=$model;positive=@('2',0);negative=@('3',0);latent_image=@('4',0)}}
    $nodes['6']=@{class_type='VAEDecode';inputs=@{samples=@('5',0);vae=@('1',2)}}
    $nodes['7']=@{class_type='SaveImage';inputs=@{filename_prefix=$prefix;images=@('6',0)}}
    return @{nodes=$nodes;positive=$positive}
}
function Invoke-One($job,$scene,$prefix) {
    $graph=New-PromptGraph $job $scene $prefix
    $body=@{client_id=$clientId;prompt=$graph.nodes}|ConvertTo-Json -Depth 30
    $queued=Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/prompt" -ContentType 'application/json' -Body $body -TimeoutSec 60
    $deadline=(Get-Date).AddMinutes(30);$entry=$null
    do { Start-Sleep -Seconds 2;$history=Invoke-RestMethod "$script:ServerUrl/history/$($queued.prompt_id)" -TimeoutSec 30;$property=$history.PSObject.Properties[$queued.prompt_id];if($property -and $property.Value.status.completed){$entry=$property.Value;break} } while((Get-Date)-lt$deadline)
    if(-not $entry){throw 'Délai de génération dépassé.'}
    $messages=$entry.status.messages|ConvertTo-Json -Depth 30 -Compress
    if($messages -match 'execution_error'){throw "COMFY_EXECUTION_ERROR: $messages"}
    $image=$entry.outputs.'7'.images|Select-Object -First 1
    if(-not $image){throw 'Aucune image retournée.'}
    return @{image=$image;positive=$graph.positive;promptId=$queued.prompt_id}
}

$results=@(); if(Test-Path $statePath){$old=Get-Content $statePath -Raw|ConvertFrom-Json;$results=@($old.results)}
Save-State 'running' $null $results $runStarted
for($index=0;$index-lt$jobs.Count;$index++){
    $job=$jobs[$index];$scene=Get-Scene $job.sceneId;$base=('{0:D2}-{1}' -f ($index+1),$job.slug);$dir=Join-Path $root $job.stage;$png=Join-Path $dir "$base.png";$json=Join-Path $dir "$base.json"
    if((Test-Path $png)-and(Test-Path $json)){
        if(-not($results|Where-Object { $_.slug -eq $base })){$results=@($results)+[pscustomobject]@{slug=$base;status='completed';png=$png;json=$json}}
        Save-State 'running' $null $results $runStarted;Write-Host "[$($index+1)/$($jobs.Count)] reprise: $base";continue
    }
    Save-State 'running' $base $results $runStarted;$success=$false
    for($attempt=1;$attempt-le2;$attempt++){
        $started=Get-Date
        try{
            $generated=Invoke-One $job $scene "_overnight_tmp/$base";$source=Join-Path $script:OutputRoot (Join-Path $generated.image.subfolder $generated.image.filename);Move-Item -LiteralPath $source -Destination $png -Force
            $metadata=[ordered]@{index=$index+1;stage=$job.stage;scene=$scene.id;sceneSlug=$scene.slug;identityDescription=$config.identityDescription;defaultAppearance=$config.defaultAppearance;sceneDescription=$scene.sceneDescription;positivePrompt=$generated.positive;negativePrompt=$config.negativePrompt;image=(Split-Path $png -Leaf);reference=$job.reference;referencePath=if($job.reference-ne'none'){$config.references.$($job.reference)}else{$null};seed=$job.seed;weight=$job.weight;weightType=$job.weightType;startAt=$job.startAt;endAt=$job.endAt;combineEmbeds=$config.combineEmbeds;embedsScaling=$config.embedsScaling;checkpoint=$config.checkpoint;ipAdapterModel=if($job.reference-ne'none'){$config.ipAdapterModel}else{$null};clipVisionModel=if($job.reference-ne'none'){$config.clipVisionModel}else{$null};resolution=$config.resolution;sampler=$config.samplerDisplayName;scheduler='Karras';steps=$config.steps;cfg=$config.cfg;batchSize=1;attempt=$attempt;durationSeconds=[math]::Round(((Get-Date)-$started).TotalSeconds,3);generatedAt=(Get-Date).ToUniversalTime().ToString('o');promptId=$generated.promptId;comfyuiVersion=$comfyVersion;memoryMode=$runtimeState.memoryMode}
            $metadata|ConvertTo-Json -Depth 20|Set-Content -LiteralPath $json -Encoding utf8;$results=@($results|Where-Object { $_.slug -ne $base })+[pscustomobject]@{slug=$base;status='completed';png=$png;json=$json};$success=$true;Write-Host "[$($index+1)/$($jobs.Count)] OK $base";break
        }catch{
            $failure=[ordered]@{index=$index+1;slug=$base;attempt=$attempt;at=(Get-Date).ToUniversalTime().ToString('o');error=$_.Exception.Message};$failure|ConvertTo-Json -Compress|Add-Content -LiteralPath $failuresPath -Encoding utf8;Write-Warning "[$($index+1)/$($jobs.Count)] échec $attempt/2: $base"
            try{Invoke-RestMethod -Method Post -Uri "$script:ServerUrl/free" -ContentType 'application/json' -Body '{"unload_models":true,"free_memory":true}' -TimeoutSec 30|Out-Null}catch{}
        }
    }
    if(-not$success){$results=@($results|Where-Object { $_.slug -ne $base })+[pscustomobject]@{slug=$base;status='failed';png=$null;json=$null}}
    Save-State 'running' $null $results $runStarted
}
Save-State 'completed' $null $results $runStarted
Write-Host "Étude terminée: $root"
