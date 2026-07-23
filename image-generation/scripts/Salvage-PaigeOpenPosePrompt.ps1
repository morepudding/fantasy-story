param([Parameter(Mandatory)][string]$PromptId,[Parameter(Mandatory)][string]$Pose,[Parameter(Mandatory)][long]$Seed,[Parameter(Mandatory)][double]$Strength,[Parameter(Mandatory)][int]$Steps,[Parameter(Mandatory)][string]$OutputDirectory,[Parameter(Mandatory)][string]$BaseName)
. (Join-Path $PSScriptRoot 'Common.ps1')
$history=Invoke-RestMethod "$script:ServerUrl/history/$PromptId" -TimeoutSec 30
$entry=$history.PSObject.Properties[$PromptId].Value
if(-not $entry.status.completed){throw "Prompt non termine: $PromptId"}
$image=$entry.outputs.'7'.images|Select-Object -First 1
if(-not $image){throw 'Aucune image dans historique.'}
New-Item -ItemType Directory -Force -Path $OutputDirectory|Out-Null
$source=Join-Path $script:OutputRoot (Join-Path $image.subfolder $image.filename)
$png=Join-Path $OutputDirectory "$BaseName.png"
Move-Item -LiteralPath $source -Destination $png -Force
$prompt=$entry.prompt[2];$positive=$prompt.'2'.inputs.text;$negative=$prompt.'3'.inputs.text
$poseSlug=@{'01'='front';'02'='three-quarter';'03'='profile';'04'='seated'}[$Pose]
$start=[long]$entry.status.messages[0][1].timestamp;$finish=[long]$entry.status.messages[-1][1].timestamp
$stats=Invoke-RestMethod "$script:ServerUrl/system_stats"
$meta=[ordered]@{poseId=$Pose;poseMapPath="image-generation/assets/paige/poses/maps/pose-$Pose-$poseSlug.png";poseJsonPath="image-generation/assets/paige/poses/json/pose-$Pose-$poseSlug.json";poseSourcePath=if($Pose-eq'03'){$null}else{"image-generation/assets/paige/poses/sources/pose-$Pose-$poseSlug-source.png"};seed=$Seed;controlNetEnabled=($Strength-gt0);controlNetModel='xinsir-controlnet-openpose-sdxl-1.0-fp16.safetensors';controlNetSha256='b8524e557a7df60d081f5d4a0eb109967d107df217943bf88c2d99b9ebcc06c5';strength=$Strength;startPercent=0.0;endPercent=1.0;ipAdapterConfiguration=@{reference='reference-face.png';weight=0.65;weightType='ease out';startAt=0.0;endAt=0.75;embedsScaling='K+V';combineEmbeds='concat'};checkpoint='RealVisXL_V5.0_Lightning_fp16.safetensors';resolution=@{width=768;height=1024};steps=$Steps;cfg=1.5;sampler='DPM++ SDE';scheduler='Karras';positivePrompt=$positive;negativePrompt=$negative;duration=[math]::Round(($finish-$start)/1000,3);gpu='NVIDIA GeForce GTX 1660 SUPER';memoryMode='dynamic';comfyuiVersion=$stats.system.comfyui_version;customNodeCommits=@{ipAdapter='b188a6cb39b512a9c6da7235b880af42c78ccd0d';controlnetAux='e8b689a513c3e6b63edc44066560ca5919c0576e'};date=[DateTimeOffset]::FromUnixTimeMilliseconds($finish).UtcDateTime.ToString('o');promptId=$PromptId;status='completed'}
$meta|ConvertTo-Json -Depth 20|Set-Content (Join-Path $OutputDirectory "$BaseName.json") -Encoding utf8
