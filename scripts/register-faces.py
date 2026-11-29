"""Register the six expression plates from a 1024×1536 source atlas (Pillow)."""
from pathlib import Path
import argparse
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
NAMES = ("blink", "pat", "running", "completed", "failed", "needs_input")
# Landmarks in each 512px tile: horizontal center and resting mouth height.
CENTERS = [(257, 438), (257, 438), (258, 441), (258, 441), (258, 444), (258, 444)]
MASK_POINTS = [(435,482),(478,446),(518,431),(558,445),(595,467),
               (650,467),(681,440),(727,430),(765,447),(805,480),
               (801,503),(764,546),(742,578),(684,592),(625,600),
               (553,590),(505,573),(470,546),(444,510)]

def register(atlas):
    assert atlas.size == (1024, 1536)
    mask = Image.new("L",(1254,1254))
    ImageDraw.Draw(mask).polygon(MASK_POINTS, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(3))
    for i, (name,(cx,cy)) in enumerate(zip(NAMES,CENTERS)):
        col, row = i % 2, i // 2
        transform = (1/1.22, 0, 512*col + cx - 624/1.22,
                     0, 1/1.20, 512*row + cy - 568/1.20)
        plate = atlas.transform(mask.size, Image.Transform.AFFINE, transform, Image.Resampling.BICUBIC)
        # All eight layers share a square rig. Fully transparent pixels have zero RGB.
        layer = Image.new("RGBA", mask.size)
        # Preserve straight RGB in the feather to avoid dark seams.
        plate.putalpha(mask)
        layer.paste(plate, mask=mask.point(lambda alpha: 255 if alpha else 0))
        layer.save(ROOT/"assets"/f"face-{name}.png", optimize=True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("atlas",type=Path,nargs="?",default=ROOT/"assets/source/expressions.png")
    register(Image.open(parser.parse_args().atlas).convert("RGBA"))
