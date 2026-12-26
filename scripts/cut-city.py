"""Turns the two paintings of the city, and the people, into what the game needs.

Usage: python -I scripts/cut-city.py <folder with the paintings>   (needs numpy and opencv)
The paintings themselves are never committed, only what comes out of here.
It takes the painted ship off the pad (yours stands there), takes the ring off the
tower (it turns), works out how far away everything is, and in which order the
city wakes up.
"""
import base64, sys
import cv2, numpy as np
SRC = sys.argv[1]; ART = 'src/demos/art/'
A=cv2.imread(SRC+'/04-City-Asleep.png').astype('f4'); B=cv2.imread(SRC+'/05-City-Restored.png').astype('f4')
# The painter's camera: level, with the horizon at YH. The ring on the pad is 7 m wide each way.
F,YH,CX,CY=1714.,724.,465.,1249.; D=F*7/328; H=(CY-YH)/F*D
HI,WI=A.shape[:2]
SHIP=np.zeros((HI,WI),'u1')
cv2.fillPoly(SHIP,[np.array([(276,1228),(372,1192),(368,1162),(398,1162),(455,1156),(480,1144),(535,1146),(570,1166),(566,1194),(638,1232),(632,1252),(604,1286),(480,1290),(280,1276),(272,1255)])],255)
EMB=np.zeros((HI,WI),'u1'); cv2.fillPoly(EMB,[np.array([(366,1280),(560,1280),(530,1330),(490,1350),(440,1350),(400,1330)])],255)
def toworld(X,Y):
    z=F*H/(Y-YH); return (X-CX)*z/F, D-z   # x right, v towards you
def toimg(x,v):
    z=D-v; return CX+F*x/z, YH+F*H/z
def fill(im):
    X,Y=np.meshgrid(np.arange(WI,dtype='f4'),np.arange(1130,1300,dtype='f4')); x,v=toworld(X,Y)
    out=im[1130:1300].copy(); hole=(SHIP[1130:1300]>0)
    acc=np.zeros_like(out); w=np.zeros(out.shape[:2],'f4')
    bad=cv2.dilate(SHIP,np.ones((5,5)))|EMB
    # Pale slabs and creepers belong where they are, not copied across the ring.
    for p in ([(780,1235),(905,1240),(905,1320),(785,1310)],[(500,1355),(660,1350),(700,1450),(520,1450)]): cv2.fillPoly(bad,[np.array(p)],255)
    green=((im[...,1]-im[...,0]>14)|(im[...,2]-im[...,1]>95)).astype('u1')*255; bad=bad|cv2.dilate(cv2.morphologyEx(green,cv2.MORPH_OPEN,np.ones((3,3))),np.ones((5,5)))
    red=(im[...,2]-np.maximum(im[...,1],im[...,0])>70)
    for th in (78,-72,100,-98,58,-50,125,-130):
        c,s=np.cos(np.radians(th)),np.sin(np.radians(th))
        sx,sy=toimg(x*c-v*s,x*s+v*c); sx=sx.astype('f4'); sy=sy.astype('f4')
        px=cv2.remap(im,sx,sy,cv2.INTER_CUBIC); b=cv2.remap(bad,sx,sy,cv2.INTER_LINEAR)
        ok=((b==0)&(sx>70)&(sx<WI-70)).astype('f4')
        ok=cv2.erode(ok,np.ones((7,7)))
        k=ok*(1-np.clip(w,0,1)); acc+=px*k[...,None]; w+=k
    f=acc/np.maximum(w,1e-3)[...,None]
    m=cv2.GaussianBlur(hole.astype('f4'),(0,0),1.6)[...,None]; m=np.clip(m*1.6,0,1)
    res=out*(1-m)+f*m
    soft=cv2.medianBlur(np.clip(res,0,255).astype('u1'),5).astype('f4'); mh=cv2.dilate(hole.astype('u1'),np.ones((9,9)))[...,None]; res=np.where(mh>0,soft,res)
    # The very middle was never seen from anywhere: quiet stone, with the seams carried through.
    mid=((w<0.5)&(cv2.dilate(hole.astype('u1'),np.ones((5,5)))>0)).astype('u1'); mid=cv2.dilate(mid,np.ones((5,5)))
    small=cv2.inpaint(np.clip(res,0,255).astype('u1'),cv2.dilate(mid,np.ones((3,3))),9,cv2.INPAINT_TELEA).astype('f4')
    r=np.hypot(x,v); flat=(r>3.7)&(r<5.2)&(cv2.dilate(bad[1130:1300],np.ones((9,9)))==0)
    grey=np.median(im[1130:1300][flat],axis=0); small=np.broadcast_to(grey,res.shape).astype('f4')*(1+0.10*((v[...,None])/5))
    base=np.array([np.median(im[1200:1240,200:270,c]) for c in range(3)]) if False else None
    rng=np.random.default_rng(4); g=cv2.GaussianBlur(rng.normal(0,1,mid.shape).astype('f4'),(0,0),1.1)*7+cv2.GaussianBlur(rng.normal(0,1,mid.shape).astype('f4'),(0,0),sigmaX=9,sigmaY=3)*22
    stone=small+g[...,None]
    line=np.zeros(mid.shape,'u1')
    for a in range(9,369,30):
        p=[toimg(np.cos(np.radians(a))*r,np.sin(np.radians(a))*r) for r in (2.1,5.4)]
        cv2.line(line,tuple(int(round(k*8)) for k in (p[0][0],p[0][1]-1130)),tuple(int(round(k*8)) for k in (p[1][0],p[1][1]-1130)),255,1,cv2.LINE_AA,3)
    q=np.array([toimg(np.cos(t)*2.1,np.sin(t)*2.1) for t in np.linspace(0,2*np.pi,90)]); q[:,1]-=1130
    cv2.polylines(line,[np.round(q*8).astype('i4')],True,255,1,cv2.LINE_AA,3)
    stone=stone*(1-line[...,None]/255*0.5)
    k=np.clip(cv2.GaussianBlur(mid.astype('f4'),(0,0),2)*1.5,0,1)[...,None]
    res=np.clip(res*(1-k)+stone*k,0,255); w=np.maximum(w,mid)
    im2=im.copy(); im2[1130:1300]=np.where((w>0)[...,None],res,out)
    # The far lip of the pad, behind the canopy, is the other side of itself.
    xs=np.arange(452,580); k=np.clip((1168-np.arange(1134,1168))/8,0,1)[:,None,None]*np.clip((xs-452)/6,0,1)[None,:,None]
    im2[1134:1168,xs]=im2[1134:1168,xs]*(1-k)+im[1134:1168,2*465-xs]*k
    return im2, w

