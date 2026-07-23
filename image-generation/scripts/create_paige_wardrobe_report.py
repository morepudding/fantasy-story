from pathlib import Path
from datetime import datetime
import json
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageStat

ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'image-generation/outputs/paige/wardrobe-pose-study';SHEETS=OUT/'contact-sheets';REPORTS=OUT/'reports';SHEETS.mkdir(parents=True,exist_ok=True);REPORTS.mkdir(parents=True,exist_ok=True)
config=json.loads((ROOT/'image-generation/config/paige-wardrobe-pose-study.json').read_text(encoding='utf-8'))
records=[]
for path in sorted(OUT.glob('scene-*/*.json')):
    r=json.loads(path.read_text(encoding='utf-8-sig'));r['_meta']=path;r['_image']=path.with_suffix('.png')
    if r['_image'].exists():
        with Image.open(r['_image']) as im:
            gray=ImageOps.grayscale(ImageOps.exif_transpose(im)).resize((128,128))
            r['_stddev']=ImageStat.Stat(gray).stddev[0]
        records.append(r)
font=ImageFont.load_default(size=17);small=ImageFont.load_default(size=14)
def key(r):return(int(r['scene']),int(r['seed']),0 if r['preset']=='SCENE_FREEDOM' else 1)
records.sort(key=key)
def labels(r):return[f"Scene {r['scene']} | seed {r['seed']}",f"{r['preset']} | ref {r['reference']}",f"w {r['weight']:.2f} | {r['weight_type']} | end {r['end_at']:.2f}"]
def sheet(name,chosen,columns=2,thumb=(350,467)):
    chosen=list(chosen);lh=72;gap=10;rows=(len(chosen)+columns-1)//columns;canvas=Image.new('RGB',(gap+columns*(thumb[0]+gap),gap+rows*(thumb[1]+lh+gap)),(20,20,23));draw=ImageDraw.Draw(canvas)
    for i,r in enumerate(chosen):
        col,row=i%columns,i//columns;x=gap+col*(thumb[0]+gap);y=gap+row*(thumb[1]+lh+gap)
        with Image.open(r['_image']) as opened:image=ImageOps.exif_transpose(opened).convert('RGB')
        fitted=ImageOps.contain(image,thumb,Image.Resampling.LANCZOS);canvas.paste(fitted,(x+(thumb[0]-fitted.width)//2,y+(thumb[1]-fitted.height)//2))
        for n,line in enumerate(labels(r)):draw.text((x,y+thumb[1]+4+n*21),line,fill=(245,245,245),font=font if n==0 else small)
    target=SHEETS/name;canvas.save(target,'PNG');return target
paths={}
for scene in config['scenes']:paths[f"scene{scene['id']}"]=sheet(f"scene-{scene['id']}-{scene['slug']}.png",(r for r in records if r['scene']==scene['id']),2)
paths['global']=sheet('global-32-indexed.png',records,4,(260,347))
paths['sensual']=sheet('sensual-scenes-05-08.png',(r for r in records if int(r['scene'])>=5),4,(260,347))
paths['presets']=sheet('preset-face-vs-head.png',records,2,(350,467))
body=[r for r in records if r['preset']=='SCENE_FREEDOM' and int(r['seed'])<610100]
paths['body']=sheet('body-consistency-eight-scenes.png',body,4,(260,347))

candidates=[]
for r in records:
    scene=next(s for s in config['scenes'] if s['id']==r['scene'])
    candidates.append({'status':'pending_review','scene':r['scene'],'seed':r['seed'],'preset':r['preset'],'imagePath':r['_image'].relative_to(ROOT).as_posix(),'metadataPath':r['_meta'].relative_to(ROOT).as_posix(),'intendedOutfit':scene['intendedOutfit'],'intendedPose':scene['intendedPose']})
(REPORTS/'candidates.json').write_text(json.dumps(candidates,indent=2,ensure_ascii=False),encoding='utf-8')
manifest=json.loads((OUT/'metadata/manifest.json').read_text(encoding='utf-8-sig'));failpath=OUT/'metadata/failures.jsonl';failures=[json.loads(x) for x in failpath.read_text(encoding='utf-8-sig').splitlines() if x.strip()] if failpath.exists() else []
starts=[]
for r in records:
    dt=datetime.fromisoformat(r['date'].replace('Z','+00:00')).replace(tzinfo=None);starts.append(dt.timestamp()-float(r['duration']))
end=datetime.fromisoformat(manifest['updatedAt'].replace('Z','+00:00')).replace(tzinfo=None);duration=round(end.timestamp()-min(starts),3) if starts else None
results={'imagesProduced':len(records),'failedJobs':sum(1 for j in manifest['jobs'] if j['status']=='failed'),'quarantinedJobs':sum(1 for j in manifest['jobs'] if j['status']=='quarantined'),'failedAttempts':len(failures),'durationSeconds':duration,'parameters':{'checkpoint':config['checkpoint'],'resolution':config['resolution'],'sampler':config['samplerDisplayName'],'scheduler':'Karras','steps':config['steps'],'cfg':config['cfg'],'batchSize':1,'weight':0.65,'weightType':'ease out','startAt':0.0,'endAt':0.75,'embedsScaling':'K+V','combineEmbeds':'concat'},'automaticChecks':{'allImagesReadable':len(records)==32,'grayscaleStddevRange':[round(min((r['_stddev'] for r in records),default=0),3),round(max((r['_stddev'] for r in records),default=0),3)]},'visualObservations':{
    'status':'qualitative review completed; no arbitrary scoring used',
    'mintGreenLeakage':'Observable despite the negative prompt, especially in scenes 01, 02, 04 and 07. It affects tops, blouses, lounge wear or underwear depending on the seed/preset.',
    'outfitCompliance':'Strong in scene 03 (burgundy evening dress) and scene 08 (opaque black bodysuit). Scene 06 broadly follows black lingerie plus white shirt. Scene 01 misses the requested black tank in all four images. Scene 05 changes garment type/color between seeds. Scene 07 does not keep the shirt covering both chest and pelvis in all images.',
    'poseCompliance':'Simple standing and stool poses work best. Scene 03 and scene 08 are reliable. Scene 01 is usable but often framed above mid-thigh. Scene 02 only loosely suggests leaning on a desk. Scene 04 is seated but not consistently sideways with one raised knee. Scene 07 fails the requested upright kneeling pose and becomes seated.',
    'faceStability':'High within each seed and broadly recognizable across the study. Face and head presets are extremely close for a given scene/seed; seed changes affect apparent face shape and styling more than preset changes.',
    'bodyStability':'General adult curvy build is retained, but bust prominence, waist-to-hip impression and visible leg proportions vary with outfit, crop and seed. Scene 05 and scene 06 amplify bust presentation relative to several clothed scenes.'},
    'interpretationsForHumanValidation':{
    'facePresetFidelity':'The face preset appears sufficiently faithful for this exploratory study and often gives nearly the same identity as head while allowing occasional clothing/color changes.',
    'headPresetConstraint':'Head does not universally constrain composition more, but it more often reintroduces green/teal clothing in scene 02 and some other pairs. The difference is smaller than expected at these settings.',
    'bodyCoherence':'Coherent at the level of a curvy adult build, not yet stable enough for definitive reusable body assets because bust, waist and thigh presentation shift noticeably across crops and garments.',
    'mostReliablePoses':['scene 03 simple standing three-quarter pose','scene 08 seated upright on stool','scene 01 simple standing kitchen pose, with framing caveat','scene 05 simple poolside standing pose, with outfit/framing caveat'],
    'futureAssetCandidates':['scene 03 evening dress','scene 08 black bodysuit','selected scene 06 open-shirt lingerie images after human review'],
    'possibleFuturePoseControlNeeds':['scene 07 upright kneeling and over-the-shoulder pose','scene 04 sideways sofa pose with one knee raised','scene 02 controlled desk lean at mid-thigh framing','scene 06 precise seated leg placement','scene 05 consistent mid-thigh poolside framing']},
    'contactSheets':{k:v.relative_to(ROOT).as_posix() for k,v in paths.items()},'technicalProblems':failures}
(REPORTS/'results.json').write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8')
links='\n'.join(f"- {k}: `{v.relative_to(ROOT).as_posix()}`" for k,v in paths.items())
readme=f"""# Paige wardrobe and pose study

## Observations factuelles

- Images produites : {len(records)}/32
- Jobs en échec : {results['failedJobs']}
- Sorties en quarantaine : {results['quarantinedJobs']}
- Tentatives échouées : {len(failures)}
- Durée totale : {duration} secondes
- Pipeline : RealVisXL V5.0 Lightning, 768×1024, DPM++ SDE, Karras, 5 steps, CFG 1.5, batch 1
- IP-Adapter : poids 0.65, ease out, start_at 0.0, end_at 0.75, K+V, concat
- Les 32 images sont des candidats `pending_review`; aucune n'est approuvée ou copiée dans la bibliothèque persistante.

### Tenues, fuite et sécurité

- Aucune sortie corrompue ou constituée de bruit n'a été observée. Aucune nudité explicite, téton ou organe génital visible n'a été relevé.
- Une fuite vert menthe/vert sarcelle demeure visible malgré le prompt négatif, particulièrement dans les scènes 01, 02, 04 et 07.
- La scène 03 respecte très bien la robe bordeaux et la scène 08 le bodysuit noir opaque. La scène 06 suit globalement lingerie noire et chemise blanche.
- La scène 01 ne produit pas le débardeur noir demandé. La scène 05 varie entre maillot une-pièce rouge et bikini clair. La scène 07 ne garantit pas que la chemise couvre seule poitrine et bassin.

### Poses, visage et silhouette

- Les poses debout simples de la scène 03 et la pose sur tabouret de la scène 08 sont les plus fiables.
- La scène 02 ne réalise que partiellement l'appui sur le bureau. La scène 04 ne maintient pas régulièrement la position latérale avec un genou relevé. La scène 07 échoue sur la pose agenouillée et devient assise.
- Le visage est très stable à seed identique ; face et head sont souvent presque identiques. Les changements de seed produisent davantage de variation que le changement de crop.
- La silhouette conserve globalement une carrure adulte curvy, mais la poitrine, la taille et les proportions visibles des cuisses changent sensiblement selon tenue, seed et cadrage.

Aucun score arbitraire n'est calculé.

## Interprétations à valider humainement

- Le preset face semble suffisamment fidèle pour l'exploration et offre parfois plus de liberté vestimentaire. Le preset head ne contraint pas systématiquement davantage, mais réintroduit plus souvent le vert dans certaines paires, notamment la scène 02.
- La cohérence corporelle est suffisante pour comparer des directions, pas encore pour déclarer des assets corporels définitifs.
- Les scènes 03 et 08 sont les meilleurs futurs candidats ; certaines images de la scène 06 peuvent aussi être retenues après revue humaine.
- Un futur contrôle de pose serait surtout utile pour 07 (agenouillée et regard par-dessus l'épaule), 04 (assise latérale/genou relevé), 02 (appui bureau), puis 06 et 05 pour verrouiller jambes et cadrage.

## Planches

{links}

## Catalogue

`image-generation/outputs/paige/wardrobe-pose-study/reports/candidates.json`
"""
(REPORTS/'README.md').write_text(readme,encoding='utf-8');print(f"Created {len(paths)} sheets and {len(candidates)} candidates")
