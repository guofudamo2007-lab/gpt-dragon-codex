"""Build the registered texture atlas, weighted rest mesh and FK animation tracks.
Run from any directory with Python 3, Pillow and NumPy. No runtime dependency.
Paths below were traced on 1.6x crops of the 1254 px original, with cubic controls.
"""
from pathlib import Path
import json
import math
import re
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
original = Image.open(ASSETS / "dragon-awake.png").convert("RGBA")
idle = Image.open(ASSETS / "dragon-idle.png").convert("RGBA")
donor = Image.open(ROOT / "art/underpaint.png").convert("RGBA")
# Clear isolated generative alpha noise, retaining the continuous AA contour.
alpha = donor.getchannel("A")
island = alpha.point(lambda a: 255 if a > 32 else 0)
ImageDraw.floodfill(island, (625, 500), 128)
support = island.point(lambda a: 255 if a == 128 else 0).filter(ImageFilter.MaxFilter(5))
donor.putalpha(ImageChops.multiply(alpha, support))

arm = """M 595 62 C 576 70 551 70 532 83 C 512 96 501 116 491 135
 C 480 123 473 133 467 140 C 450 138 453 151 457 158 C 450 164 450 170 445 175
 L 439 190 Q 381 225 339 252 Q 338 262 346 274 Q 354 286 347 291
 Q 341 298 353 304 Q 347 313 366 317 C 345 335 309 351 309 381
 C 308 404 324 422 341 423 Q 351 430 365 422 Q 376 428 390 414
 Q 418 392 419 368 Q 430 367 434 355 Q 429 376 442 372 Q 450 379 457 373
 Q 464 378 470 362 L 501 308 C 495 284 504 259 531 250
 Q 539 247 538 240 L 545 215 Q 537 194 544 171 Q 554 134 574 110 Z"""
wing = """M 461 167 C 420 162 401 151 383 141 C 359 140 340 134 329 119
 Q 347 128 360 118 C 345 105 330 92 340 76 C 365 38 337 30 306 52
 Q 298 59 295 55 Q 285 53 279 66 C 171 96 56 150 26 252
 Q 21 277 33 264 C 94 198 179 195 207 283 Q 211 299 217 286
 C 252 222 312 244 326 288 Q 330 297 334 284 L 347 268
 L 376 253 L 466 197 Z"""
tail = """M 104 482 C 48 502 4 570 17 649 C 25 724 103 786 211 776
 Q 271 670 303 599 Q 272 580 258 556 L 294 500 L 287 499 Q 274 515 252 526 Q 246 530 251 537
 Q 238 558 215 571 Q 209 575 218 581 Q 207 598 188 605 Q 177 610 184 615
 Q 169 629 153 622 Q 146 621 146 630 Q 133 632 121 619 Q 119 610 111 615
 Q 102 606 102 594 Q 102 588 94 590 Q 88 575 91 563 Q 92 555 85 558
 Q 89 521 108 492 Q 114 481 104 482 Z"""


def cut(path, right=False):
    tokens = iter(re.findall(r"[MLQCZ]|-?\d+(?:\.\d+)?", path))
    points = []
    for op in tokens:
        if op == "Z":
            break
        n = {"M": 1, "L": 1, "Q": 2, "C": 3}[op]
        controls = [np.array([float(next(tokens)), float(next(tokens))]) for _ in range(n)]
        if n == 1:
            points.append(controls[0])
        else:
            knots = [points[-1]] + controls
            for t in np.linspace(0, 1, 17)[1:]:
                points.append(sum(math.comb(n, k) * t**k * (1-t)**(n-k) * v
                                  for k, v in enumerate(knots)))
    # Right and left outlines meet the two shoulders at different angles.
    px = [((620 + (668-x)/1.6 if right else 215+x/1.6)*3, (590+y/1.6)*3) for x,y in points]
    mask = Image.new("L", (3762,3762))
    ImageDraw.Draw(mask).polygon(px, fill=255)
    return mask.resize(original.size, Image.Resampling.LANCZOS)


def plate(mask, source=original):
    result = source.copy()
    result.putalpha(ImageChops.multiply(source.getchannel("A"), mask))
    return result


def ramp(a,b,x):
    t = np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)


