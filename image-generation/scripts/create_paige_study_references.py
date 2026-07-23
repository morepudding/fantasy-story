from pathlib import Path
import json
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
source = ROOT / "image-generation/assets/paige/references/paige-face-canonical.png"
destination = source.parent / "study"
destination.mkdir(parents=True, exist_ok=True)

# PIL coordinates are (left, top, right, bottom), with right/bottom excluded.
crops = {
    "reference-full.png": (0, 0, 768, 1024),
    "reference-head.png": (36, 8, 732, 744),
    "reference-face.png": (130, 126, 638, 626),
}

with Image.open(source) as opened:
    canonical = ImageOps.exif_transpose(opened).convert("RGB")
if canonical.size != (768, 1024):
    raise SystemExit(f"Unexpected canonical size: {canonical.size}")

for name, box in crops.items():
    output = destination / name
    image = canonical.copy() if name == "reference-full.png" else canonical.crop(box)
    image.save(output, "PNG")

(destination / "crops.json").write_text(json.dumps({
    "source": str(source.relative_to(ROOT)).replace("\\", "/"),
    "sourceSize": {"width": canonical.width, "height": canonical.height},
    "coordinateConvention": "Pillow crop box: left, top, right-exclusive, bottom-exclusive",
    "crops": {name: {"box": box, "outputSize": {"width": box[2]-box[0], "height": box[3]-box[1]}} for name, box in crops.items()},
    "resampling": "none; crop only; no stretching",
}, indent=2), encoding="utf-8")
