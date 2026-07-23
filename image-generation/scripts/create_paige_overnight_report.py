from pathlib import Path
from datetime import datetime
import json
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "image-generation/outputs/paige/overnight-diagnostic"
SHEETS = OUT / "contact-sheets"
REPORTS = OUT / "reports"
STATE = OUT / "metadata/state.json"
SHEETS.mkdir(parents=True, exist_ok=True)
REPORTS.mkdir(parents=True, exist_ok=True)

records = []
for metadata_path in sorted(OUT.glob("0*/*.json")):
    data = json.loads(metadata_path.read_text(encoding="utf-8-sig"))
    image_path = metadata_path.with_suffix(".png")
    if image_path.exists():
        data["_image_path"] = image_path
        data["_metadata_path"] = metadata_path
        records.append(data)

font = ImageFont.load_default(size=18)
small = ImageFont.load_default(size=15)

def label(record):
    ref = record.get("reference", "none")
    return [
        f"#{record['index']:02d}  Scene {record['scene']}  seed {record['seed']}",
        f"ref {ref} | weight {record['weight']:.2f} | {record['weightType']}",
        f"start {record['startAt']:.2f} | end {record['endAt']:.2f}",
    ]

def make_sheet(filename, selected, columns=3, thumb=(360, 480)):
    selected = list(selected)
    if not selected:
        return None
    label_h, gap = 78, 12
    rows = (len(selected) + columns - 1) // columns
    canvas = Image.new("RGB", (columns * (thumb[0] + gap) + gap, rows * (thumb[1] + label_h + gap) + gap), (20, 20, 23))
    draw = ImageDraw.Draw(canvas)
    for i, record in enumerate(selected):
        col, row = i % columns, i // columns
        x = gap + col * (thumb[0] + gap)
        y = gap + row * (thumb[1] + label_h + gap)
        with Image.open(record["_image_path"]) as opened:
            image = ImageOps.exif_transpose(opened).convert("RGB")
        fitted = ImageOps.contain(image, thumb, Image.Resampling.LANCZOS)
        canvas.paste(fitted, (x + (thumb[0]-fitted.width)//2, y + (thumb[1]-fitted.height)//2))
        for line_no, text in enumerate(label(record)):
            draw.text((x, y + thumb[1] + 5 + line_no * 22), text, fill=(245,245,245), font=font if line_no == 0 else small)
    path = SHEETS / filename
    canvas.save(path, "PNG")
    return path

paths = {}
paths["baseline"] = make_sheet("01-baseline-no-ipadapter.png", (r for r in records if r["stage"] == "01-no-ipadapter"))
for scene in "ABC":
    paths[f"weightsScene{scene}"] = make_sheet(f"02-weights-scene-{scene.lower()}.png", (r for r in records if r["scene"] == scene and r["stage"] in ("01-no-ipadapter", "02-weight-full-reference")), columns=4)
for scene in "BC":
    paths[f"referencesScene{scene}"] = make_sheet(f"03-references-scene-{scene.lower()}.png", (r for r in records if r["stage"] == "03-reference-crops" and r["scene"] == scene), columns=3)
paths["schedule"] = make_sheet("04-weight-type-and-end-at.png", (r for r in records if r["stage"] == "04-weight-type-and-schedule"), columns=4)
for candidate in ("candidate-1", "candidate-2", "candidate-3"):
    paths[candidate] = make_sheet(f"05-robustness-{candidate}.png", (r for r in records if r["stage"] == "05-robustness" and candidate in r["_image_path"].name), columns=3)
paths["global"] = make_sheet("06-global-indexed.png", records, columns=6, thumb=(240,320))

state = json.loads(STATE.read_text(encoding="utf-8-sig")) if STATE.exists() else {}
failures = []
failure_path = OUT / "metadata/failures.jsonl"
if failure_path.exists():
    failures = [json.loads(line) for line in failure_path.read_text(encoding="utf-8-sig").splitlines() if line.strip()]
completed = len(records)
failed_jobs = int(state.get("failed", 0))
generated_starts = []
for r in records:
    if r.get("generatedAt"):
        generated = datetime.fromisoformat(r["generatedAt"].replace("Z", "+00:00"))
        generated_starts.append(generated.replace(tzinfo=None).timestamp() - float(r.get("durationSeconds", 0)))
start = datetime.fromtimestamp(min(generated_starts)) if generated_starts else (datetime.fromisoformat(state["startedAt"].replace("Z", "+00:00")) if state.get("startedAt") else None)
end = datetime.fromisoformat(state["updatedAt"].replace("Z", "+00:00")) if state.get("updatedAt") else None
if start and start.tzinfo is None and end and end.tzinfo is not None:
    end = end.replace(tzinfo=None)
duration = round((end-start).total_seconds(), 3) if start and end else None

configurations = [{k: r.get(k) for k in ("index","stage","scene","seed","reference","weight","weightType","startAt","endAt","embedsScaling","checkpoint","resolution","sampler","scheduler","steps","cfg")} for r in records]
results = {
    "schemaVersion": 1,
    "status": state.get("status", "unknown"),
    "factualObservations": {
        "imagesProduced": completed,
        "failedJobs": failed_jobs,
        "failedAttempts": len(failures),
        "durationSeconds": duration,
        "checkpointUnchanged": len({r["checkpoint"] for r in records}) <= 1,
        "batchSize": 1,
        "acceptedEaseOutValue": "ease out",
        "stage5ReferenceSelection": "reference-head.png used by explicit default; no automatic visual winner was asserted"
    },
    "interpretations": {
        "status": "qualitative visual review completed; final preference remains a human editorial choice",
        "checkpointSceneFollowingWithoutIPAdapter": "Mostly. B establishes a dark office and C an outdoor evening terrace, but A reads only mildly annoyed and C does not reliably keep the requested off-camera gaze.",
        "recognizableIdentityThreshold": "With the full reference, Paige is already recognizable at weight 0.55 in this set.",
        "canonicalCollapseThreshold": "Leakage begins at 0.55 rather than at a clean later threshold: the mint-green canonical clothing reappears and A loses much of the annoyed expression. At 0.70 and 0.85 the canonical portrait influence is stronger, although B and C retain some environmental cues.",
        "fullReferenceLeakageVsCrops": "Yes. The full reference produces the clearest mint-green clothing leakage. The head crop still transmits substantial green; the face crop gives noticeably more clothing freedom in B and C and reduces beige-background influence.",
        "headCropHairRetentionVsFaceCrop": "Slightly. Head preserves the full hair mass and length more consistently; face preserves facial identity but provides less evidence for the complete hairstyle.",
        "endAt075PromptFreedom": "Not consistently on its own. In the linear pairs, end_at 0.75 does not visibly remove the green-clothing bias or reliably strengthen the office scene.",
        "easeOutTradeoff": "Ease out changes composition and clothing more than linear and often reveals more office structure, while identity remains broadly recognizable. It does not consistently eliminate color leakage or improve every scene, so no automatic winner is asserted.",
        "secondSeedStability": "Facial identity is comparatively stable, but expression strength, framing, clothing details and environmental visibility vary materially between the original and +100 seeds. Candidate 3 is the most coherent for the two outdoor images in this small sample, but the annoyed expression remains weak and this is not a universal winner."
    },
    "contactSheets": {k: str(v.relative_to(ROOT)).replace("\\", "/") if v else None for k,v in paths.items()},
    "configurations": configurations,
    "technicalProblems": failures,
}
(REPORTS / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")

sheet_lines = "\n".join(f"- {name}: `{path.relative_to(ROOT).as_posix()}`" for name, path in paths.items() if path)
readme = f"""# Paige overnight diagnostic

## Résultat d'exécution

- Images produites : {completed}
- Jobs en échec : {failed_jobs}
- Tentatives en échec journalisées : {len(failures)}
- Durée totale : {duration if duration is not None else 'inconnue'} secondes
- Checkpoint : `RealVisXL_V5.0_Lightning_fp16.safetensors`
- Diffusion : 768×1024, DPM++ SDE, Karras, 5 steps, CFG 1.5, batch GPU 1
- IP-Adapter : Plus Face SDXL ViT-H, `K+V`, `concat`, start_at 0.0
- Valeur de schedule confirmée par le node installé : `ease out`

## Observations factuelles

Les fichiers, seeds et paramètres réels sont consignés dans chaque JSON adjacent au PNG et dans `results.json`. La référence `head` a été utilisée par défaut à l'étape 5 et pour les trois candidates, conformément au protocole : aucune sélection automatique fondée sur un score visuel n'a été faite.

## Interprétations à valider humainement

La revue ci-dessous est qualitative et directement fondée sur les planches ; aucun score arbitraire n'est utilisé. La préférence éditoriale finale reste à choisir humainement.

- Le checkpoint suit globalement les lieux et cadrages sans IP-Adapter : B installe bien un bureau sombre et C une terrasse extérieure du soir. A n'est toutefois que modérément agacée, et C ne conserve pas clairement le regard hors caméra.
- Avec la référence complète, Paige est déjà reconnaissable à 0.55. Mais la fuite commence aussi dès 0.55 : le vêtement vert menthe revient et l'expression annoyed est nettement étouffée. L'influence canonique augmente à 0.70 et 0.85, même si B et C gardent encore des indices de décor.
- La référence complète fuit davantage. Head conserve bien la masse et la longueur des cheveux mais transmet encore fortement le vert. Face libère davantage la tenue et réduit l'influence du fond beige, tout en gardant correctement le visage.
- `end_at 0.75` seul ne libère pas systématiquement le prompt dans les paires linear : le biais de vêtement vert reste visible et le bureau n'est pas toujours renforcé.
- `ease out` modifie davantage la composition et montre souvent plus de structure de bureau sans perdre totalement l'identité, mais ne supprime pas régulièrement la fuite de couleur ; aucun vainqueur automatique n'est déclaré.
- Entre seed originale et seed +100, le visage reste relativement stable, mais expression, cadrage, vêtement et visibilité du décor varient sensiblement. Candidate 3 est la plus cohérente sur les deux images outdoor de ce petit échantillon, sans être un vainqueur universel ; l'expression annoyed reste faible.

## Planches

{sheet_lines}

## Architecture des prompts

- `identityDescription` ne contient que les attributs physiques permanents de Paige.
- `defaultAppearance` contient coiffure habituelle, maquillage et tenue optionnelle par défaut ; il n'est pas injecté dans les scènes de l'étude.
- `sceneDescription` porte expression, pose, cadrage, tenue du moment, lieu, lumière et ambiance.
- La scène A ne contient aucun des termes contradictoires interdits.

## Configurations exactes

La liste exhaustive des {len(configurations)} configurations réellement produites est dans `results.json`, champ `configurations`. Les métadonnées adjacentes contiennent aussi le prompt positif complet, le prompt négatif, la version ComfyUI, le mode mémoire, la durée et le prompt ID.

## Problèmes techniques

Deux entrées de journal proviennent d'un défaut de post-traitement PowerShell après rendu réussi ; ce défaut a été corrigé et aucun job final n'est manquant. Une première sortie de l'index 04 était un bruit coloré malgré un statut ComfyUI complet : elle a été conservée dans `metadata/quarantine`, puis régénérée avec succès avec les mêmes paramètres. L'avertissement numérique `torchsde` sur une borne temporelle s'est répété sans bloquer les rendus.
"""
(REPORTS / "README.md").write_text(readme, encoding="utf-8")
print(f"Report and {sum(p is not None for p in paths.values())} sheets created under {OUT}")
