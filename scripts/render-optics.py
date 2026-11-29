"""Generate the shared iris highlights at the master sprite's native resolution."""
from pathlib import Path
import math
from PIL import Image

ASSETS = Path(__file__).resolve().parents[1] / "assets"
SIZE = 1254
for level in ("max", "ultra"):
    plate = Image.new("RGBA", (SIZE, SIZE))
    pixels = plate.load()
    for cx, cy in ((531,500),(712,501)):
        for y in range(cy-38, cy+39):
            for x in range(cx-90, cx+91):
                dx, dy = abs(x-cx), abs(y-cy)
                radius = math.hypot(dx/22, dy/16)
                glow = math.exp(-1.4 * radius**2)
                core = max(0, min(1, (1-radius)*4))
                ring = .48 * math.exp(-((radius-.86)/.17)**2)
                ray = star = 0
                if level == "ultra":
                    ray = max(0,1-dx/89)**1.2 * math.exp(-dy/1.55)
                    star = max(0,1-dy/38)**1.4 * math.exp(-dx/1.4)
                alpha = min(1, max(core, ring, glow*.72, ray, star))
                white = min(1, max(core, ray, star, glow-.22))
                if alpha > .004:
                    pixels[x,y] = (round(165+90*white),round(105+150*white),255,round(255*alpha))
    plate.save(ASSETS/f"iris-{level}.png",optimize=True)
