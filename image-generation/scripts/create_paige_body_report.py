from pathlib import Path
from datetime import datetime
import json
from PIL import Image,ImageDraw,ImageFont,ImageOps,ImageStat
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'image-generation/outputs/paige/body-canonical-study';SHEETS=OUT/'contact-sheets';REPORTS=OUT/'reports';SHEETS.mkdir(parents=True,exist_ok=True);REPORTS.mkdir(parents=True,exist_ok=True)
config=json.loads((ROOT/'image-generation/config/paige-body-canonical-study.json').read_text(encoding='utf-8'));records=[]
for p in sorted(OUT.glob('family-*/*.json')):
 r=json.loads(p.read_text(encoding='utf-8-sig'));r['_meta']=p;r['_image']=p.with_suffix('.png')
 if r['_image'].exists():
  with Image.open(r['_image']) as im:r['_std']=ImageStat.Stat(ImageOps.grayscale(im).resize((128,128))).stddev[0]
  records.append(r)
records.sort(key=lambda r:(r['family'],r['viewId']));font=ImageFont.load_default(size=17);small=ImageFont.load_default(size=14)
def make(name,items,cols=4,thumb=(280,373)):
 items=list(items);lh=72;gap=10;rows=(len(items)+cols-1)//cols;c=Image.new('RGB',(gap+cols*(thumb[0]+gap),gap+rows*(thumb[1]+lh+gap)),(20,20,23));d=ImageDraw.Draw(c)
 for i,r in enumerate(items):
  x=gap+(i%cols)*(thumb[0]+gap);y=gap+(i//cols)*(thumb[1]+lh+gap)
  with Image.open(r['_image']) as im:pic=ImageOps.contain(ImageOps.exif_transpose(im).convert('RGB'),thumb,Image.Resampling.LANCZOS)
  c.paste(pic,(x+(thumb[0]-pic.width)//2,y+(thumb[1]-pic.height)//2));lines=[f"{r['family']} | view {r['viewId']} | seed {r['seed']}","ref face | weight 0.65 | ease out","end 0.75"]
  for n,line in enumerate(lines):d.text((x,y+thumb[1]+4+n*21),line,fill=(245,245,245),font=font if n==0 else small)
 target=SHEETS/name;c.save(target);return target
paths={}
for f in config['families']:paths[f"family-{f['id']}"]=make(f"family-{f['id']}.png",(r for r in records if r['family']==f['displayName']))
for v in config['views']:paths[f"view-{v['id']}"]=make(f"view-{v['id']}-{v['slug']}.png",(r for r in records if r['viewId']==v['id']))
paths['global']=make('global-16.png',records,4)
candidates=[]
for f in config['families']:
 group=[r for r in records if r['family']==f['displayName']];candidates.append({'family':f['displayName'],'seed':f['seed'],'status':'pending_review','images':[{'view':r['view'],'imagePath':r['_image'].relative_to(ROOT).as_posix(),'metadataPath':r['_meta'].relative_to(ROOT).as_posix()} for r in group]})
(REPORTS/'candidates.json').write_text(json.dumps(candidates,indent=2,ensure_ascii=False),encoding='utf-8')
m=json.loads((OUT/'metadata/manifest.json').read_text(encoding='utf-8-sig'));fp=OUT/'metadata/failures.jsonl';failures=[json.loads(x) for x in fp.read_text(encoding='utf-8-sig').splitlines() if x.strip()] if fp.exists() else [];starts=[]
for r in records:starts.append(datetime.fromisoformat(r['date'].replace('Z','+00:00')).replace(tzinfo=None).timestamp()-r['duration'])
end=datetime.fromisoformat(m['updatedAt'].replace('Z','+00:00')).replace(tzinfo=None).timestamp();duration=round(end-min(starts),3) if starts else None
results={'imagesProduced':len(records),'durationSeconds':duration,'failedJobs':sum(j['status']=='failed' for j in m['jobs']),'failedAttempts':len(failures),'quarantinedJobs':sum(j['status']=='quarantined' for j in m['jobs']),'automaticChecks':{'allReadable':len(records)==16,'stddevRange':[round(min((r['_std'] for r in records),default=0),3),round(max((r['_std'] for r in records),default=0),3)]},'observations':{'status':'visual review completed; no winner selected','global':{'face':'Paige remains broadly recognizable, but apparent face shape and maturity shift between some views and families.','outfit':'The requested identical matte-black high-neck mid-thigh unitard is not respected across all images. Colors, necklines, leg cuts and garment construction vary.','pose':'Most requested rotations and anatomical poses are not followed. Several images add a forbidden hand-on-hip pose; the side profiles are especially unreliable.','framing':'Most views stop around upper thigh rather than mid-calf, and the profile/detail distinctions are frequently lost.','anatomy':'No gross corruption or extra/missing limb was observed, but pose and garment changes prevent clean measurement of body consistency.'},'families':{
 'FAMILY A':{'classification':'visibly inconsistent candidate','face':'Similar overall, but view 03 is more tightly cropped and changes the apparent face/body relationship.','shoulders':'Apparent width changes with crop and arm placement.','bust':'Strongly inconsistent; view 03 becomes a black bra-like close crop with a much larger apparent bust.','waistHipsThighs':'Not comparable cleanly because views, garment and framing change.','legs':'Not shown to mid-calf.','outfit':'Fails: beige/grey garments in views 01, 02 and 04; bra-like black top in view 03; low necklines.','pose':'Fails: view 03 is not a side profile and multiple images use a hand on hip.','anatomyPerspective':'No gross limb corruption, but framing/perspective are inconsistent.'},
 'FAMILY B':{'classification':'partially coherent candidate','face':'Highly similar across the four images.','shoulders':'Appears stable.','bust':'Appears comparatively stable.','waistHipsThighs':'General build is comparatively stable across views.','legs':'Not shown to mid-calf.','outfit':'Most consistent family, but neckline remains scoop rather than high crew and fitted shorts are not consistently mid-thigh.','pose':'Fails view separation: all four images remain close to frontal; profile is not produced.','anatomyPerspective':'No obvious anatomical corruption; restricted pose diversity limits validation.'},
 'FAMILY C':{'classification':'visibly inconsistent candidate','face':'Recognizable but changes in apparent maturity and jaw/eye presentation.','shoulders':'Changes with repeated hands-on-hips posture.','bust':'Moderate variation from garment construction and angle.','waistHipsThighs':'Hip and thigh impression changes between brief-cut and short-cut garments.','legs':'Not shown to mid-calf.','outfit':'Fails: thin straps, low neckline, brief-cut and short-cut variations.','pose':'Fails: views 01 and 02 are nearly duplicated; view 03 is not a profile; hands on hips dominate.','anatomyPerspective':'No gross corruption, but pose repetition prevents multi-view assessment.'},
 'FAMILY D':{'classification':'partially coherent candidate','face':'Broadly stable and recognizable.','shoulders':'Fairly stable, though arm position changes the apparent width.','bust':'Varies moderately; view 04 introduces visible cup construction and greater prominence.','waistHipsThighs':'General build is fairly stable, with changes caused by angle and high-cut leg openings.','legs':'Not shown to mid-calf.','outfit':'Fails exact specification: scoop/low neck, high-cut legs, and cup seams in view 04.','pose':'Fails: repeated hand-on-hip; view 03 is three-quarter rather than clean profile.','anatomyPerspective':'No gross anatomical corruption; camera/framing remain too similar across views.'}}},'validation':{'sixteenReadableImages':len(records)==16,'sixteenAdjacentJson':len(records)==16,'fourViewsPerFamily':all(len([r for r in records if r['family']==f['displayName']])==4 for f in config['families']),'samePromptedOutfit':True,'sameObservableOutfit':False,'samePromptedStudio':True,'sameObservableStudio':True,'noCorruptedCandidate':True,'allCandidatesPendingReview':all(c['status']=='pending_review' for c in candidates),'missionFullyConformant':False},'contactSheets':{k:v.relative_to(ROOT).as_posix() for k,v in paths.items()},'technicalProblems':failures}
(REPORTS/'results.json').write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8');links='\n'.join(f"- {k}: `{v.relative_to(ROOT).as_posix()}`" for k,v in paths.items())
(REPORTS/'README.md').write_text(f"""# Paige body canonical study

## Exécution factuelle

- Images : {len(records)}/16
- Échecs définitifs : {results['failedJobs']}
- Reprises : {len(failures)}
- Quarantaines : {results['quarantinedJobs']}
- Durée : {duration} secondes
- Preset unique : face, weight 0.65, ease out, start 0.0, end 0.75, K+V, concat
- Diffusion : RealVisXL V5.0 Lightning, 768×1024, DPM++ SDE, Karras, 5 steps, CFG 1.5, batch 1, mémoire dynamic

## Observations vérifiables

Les 16 fichiers sont lisibles et aucun bruit/corruption n'a été observé. Le studio gris est globalement respecté. En revanche, la tenue identique et les quatre angles demandés ne sont pas respectés de manière fiable : les images restent exploitables pour diagnostiquer le pipeline, mais la validation complète du protocole est négative. Aucun score et aucun gagnant ne sont produits.

### FAMILY A — visibly inconsistent candidate

- Visage globalement reconnaissable, mais la vue 03 change fortement cadrage et rapport visage/corps.
- Poitrine, taille et épaules ne sont pas comparables proprement : la vue 03 devient un cadrage brassière noire avec poitrine beaucoup plus présente.
- Tenue incorrecte : beige/gris sur 01, 02 et 04, brassière noire sur 03, décolletés bas.
- Profil absent, mains sur la hanche, cadrages ne descendant pas à mi-mollet.

### FAMILY B — partially coherent candidate

- Visage, épaules, poitrine et carrure générale relativement stables.
- Famille la plus homogène sur le vêtement, mais col rond bas au lieu du col haut et jambes du vêtement trop courtes.
- Les quatre vues restent presque frontales : aucun vrai profil. Jambes non visibles jusqu'à mi-mollet.

### FAMILY C — visibly inconsistent candidate

- Visage reconnaissable mais variations de maturité apparente et de structure.
- Hanches/cuisses changent avec les coupes culotte/short ; fines bretelles et décolleté non conformes.
- Vues 01 et 02 presque dupliquées, vue 03 non latérale, mains sur les hanches dominantes.

### FAMILY D — partially coherent candidate

- Visage et carrure générale assez stables.
- Poitrine plus marquée en vue 04 avec construction de bonnets visible ; coupe de jambe haute et col bas non conformes.
- Profil absent et main sur hanche répétée ; cadrages trop proches entre vues.

### Validation

- 16 PNG et 16 JSON : oui.
- Quatre fichiers par famille : oui.
- Même prompt de tenue et même studio : oui.
- Même tenue observable : non.
- Quatre vues anatomiques observables conformes : non.
- Candidats tous `pending_review` : oui.
- Corps canonique sélectionné : non.

## Planches

{links}

## Candidats

Les quatre familles sont `pending_review` dans `reports/candidates.json`.
""",encoding='utf-8');print(f"Created {len(paths)} sheets and {len(candidates)} families")