def poly(*p):
    m=np.zeros((HI,WI),'u1'); cv2.fillPoly(m,[np.array(p,'i4')],255); return m>0
# ---- The ring round the tower ----
RING=cv2.fitEllipse(np.array([(362,478),(383,481),(417,414),(460,386),(515,360),(560,343),(633,333),(651,341),(628,366),(583,395),(540,417),(504,435),(440,466),(371,448)],'f4'))
def unring(im):
    m=np.zeros((HI,WI),'u1'); (x,y),(w,h),a=RING
    for grow in (-14,-5,4,13): cv2.ellipse(m,((x,y),(w+grow,h+grow),a),255,10)
    cv2.ellipse(m,(630,346),(40,26),-25,0,360,255,-1); cv2.ellipse(m,(380,462),(40,26),-50,0,360,255,-1)
    spire=poly((478,300),(530,300),(556,500),(455,500))
    out=cv2.inpaint(np.clip(im,0,255).astype('u1'),m,5,cv2.INPAINT_NS).astype('f4')
    # Over the spire its lines run straight down, so carry them through.
    for px in range(455,557):
        ys=np.where((m[:,px]>0)&spire[:,px])[0]
        for run in np.split(ys,np.where(np.diff(ys)>1)[0]+1) if len(ys) else []:
            p,q=im[run[0]-2,px],im[run[-1]+2,px]; t=np.linspace(0,1,len(run))[:,None]; out[run,px]=p*(1-t)+q*t
    return out
