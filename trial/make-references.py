"""Draw the six built-in illustrations offline with Pillow. No external assets."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageColor
from math import sin, cos, pi
from random import Random
import hashlib

OUT = Path(__file__).parent / 'references'
S = 3
W, H = 640, 480
white = '#fff9e7'
ink = '#133554'

def start(top, bottom):
    global canvas, d, rng
    rng = Random(858)
    canvas = Image.new('RGB', (W*S, H*S))
    d = ImageDraw.Draw(canvas)
    a, b = map(ImageColor.getrgb, (top, bottom))
    for y in range(H*S):
        t = y / (H*S)
        d.line((0,y,W*S,y), tuple(round(u+(v-u)*t) for u,v in zip(a,b)))

def points(p): return [round(x*S) for x in p]
def rect(c,*p): d.rectangle(points(p), c)
def poly(c,*p): d.polygon(points(p), c)
def line(c,w,*p): d.line(points(p), c, width=round(w*S), joint='curve')
def oval(c,x,y,w,h=None,stroke=0):
    h = h or w
    d.ellipse(points((x-w,y-h,x+w,y+h)), fill=None if stroke else c, outline=c, width=max(1,round(stroke*S)))

def spark(x,y,r,c=white):
    poly(c,x,y-r,x+r*.22,y-r*.22,x+r,y,x+r*.22,y+r*.22,x,y+r,x-r*.22,y+r*.22,x-r,y,x-r*.22,y-r*.22)

def cloud(x,y,s):
    for dx,dy,r in [(0,0,20),(27,-8,28),(53,1,16)]: oval(white,x+dx*s,y+dy*s,r*s)
    rect(white,x-19*s,y,x+70*s,y+13*s)

def birds(x,y):
    for i in range(3):
        u,v = x+i*26,y-(i%2)*13
        line(ink,2,u-6,v-4,u,v,u+7,v-5)

def save(name):
    dest = OUT / (name+'.jpg')
    if dest.exists(): raise FileExistsError(dest)
    img = canvas.resize((W,H),Image.Resampling.LANCZOS)
    img.save(dest,quality=94,subsampling=0,optimize=True)
    print(name,hashlib.sha256(dest.read_bytes()).hexdigest()[:16])

# Campus courtyard with receding arcade, book and paper plane.
start('#74cce9','#fff2d3')
oval('#ffda77',489,144,78)
cloud(342,190,.86);cloud(522,82,.55);birds(274,149)
for x in range(0,660,35): oval('#55978b',x,rng.randint(317,360),48)
rect('#29746e',0,370,640,480)
for i in range(7):
    x = 217+i*65
    rect('#f7af73',x,265,x+65,390)
    rect(white,x,276,x+58,380)
    oval('#366489',x+28,315,20)
    rect('#366489',x+8,315,x+48,380)
    line('#86bacc',3,x+28,295,x+28,380)
rect('#ad4437',206,253,640,268)
rect('#f9cf92',338,200,452,392)
rect(white,351,209,438,392)
poly('#d4503c',314,217,395,161,477,217)
poly('#ffbb63',339,208,395,170,451,208)
oval(ink,395,252,24);oval(white,395,252,20);line(ink,2,395,236,395,252,406,259)
rect(ink,373,307,417,390);oval(ink,395,307,22)
for i in range(4):rect('#ffe2af',329-i*10,388+i*6,462+i*10,391+i*6)
for x,y,r in [(61,293,71),(164,355,54),(551,336,49),(618,271,70)]:
    oval('#0f575d',x,y,r,r*1.36);oval('#399672',x-10,y-12,r*.79,r*1.1)
    line(ink,5,x,y-25,x,430);line(ink,4,x,y+28,x-24,y)
poly('#70ad71',0,408,640,435,640,480,0,480)
poly('#f7d190',331,410,460,410,580,480,129,480)
poly(white,53,133,201,80,134,157,109,135,89,167,91,139)
poly('#5081a2',91,139,201,80,109,135,89,167)
save('晴空校园')

# Athletics track, staggered lanes and finish flags.
start('#ffbc56','#ffedd1')
oval('#fff1b1',498,103,68)
for i in range(3):line(white,3,350+i*24,141+i*11,610+i*20,65+i*11)
poly('#163f63',0,260,640,135,640,480,0,480)
for i in range(8):
    y = 235+i*13
    line('#488596',3,0,y,640,y-125)
for i in range(5):
    x=72+119*i;y=245-i*23
    line(ink,4,x,y,x,y-76);poly(white if i%2 else '#e64936',x,y-76,x+51,y-66,x,y-49)
rect('#57bb94',0,303,640,480)
for i in range(7):
    x,y=95-i*27,524+i*39
    oval('#d93c38' if i%2 else '#f45437',x,y,763-i*67,310+i*17)
    oval(white,x,y,763-i*67,310+i*17,3)
oval('#65c494',-80,765,339,406)
for i in range(7):
    x=185+i*70
    line(white,6,x,439-i*25,x+54,427-i*25)
for i in range(4):
    for j in range(13):
        x=422+i*13+j*6;y=249+j*17-i*3
        poly(ink if (i+j)%2 else white,x,y,x+13,y-3,x+19,y+14,x+6,y+17)
save('追风跑道')

# Two sizes of bears sharing an open picture book.
start('#fff0cc','#f9aa75')
oval('#ffcb76',180,252,186);oval('#ffe199',180,252,159)
for x,y,r in [(83,74,9),(360,140,16),(415,227,7),(55,187,13),(312,52,8)]:spark(x,y,r)
oval('#f38465',284,482,420,116)
for x,y,s,c in [(149,238,1,'#b45431'),(310,296,.68,'#e58b39')]:
    for k in [-1,1]:
        oval(c,x+k*65*s,y-52*s,34*s);oval('#ffb18b',x+k*65*s,y-52*s,20*s)
    oval(c,x,y+111*s,110*s,98*s);oval(c,x,y,96*s,83*s)
    oval('#ffe1af',x,y+22*s,42*s,34*s)
    for k in [-1,1]:
        oval(ink,x+k*35*s,y-9*s,5*s,7*s);oval('#f59272',x+k*58*s,y+13*s,12*s,7*s)
    oval(ink,x,y+13*s,13*s,8*s);line(ink,2,x,y+20*s,x,y+30*s,x-8*s,y+34*s)
    line(ink,2,x,y+30*s,x+8*s,y+34*s)
poly('#1a6274',95,332,224,360,371,327,352,429,225,453,110,421)
poly(white,98,322,205,340,224,354,250,337,371,316,371,327,224,365,95,332)
line('#6fc7bd',4,224,365,225,451);spark(167,389,19,'#ffcc65')
oval('#b45431',108,386,21,26);oval('#e58b39',355,386,18,22)
for x in [213,239]:oval('#e75a4b',x,87,17)
poly('#e75a4b',198,95,254,95,226,125)
save('亲子共读')

# Luminous chemistry apparatus on an orbital grid.
start('#101235','#453285')
for i in range(140):oval('#888ada',rng.randrange(W),rng.randrange(H),rng.choice([.5,1,1.3]))
for i in range(4):oval('#6854b4',460,252,129+i*18,129+i*18,1)
for i in range(3):
    t=i*pi/3
    coords=[]
    for j in range(151):
        a=j*pi/75;u,v=186*cos(a),56*sin(a)
        coords.extend((460+u*cos(t)-v*sin(t),244+u*sin(t)+v*cos(t)))
    line('#9f88ed',2,*coords)
    oval('#f9bc5d',coords[40],coords[41],7)
poly('#294986',426,148,494,148,494,232,567,359,555,374,363,374,352,357,426,232)
poly('#0fc7cb',399,283,440,279,487,294,526,286,563,354,555,368,365,368,358,354)
line('#9dfaff',6,426,148,426,232,352,357,363,374,555,374,567,359,494,232,494,148)
rect('#a8fbff',414,136,506,153);rect('#4c78d7',421,141,499,148)
for i in range(4):line(white,3,405-i*9,287+i*16,426-i*9,287+i*16)
for x,y,r in [(446,231,7),(486,257,13),(467,84,11),(431,58,6),(464,317,15),(510,336,6)]:oval('#9dfaff',x,y,r,stroke=3)
for x,y in [(321,121),(595,109),(301,386),(536,62)]:spark(x,y,11)
save('荧光实验室')

# Architectural study of a modern library and repeating stairs.
start('#cee4e7','#f6eddb')
oval('#ee804f',151,130,71);birds(263,82)
poly('#3e6482',0,259,210,159,210,470,0,480)
poly('#faf6e9',210,159,553,258,553,470,210,470)
for i in range(9):
    x=228+i*35;y=190+i*10
    poly('#779fb1',x,y,x+19,y+5,x+19,411,x,411)
    poly(ink,x,y,x+6,y+2,x+6,410,x,410)
for i in range(8):
    x=i*25
    line('#1e4767',9,x,276-i*12,x,453)
poly('#dd6e45',287,322,640,273,640,480,287,480)
poly('#f8b16b',287,322,165,354,165,480,287,480)
oval(ink,462,393,70);rect(ink,392,393,532,480)
for i in range(10):
    rect('#fce8c4',320-i*33,403+i*8,640,408+i*8)
    rect('#8a4c43',320-i*33,409+i*8,640,412+i*8)
save('几何图书馆')

# Nature print, reflected sunlight and layered pines.
start('#f9eac3','#8ec6a9')
oval('#f9ac57',338,183,67)
for j,c in enumerate(['#9ebea3','#639f8b','#397b74','#17545a']):
    p=[0,360]
    for i in range(18):
        x=i*40
        p.extend([x,172+39*j+64*sin(x/91+j*.79)+rng.randrange(-19,19)])
    poly(c,*p,680,380)
rect('#5bb5a5',0,318,640,480)
for i in range(70):
    y=rng.randrange(320,480);x=rng.randrange(0,640)
    line('#9ed7bd' if i%2 else '#458f88',1,x,y,x+rng.randrange(12,74),y)
for i in range(30):
    x=337+rng.randrange(-28,28);y=321+i*4
    line('#f9e1a0',2,x-18,y,x+22,y)
for k in [-1,1]:
    oval('#123e44',320+k*343,490,242,92)
    for j in range(12):
        x=320+k*(133+j*19);y=457-j*6;h=rng.randrange(45,112)+j*13
        for i in range(4):
            r=h*(.09+i*.035);v=y-h+i*h*.18
            poly('#103c41',x,v,x-r,v+h*.47,x+r,v+h*.47)
birds(166,120)
save('松林湖光')