y,x = np.ogrid[:1254,:1254]
# Preserve the original face, central bodice, skirt and feet. The new hair
# painting is exposed only where the missing appendages used to occlude it.
sides = ramp(25,65,abs(x-626))
replace = ramp(596,617,y) * (1-ramp(884,946,y)) * sides
clean = original.copy()
clean.putalpha(ImageChops.subtract(original.getchannel("A"),cut(tail)))
back = Image.composite(donor, clean, Image.fromarray(np.uint8(255*replace)))
sleepmask = Image.new("L",idle.size)
ImageDraw.Draw(sleepmask).ellipse((415,370,835,644),fill=255)
sleepmask = sleepmask.filter(ImageFilter.GaussianBlur(5))
# Extend the scale texture under the dress. The visible root is mostly hidden in
# the master; without this overlap it would detach on the cheer upstroke.
tail_skin = plate(cut(tail))
# Continue the buried arc using the scale rows from the intact central section.
# Sample across the rows, so highlights and the thin dark contour follow the
# curve even at full extension. All coordinates below are rest-image pixels.
pixels = np.array(tail_skin)
extended = np.zeros_like(pixels)
xs = [332,350,375,410,450,489,524]
tops = [970,955,934,910,891,883,884]
bottoms = [1075,1075,1070,1055,1032,1004,978]
for destination in range(320,525):
    source = 302 + int(30 - abs((destination-302) % 60 - 30))
    occupied = np.nonzero(pixels[945:1100,source,3]>110)[0]+945
    first,last = occupied[0]-1,occupied[-1]+1
    top = first if destination<=332 else np.interp(destination,xs,tops)
    bottom = last if destination<=332 else np.interp(destination,xs,bottoms)
    rows = np.arange(int(top),int(bottom)+1)
    origin = first + (rows-top)*(last-first)/(bottom-top)
    for channel in range(4):
        extended[rows,destination,channel] = np.interp(origin,np.arange(1254),pixels[:,source,channel])
blend = np.broadcast_to(ramp(321,345,x),(1254,1254))
buried = Image.composite(Image.fromarray(extended),tail_skin,Image.fromarray(np.uint8(blend*255)))
parts = {"tail":buried, "body":back, "wingL":plate(cut(wing)),
         "wingR":plate(cut(wing,True)), "armL":plate(cut(arm)),
         "armR":plate(cut(arm,True)), "sleepFace":plate(sleepmask,idle)}

# Parent indices precede children. Pivots use rest-image coordinates, Y down.
bones = [
    ("root",-1,626,1076), ("spine",0,625,794), ("head",1,624,623),
    ("shoulderL",1,567,647), ("elbowL",3,509,698), ("wristL",4,469,799),
    ("shoulderR",1,684,647), ("elbowR",6,743,698), ("wristR",7,784,799),
    ("wingL",1,505,698), ("wingR",1,748,698),
    ("tailRoot",0,478,934), ("tailTip",11,312,1011)
]


def weight(name,x,y):
    if name == "body":
        if y <= 608: return (2,2,0)
        if y < 684: return (2,1,ramp(608,684,y))
        return (1,0,ramp(744,905,y))
    if name == "sleepFace": return (2,2,0)
    if name == "tail": return (11,12,1-ramp(266,359,x))
    if name.startswith("wing"): return (9,9,0) if name=="wingL" else (10,10,0)
    side = 3 if name=="armL" else 6
    if y < 756: return (side,side+1,ramp(671,728,y))
    return (side+1,side+2,ramp(782,822,y))


atlas = Image.new("RGBA",(1540,1450))
locations = {"body":(3,3),"wingL":(820,3),"wingR":(820,210),"armL":(1190,4),
             "armR":(1190,265),"tail":(820,434),"sleepFace":(820,700)}
layers = []
for name, picture in parts.items():
    left,top,right,bottom = picture.getchannel("A").getbbox()
    width,height = right-left,bottom-top
    ax,ay = locations[name]
    atlas.paste(picture.crop((left,top,right,bottom)),(ax,ay))
    step = 48 if name=="body" else 34
    xs = np.linspace(left,right,math.ceil(width/step)+1)
    ys = np.linspace(top,bottom,math.ceil(height/step)+1)
    if name=="body": ys = sorted(set([*ys,608,642,684,744,794,905]))
    vertices = []
    for vy in ys:
        for vx in xs:
            a,b,t = weight(name,vx,vy)
            vertices.append([round(vx,2),round(vy,2),a,b,round(float(t),4)])
    layers.append(dict(name=name,rect=[left,top,width,height],atlas=[ax,ay,width,height],
                       cols=len(xs),vertices=vertices))