a,_=fill(A); b,_=fill(B); a=unring(a); b=unring(b)
# ---- How far away everything is, in metres ----
Y,X=np.mgrid[0:HI,0:WI].astype('f4')
far=np.interp(Y,[0,560,640,760,860,1000,1100,1170],[520,520,330,210,150,115,95,84]).astype('f4')
tower=poly((500,270),(512,270),(556,460),(612,690),(560,770),(400,770),(372,690),(430,540),(450,470)); far[tower]=250
dome=poly((736,800),(745,740),(800,680),(870,680),(941,740),(941,900),(725,915)); far[dome]=105
right=poly((640,985),(725,900),(941,890),(941,1200),(730,1140),(730,1060),(640,1080)); far[right]=88
left=poly((0,640),(120,650),(180,790),(60,820),(0,840)); far[left]=120
hangar=poly((0,850),(60,825),(150,805),(240,810),(330,850),(400,930),(440,1050),(430,1110),(210,1150),(0,1150)); far[hangar]=72
padtop=np.clip(F*H/np.maximum(Y-YH,1),0,200)
t=np.linspace(0,2*np.pi,200); edge=np.array([(465+478*np.cos(k),1290+148*np.sin(k)) for k in t])
pad=poly(*[tuple(p) for p in np.round(edge)])|(Y>1290)
rails=poly((25,1190),(110,1150),(350,1128),(360,1165),(110,1215),(25,1235))|poly((550,1128),(700,1138),(925,1190),(925,1235),(700,1180),(550,1160))
far=np.where(rails,F*H/np.maximum(np.where(X<450,1235-(X-25)*0.225,1160+(X-550)*0.19)-YH,1),far)
far=np.where(pad,padtop,far); far=np.where(Y>1435,np.minimum(far,F*H/(1435-YH)),far)
red=lambda im: (im[...,2]-np.maximum(im[...,1],im[...,0])>62)
def leafy(im,zone,k=7):
    m=(red(im)&zone).astype('u1')*255; m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((k,k))); return m>0
near=poly((0,1255),(110,1275),(230,1370),(345,1400),(390,1440),(350,1625),(0,1672))|poly((520,1672),(700,1580),(850,1480),(941,1480),(941,1672))
far=np.where(leafy(b,near,15),24.,far)
side=poly((0,480),(130,520),(215,660),(60,720),(0,740))|poly((0,790),(70,810),(75,890),(0,910))|poly((0,955),(110,960),(210,1100),(200,1140),(30,1180),(0,1200)); far=np.where(leafy(b,side,15),52.,far)
side2=poly((800,1140),(850,1020),(941,1010),(941,1200)); far=np.where(leafy(b,side2,15),50.,far)
GW,GH=80,142
inv=cv2.GaussianBlur((1/far).astype('f4'),(0,0),9)
gx=np.linspace(0,WI-1,GW+1).round().astype(int); gy=np.linspace(0,HI-1,GH+1).round().astype(int)
g=1/inv[np.ix_(gy,gx)]; code=np.clip(np.round(np.log(g/15)/np.log(600/15)*255),0,255).astype('u1')
open('src/demos/relief.ts','w').write(f"""// Made by scripts/cut-city.py. How far away each part of the painted city is.
export const RELIEF = {{ w: {GW}, h: {GH}, near: 15, far: 600, data: '{base64.b64encode(code.tobytes()).decode()}' }} as const;
/** The painter's camera, in pixels of the painting: its lens, the horizon, the middle of the pad, how far that is and how high you stand. */
export const PAINTED = {{ w: {WI}, h: {HI}, lens: {F:.0f}, horizon: {YH:.0f}, x: {CX:.0f}, y: {CY:.0f}, away: {D:.3f}, high: {H:.3f}, ring: {{ x: {RING[0][0]:.1f}, y: {RING[0][1]:.1f}, a: {max(RING[1])/2:.1f}, b: {min(RING[1])/2:.1f}, tip: {RING[2]:.1f} }} }} as const;
""")
# ---- The order in which it wakes ----
rng=np.random.default_rng(7)
def soft(s):
    n=cv2.GaussianBlur(rng.normal(0,1,(HI,WI)).astype('f4'),(0,0),s); return n/np.abs(n).max()
region=np.full((HI,WI),1,'u1')                                    # the terraces near you
region[(Y<1000)&(X<330)]=5; region[(X>330)&(X<700)&(Y<1010)&(Y>770)]=6; region[(X>=600)&(Y<1010)]=7
region[(Y<770)&(X<=370)]=5; region[(Y<770)&(X>=600)]=7
region[tower|poly((370,770),(372,690),(430,540),(500,270),(512,270),(612,690),(612,770))]=4
region[dome]=3; region[poly((0,850),(60,815),(150,800),(240,805),(330,845),(410,930),(445,1052),(0,1052))]=2
region[pad|rails]=0
base=np.zeros((HI,WI),'f4')
for r in range(8):
    m=region==r
    if not m.any(): continue
    d=np.hypot((X-CX)/(1.0 if r else 1),(Y-CY)*(1 if r else 2.6)); lo,hi=np.percentile(d[m],[1,99]); base[m]=np.clip((d[m]-lo)/(hi-lo),0,1)
