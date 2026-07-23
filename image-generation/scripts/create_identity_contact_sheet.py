from pathlib import Path
import json
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
reference = ROOT / "image-generation/assets/paige/references/paige-face-canonical.png"
output_dir = ROOT / "image-generation/outputs/paige/identity-tests"
tests = sorted(output_dir.glob("paige-identity-test-*.png"))
if len(tests) != 4:
    raise SystemExit(f"Expected 4 identity tests, found {len(tests)}")

sources = [reference, *tests]
labels = ["CANONICAL 03", "TEST 01 - NEUTRAL", "TEST 02 - SMILE", "TEST 03 - ANNOYED", "TEST 04 - DARK OFFICE"]
panel_w, panel_h, margin, label_h = 512, 760, 18, 54
canvas = Image.new("RGB", (panel_w * len(sources), panel_h), (24, 24, 26))
draw = ImageDraw.Draw(canvas)
font = ImageFont.load_default(size=20)

for index, (source, label) in enumerate(zip(sources, labels)):
    with Image.open(source) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    fitted = ImageOps.contain(image, (panel_w - 2 * margin, panel_h - label_h - 2 * margin), Image.Resampling.LANCZOS)
    x0 = index * panel_w + (panel_w - fitted.width) // 2
    y0 = margin + (panel_h - label_h - 2 * margin - fitted.height) // 2
    canvas.paste(fitted, (x0, y0))
    box = draw.textbbox((0, 0), label, font=font)
    tx = index * panel_w + (panel_w - (box[2] - box[0])) // 2
    draw.text((tx, panel_h - label_h + 12), label, fill=(245, 245, 245), font=font)

sheet = output_dir / "paige-identity-comparison.png"
canvas.save(sheet, format="PNG")
(output_dir / "paige-identity-comparison.json").write_text(
    json.dumps({"layout": "five equal panels; aspect ratio preserved with contain", "sources": [str(p.relative_to(ROOT)).replace("\\", "/") for p in sources], "output": str(sheet.relative_to(ROOT)).replace("\\", "/")}, indent=2),
    encoding="utf-8",
)
print(sheet)