atlas = atlas.crop((0,0,atlas.getbbox()[2]+2,atlas.getbbox()[3]+2))
atlas.save(ASSETS/"body-atlas.png",optimize=True)

# Degrees in parent space: spine, neck, left upper/forearm/hand, right chain,
# left/right wings and the two tail joints. Distinct cyclic anticipation and
# drag are baked before interpolation so the two renderers share identical FK.
poses = {
 "reading":     [1,4, -25,-23,10, 22,24,-8, 3,-3, 2,-3],
 "writing":     [2,5, -18,-10,4, 32,24,-12, 2,-3, 4,-5],
 "idle":        [0,-1, 3,-4,1, -2,4,-1, 0,0, 0,0],
 "running":     [-2,3, -4,-14,9, -8,26,-10, 8,-10, -10,15],
 "needs_input": [3,4, 6,-3,4, -21,-15,-9, -5,-13, 10,-12],
 "completed":   [-1,-3, 19,24,7, -27,-37,-6, 15,-16, 16,21],
 "failed":      [2,-5, -8,-12,-8, 10,15,12, -13,14, -12,-18],
 "pat":         [-3,-4, -8,-18,-6, 10,19,8, 5,-6, 17,18]
}
waves = {
 "reading":     [.5,1.6, 1,2,1, 2,5,5, 1,2, 3,4],
 "writing":     [.7,1.1, 1,1,1, 2,3.5,7, 1,2, 3,4],
 "idle":        [1.25,1.4, 3,3,2, 2,3,2, 5,5, 7,6],
 "running":     [1,1.5, 3,7,5, 5,9,6, 6,6, 8,9],
 "needs_input": [1.1,2.5, 3,4,2, 4,7,8, 6,5, 9,7],
 "completed":   [2,2, 8,11,7, 9,10,8, 10,11, 13,10],
 "failed":      [1,1.5, 2,4,3, 2,4,3, 3,4, 4,5],
 "pat":         [2,2.3, 5,7,4, 5,8,4, 8,9, 12,14]
}
phase = [0,-0.45,-0.3,-0.9,-1.35,0.5,0.0,-0.55,0.4,-0.1,-0.85,-1.7]
direction = [1,1,1,1,1,-1,-1,-1,1,-1,1,1]
clips = {}
for form, gain, period in [("sleepy",.68,4.2),("awake",1,3.2),("awakened",1.15,2.7)]:
    for activity,pose in poses.items():
        frames=[]
        for sample in range(20):
            theta = 2*math.pi*sample/20
            world = [np.eye(3)]
            for i,(_,parent,px,py) in enumerate(bones[1:]):
                wave = math.sin(theta+phase[i])
                if activity=="writing" and i in (5,6,7): wave=math.sin(theta*3+phase[i])
                angle = gain*(pose[i]+direction[i]*waves[activity][i]*wave)
                if form=="sleepy" and i==1: angle+=2.5
                rad=math.radians(angle)
                c,s=math.cos(rad),math.sin(rad)
                dx = 0
                dy = (-3.8*gain*(.5+.5*math.sin(theta))) if i==0 else 0
                local=np.array([[c,-s,px-c*px+s*py+dx],[s,c,py-s*px-c*py+dy],[0,0,1]])
                world.append(world[parent]@local)
            frames.append([[round(float(v),5) for v in [m[0,0],m[1,0],m[0,1],m[1,1],m[0,2],m[1,2]]] for m in world])
        clips[form+"-"+activity]={"period":round(period*({"pat":.48,"completed":.68,"running":.81}.get(activity,1)),3),"frames":frames}
data=dict(size=1254,bones=[dict(name=n,parent=p,pivot=[x,y]) for n,p,x,y in bones],layers=layers,clips=clips)
(ASSETS/"body-rig.json").write_text(json.dumps(data,separators=(",",":"))+"\n",encoding="utf-8")