order=np.clip(0.12+base*0.62+soft(16)*0.3+soft(5)*0.12,0.03,0.95)
warm=((b[...,2]>192)&(b[...,1]>112)&(b[...,2]-b[...,0]>66)&(b.sum(2)-a.sum(2)>60)&~red(b)).astype('u1')
warm=cv2.morphologyEx(warm,cv2.MORPH_CLOSE,np.ones((5,5)))
n,lab,st,_=cv2.connectedComponentsWithStats(warm); keep=st[:,4]>=9; keep[0]=False
lamp=keep[lab]; when=np.zeros(n,'f4')
for i in np.where(keep)[0]:
    m=lab==i; when[i]=np.clip(0.1+base[m].mean()*0.66+rng.uniform(-0.16,0.16),0.04,0.93)
dist,near_lab=cv2.distanceTransformWithLabels((~lamp).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
pix=np.zeros(near_lab.max()+1,'f4'); pix[near_lab[lamp]]=when[lab[lamp]]
halo=np.clip(1-dist/16,0,1); order=order*(1-halo)+pix[near_lab]*halo
water=(poly((345,605),(375,605),(375,672),(345,672))|poly((570,775),(625,775),(625,850),(570,850))|poly((545,915),(578,915),(585,1000),(545,1000))|poly((455,1105),(490,1105),(490,1140),(455,1140))|poly((525,1040),(550,1040),(550,1090),(525,1090)))
sway=cv2.GaussianBlur(cv2.dilate((red(b)&~poly((85,810),(135,810),(135,985),(85,985))&~poly((800,815),(842,815),(842,915),(800,915))&~pad|(red(b)&near)).astype('f4'),np.ones((3,3))),(0,0),3)
# The painted people only come out once nearly everything is lit.
dark=((b.sum(2)<215)&(a.sum(2)-b.sum(2)>45)&(Y>690)&(Y<1075)).astype('u1'); n2,l2,s2,_=cv2.connectedComponentsWithStats(dark)
few=np.isin(l2,[i for i in range(1,n2) if 5<=s2[i,3]<=34 and 3<=s2[i,2]<=30 and s2[i,4]>=14]); stand=np.zeros((HI,WI),bool)
for x0,x1,y in ((498,562,858),(528,566,921),(436,560,998),(238,388,1046),(676,772,988),(758,822,1066),(850,888,1060),(832,872,926),(842,874,812)): stand[y-32:y+3,x0:x1]=True
few&=stand; few=cv2.GaussianBlur(cv2.dilate(few.astype('u1'),np.ones((5,5))).astype('f4'),(0,0),1.2)
order=np.maximum(order,few*0.93)
# Sky: the plain violet behind everything, so the ring can pass behind the spire.
sky=((a[...,0]>a[...,1]+22)&(a[...,2]>a[...,1]+8)&(a.sum(2)>330)&(Y<600)).astype('u1'); sky=cv2.morphologyEx(sky,cv2.MORPH_OPEN,np.ones((3,3)))
n3,l3,_,_=cv2.connectedComponentsWithStats(sky); sky=l3==l3[20,20]
# 0 to 7 is the part of the city, 8 more is a lamp in it, 16 is falling water, 17 is sky.
bits=np.where(sky,17,np.where(water&~lamp,16,region.astype(int)+8*lamp.astype(int)))
half=lambda m: m[::2,::2]
marks=np.dstack([half(np.clip(sway,0,1)*255)//16*16,half(bits*8),half(order*255)//4*4]).astype('u1')   # B sway, G what, R when
cv2.imwrite(ART+'city-marks.webp',marks,[cv2.IMWRITE_WEBP_QUALITY,101])
for name,im,q in (('asleep',a,80),('restored',b,82)): cv2.imwrite(ART+f'city-{name}.webp',np.clip(im,0,255).astype('u1'),[cv2.IMWRITE_WEBP_QUALITY,q])
# ---- Leaves to creep further in ----
def sprig(x0,y0,x1,y1,k=9):
    c=A[y0:y1,x0:x1]; m=red(c).astype('u1')*255; m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(k,k)))
    if y0==1250: m[(near[y0:y1,x0:x1]==0)]=0
    n,l,s,_=cv2.connectedComponentsWithStats(255-m); m[np.isin(l,[i for i in range(1,n) if s[i,4]<420])]=255
    odd=((m>0)&~cv2.dilate(red(c).astype('u1'),np.ones((3,3))).astype(bool)).astype('u1')*255; c=cv2.inpaint(np.clip(c,0,255).astype('u1'),odd,4,cv2.INPAINT_TELEA).astype('f4')
    n,l,s,_=cv2.connectedComponentsWithStats(m); m=np.isin(l,[i for i in range(1,n) if s[i,4]>700]).astype('f4'); m=cv2.GaussianBlur(m,(0,0),0.8)
    return np.dstack([c,m*255])
sheet=np.zeros((512,768,4),'f4')
for i,box in enumerate([(0,1250,384,1634),(557,1488,941,1672),(0,480,215,690)]):
    s=sprig(*box); k=min(384/s.shape[1],(512 if i==0 else 256)/s.shape[0],1.0 if i<2 else 1.4); s=cv2.resize(s,None,fx=k,fy=k,interpolation=cv2.INTER_AREA)
    x,y=(0,0) if i==0 else (384,0 if i==1 else 220); sheet[y:y+s.shape[0],x:x+s.shape[1]]=s
sheet[...,:3]=np.where(sheet[...,3:]<4,(40,20,90),sheet[...,:3])
cv2.imwrite(ART+'city-leaves.webp',np.clip(sheet,0,255).astype('u1'),[cv2.IMWRITE_WEBP_QUALITY,78])
# ---- People ----
P=cv2.imread(SRC+'/11-Survivors.png').astype('f4'); import json
cut=json.load(open(SRC+'/cut-guides.json'))['polygons_xy']['11-Survivors.png']
paper=np.median(P[:60].reshape(-1,3),axis=0); names=list(cut); CELL=(232,392); GROUND=884
def person(name):
    m=np.zeros(P.shape[:2],'u1'); cv2.fillPoly(m,[np.array(cut[name],'i4')],255)
    off=np.linalg.norm(P-paper,axis=2); al=np.clip((off-16)/42,0,1)*(m>0)
    c=P.copy(); k=al[...,None]; c=np.where(k>0.02,(c-paper*(1-k))/np.maximum(k,0.02),0)
    ys,xs=np.where(al>0.5); x0,x1=xs.min()-6,xs.max()+7; y0=150
    x0=max(0,x0); r=np.dstack([np.clip(c,0,255),al*255])[y0:GROUND+4,x0:x1]
    return r
def place(r,k,flip=False):
    cell=np.zeros((CELL[1],CELL[0],4),'f4'); pre=r.copy(); pre[...,:3]*=pre[...,3:]/255
    s=cv2.resize(pre,None,fx=k,fy=k,interpolation=cv2.INTER_AREA)
    if flip: s=s[:,::-1]
    s=s[-(CELL[1]-4):]; w=min(s.shape[1],CELL[0]-4); o=(s.shape[1]-w)//2; s=s[:,o:o+w]; x=(CELL[0]-w)//2
    cell[CELL[1]-4-s.shape[0]:CELL[1]-4,x:x+w]=s
    al=cell[...,3:]/255; cell[...,:3]=np.where(al>0.02,cell[...,:3]/np.maximum(al,0.02),(30,20,34)); return cell
def shade(cell):
    # A quiet shape against the light: three dark tones, and the low sun along one side.
    l=cell[...,:3]@np.array([.11,.59,.3]); out=np.zeros_like(cell); t=np.select([l>150,l>75],[0.95,0.62],0.36)[...,None]
    out[...,:3]=np.array([74,52,62])*t; al=cell[...,3]; rim=np.clip(al-np.roll(al,2,1),0,255)/255*(al/255)
    out[...,:3]+=rim[...,None]*np.array([58,96,176]); out[...,3]=al; return out
k=0.52
cells=[place(person(n),k) for n in ('shipwright','builder','cleaner','portal','records','pilot')]
cells+=[shade(place(person('pilot'),0.54,True)),shade(place(person('shipwright'),0.40,True)),shade(place(person('builder'),0.50,True)),shade(place(person('records'),0.50,True))]
sheet=np.vstack([np.hstack(cells[:5]),np.hstack(cells[5:])])
cv2.imwrite(ART+'folk.webp',np.clip(sheet,0,255).astype('u1'),[cv2.IMWRITE_WEBP_QUALITY,82])
print(names, RING)
if len(sys.argv)>2:
    look=np.hstack([a,b,cv2.cvtColor((cv2.resize(1/inv,(WI,HI))/520*255).clip(0,255).astype('u1'),cv2.COLOR_GRAY2BGR),cv2.resize(marks,(WI,HI))]); cv2.imwrite(sys.argv[2],cv2.resize(look.clip(0,255).astype('u1'),None,fx=.55,fy=.55,interpolation=cv2.INTER_AREA))
