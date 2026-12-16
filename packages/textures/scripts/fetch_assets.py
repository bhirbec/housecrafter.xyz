# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Download ambientCG 1K-JPG sets and write the recompressed maps the CAD uses to assets/<id>/.

Usage (from packages/textures):
  uv run scripts/fetch_assets.py <assetId> [...]   download the maps and write the thumb
  uv run scripts/fetch_assets.py --thumbs          rewrite every thumb from the colour map on disk (no network)
"""
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / "assets"
# Map suffix in the ambientCG zip -> (output name, PIL mode, JPEG quality). Normals stay
# high quality: block artefacts there show up as faceting under light.
MAPS = {
    "Color": ("color.jpg", "RGB", 82),
    "NormalGL": ("normal.jpg", "RGB", 90),
    "Roughness": ("roughness.jpg", "L", 80),
    "AmbientOcclusion": ("ao.jpg", "L", 80),
}
THUMB_PX = 160


def write_thumb(out: Path) -> int:
    """The picker's thumbnail: the centre square of the colour map on disk, 160 px. Returns its size."""
    color = Image.open(out / "color.jpg").convert("RGB")
    side = min(color.size)
    left, top = (color.width - side) // 2, (color.height - side) // 2
    thumb = color.crop((left, top, left + side, top + side)).resize((THUMB_PX, THUMB_PX), Image.Resampling.LANCZOS)
    thumb.save(out / "thumb.jpg", "JPEG", quality=80, optimize=True, progressive=True)
    return (out / "thumb.jpg").stat().st_size


def fetch(asset_id: str) -> None:
    url = f"https://ambientcg.com/get?file={asset_id}_1K-JPG.zip"
    req = urllib.request.Request(url, headers={"User-Agent": "housecrafter-textures"})
    with urllib.request.urlopen(req) as r:
        archive = zipfile.ZipFile(io.BytesIO(r.read()))
    out = ASSETS / asset_id
    out.mkdir(parents=True, exist_ok=True)
    for suffix, (name, mode, quality) in MAPS.items():
        member = f"{asset_id}_1K-JPG_{suffix}.jpg"
        if member not in archive.namelist():
            if suffix != "AmbientOcclusion":
                raise SystemExit(f"{asset_id}: missing {member}")
            continue
        img = Image.open(io.BytesIO(archive.read(member))).convert(mode)
        img.save(out / name, "JPEG", quality=quality, optimize=True, progressive=True)
    write_thumb(out)
    print(asset_id, sum(f.stat().st_size for f in out.iterdir()) // 1024, "KiB")


if __name__ == "__main__":
    if sys.argv[1:] == ["--thumbs"]:
        for out in sorted(p for p in ASSETS.iterdir() if p.is_dir()):
            print(out.name, "thumb", write_thumb(out), "B")
    else:
        for arg in sys.argv[1:]:
            fetch(arg)
