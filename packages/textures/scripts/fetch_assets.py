# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""Download ambientCG 1K-JPG sets and write the recompressed maps the CAD uses to assets/<id>/.

Usage: uv run scripts/fetch_assets.py <assetId> [...]   (from packages/textures)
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
    print(asset_id, sum(f.stat().st_size for f in out.iterdir()) // 1024, "KiB")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        fetch(arg)
