from PIL import Image,ImageDraw,ImageFont,ImageFilter,ImageOps
import numpy as np,json,sys,subprocess as sp,imageio_ffmpeg as ff,hashlib,bisect,random
from math import *
from pathlib import Path
from functools import lru_cache as cache
from layout import font
DATA=Path(__file__).resolve().parents[1]/'assets'/'case'
D=json.loads((DATA/'track.json').read_text(encoding='utf8'));L=D['lines'];C=D['cues'];N=D['total']
for a in C:a['text']=a['text'].replace('背着 1 块','背着一块').rstrip('、')
S=[x['start'] for x in L]+[N]
if (DATA/'car.png').is_file() and (DATA/'lake.png').is_file():
 car=Image.open(DATA/'car.png').convert('RGBA');lake=Image.open(DATA/'lake.png').convert('RGB').resize((1080,1920))
W='#fff7e5';Y='#ffb36d';G='#70eed6';B='#9ac7cf';K='#052633';A='#193f4c';P='#eb7755'
exe=ff.get_ffmpeg_exe()
@cache(None)
def ft(n,num=False):return font(n,num)
def t(x,y,s,n=48,c=W,m=945,a='mm',num=False):
 s=str(s);f=ft(n,num)
 if f.getlength(s)>m:f=ft(int(n*m/f.getlength(s)),num)
 d.text((x,y),s,fill=c,font=f,anchor=a)
def ln(points,c,w=3):d.line(points,c,w,joint='curve')
def dot(x,y,r,c,o=None,w=2):d.ellipse((x-r,y-r,x+r,y+r),c,o,w)
def rect(x,y,w,h,c,r=14,o=None,b=2):d.rounded_rectangle((x,y,x+w,y+h),r,c,o,b)
def poly(p,c):d.polygon(p,c)
def ease(u):u=max(0,min(1,u));return u*u*(3-2*u)
def mix(a,b,u):return a+(b-a)*u
def arc(x,y,r,a,b,c,w):d.arc((x-r,y-r,x+r,y+r),a,b,c,w)
@cache(6)
def bg(j):
 y,x=np.mgrid[0:1920:4,0:1080:4]
 r=np.exp(-((x-420-210*j)**2/480000+(y-920)**2/510000))
 a=np.array([[2,20,33],[9,24,39],[15,23,37]])[j];b=np.array([[11,70,80],[28,54,87],[77,47,47]])[j]
 im=Image.fromarray((a+r[:,:,None]*b).astype('uint8')).resize((1080,1920))
 dd=ImageDraw.Draw(im)
 for X in range(30,1080,52):
  for Y0 in range(512,1410,52):dd.ellipse((X,Y0,X+2,Y0+2),'#42606a')
 return im
@cache(95)
def cut(w):return car.resize((w,round(w*941/1672)),Image.Resampling.LANCZOS)
contact=Image.new("L",(204,40));ImageDraw.Draw(contact).ellipse((22,9,182,31),230);contact=contact.filter(ImageFilter.GaussianBlur(7))
def parked(w,y,x=540,pic=None,contacts=None):
 if pic is not None:
  bb=pic.getbbox()
  if bb:pic=pic.crop(bb)
 z=cut(w) if pic is None else pic.resize((w,round(w*pic.height/pic.width)),Image.Resampling.LANCZOS);h=z.height
 sm=Image.new("L",(1160,220));sd=ImageDraw.Draw(sm)
 sd.ellipse((580-w*.47,28,580+w*.47,151),192)
 sm=sm.filter(ImageFilter.GaussianBlur(25))
 im.paste("#030c11",(x-580,y-131,x+580,y+89),sm)
 for a,b in (contacts if contacts is not None else [(.12,-10),(.548,-2),(.936,-29)]):
  cx=x+int((a-.5)*w);cy=y+b
  im.paste("#01070c",(cx-102,cy-20,cx+102,cy+20),contact)
 im.paste(z,(x-w//2,y-round(h*.96)),z)
def bolt(x,y,r,c):poly([(x+r*.18,y-r),(x-r*.65,y+r*.1),(x-r*.05,y+r*.1),(x-r*.23,y+r),(x+r*.65,y-r*.18),(x+r*.06,y-r*.18)],c)
def drop(x,y,r,c):
 poly([(x,y-r),(x-.66*r,y+.02*r),(x+.66*r,y+.02*r)],c);dot(x,y+.28*r,r*.71,c);arc(x,y+.28*r,r*.48,113,174,K,max(2,int(r*.07)))
# Native video layers. Plate locked to the four corners of the generated car's plate.
if (DATA/'car.png').is_file() and (DATA/'lake.png').is_file():
 license_text="3Q智能"
 plate=Image.new("RGBA",(400,142),(0,0,0,0));pd=ImageDraw.Draw(plate)
 pd.rounded_rectangle((2,2,397,139),13,fill="#0a0e12",outline="#323841",width=3)
 for h in range(10,132):
  a=int(30-11*h/132+12*exp(-((h-30)/22)**2))
  pd.line((11,h,389,h),fill=(a,a+5,a+10))
 pd.text((200,68),license_text,font=ft(86),fill="#cfd6d8",anchor="mm")
 for x in [30,370]:
  for y in [19,123]:pd.ellipse((x-4,y-4,x+4,y+4),fill="#555e64")
 for x in range(14,386):pd.point((x,10),fill=(56,63,69))
 car.alpha_composite(plate.resize((199,72),Image.Resampling.LANCZOS).rotate(-.57,resample=Image.Resampling.BICUBIC),(215,602))
if (DATA/'wheel.png').is_file():
 wheel=Image.open(DATA/"wheel.png").convert("RGBA")
 # True hub at 624,645. Keep the original aspect ratio; pad on all sides before spinning.
 layer=Image.new('RGBA',(1320,1320));layer.alpha_composite(wheel,(36,15))
 spin=layer.resize((390,390),Image.Resampling.LANCZOS)
@cache(380)
def sprite(r,a):
 return spin.rotate(a,resample=Image.Resampling.BICUBIC).resize((2*r,2*r),Image.Resampling.LANCZOS)
def rim(x,y,r,angle):
 z=sprite(r,angle%360)
 dot(x+3,y+10,r-4,'#03131c')
 im.paste(z,(x-r,y-r),z)
if (DATA/'sets.png').is_file():
 sheet=Image.open(DATA/"sets.png").convert('RGB')
@cache(12)
def setbg(idx):
 if idx==4:return bg(0)
 x=512*(idx%2);y=768*(idx//2)
 plate=ImageOps.fit(sheet.crop((x+2,y+2,x+510,y+766)),(1144,2020),method=Image.Resampling.LANCZOS)
 Y0,X=np.mgrid[0:2020:5,0:1144:5]
 a=np.interp(Y0,[0,200,480,680,980,1220,1500,1790,2020],[.86,.8,.68,.17,.12,.25,.77,.83,.95])
 a+=np.exp(-((X-565)**2/175000+(Y0-1010)**2/226000))*(.27 if idx==0 else .52)
 return Image.composite(Image.new('RGB',plate.size,'#021823'),plate,Image.fromarray(np.uint8(np.clip(a,0,.94)*255)).resize(plate.size))
def assembly():
 for x in [354,726]:
  rect(x-17,592,34,707,'#101f26',13,'#789099',3)
  for b in range(10):ln([(x-8,610+68*b),(x-8,657+68*b)],'#8aa2a5',3)
  for y in [622,784,1108,1270]:
   dot(x,y,12,'#9aaab1');dot(x,y,7,'#172935')
 for y in [702,1190]:
  rect(211,y-33,658,66,'#091721',22,'#4a6975',4)
  for k in [365,715]:
   for a in range(-2,3):rect(k+9*a-4,y-23,7,46,'#94a6ac',2)
  for x in [217,863]:
   dot(x,y,167,'#061721','#587682',4)
   for c in range(0,360,45):arc(x,y,154,c,c+27,'#537480',5)
   arc(x,y,160,f*4,f*4+61,G,5)
 for y in [804,1086]:
  ln([(375,y),(705,y)],'#576c74',12)
 for x in [327,754]:
  for a in range(7):rect(x,877+a*22,15,15,G if (a+f//4)%7<4 else '#23535c',4)



def dial(x,y,r,p,c,tag,digit,unit):
 dot(x,y,r+13,"#061f2c","#47626c",3)
 for j in range(65):
  a=radians(132+j*276/64);R=r-(22 if j%8 else 36)
  ln([(x+R*cos(a),y+R*sin(a)),(x+r*cos(a),y+r*sin(a))],c if j/64<=p else '#3c5964',6)
 arc(x,y,r-51,132,408,'#294652',11)
 if p>0:arc(x,y,r-51,132,132+276*p,c,11)
 t(x,y-21,digit,105,c,r*1.46,'mm',True);t(x,y+71,unit,33);t(x,y+r-29,tag,44,c)
if (DATA/'map.png').is_file():
 city=Image.open(DATA/"map.png").convert("RGB").resize((1080,1080))
alpha=Image.fromarray(np.clip(np.minimum(np.arange(1080),1079-np.arange(1080))*1.36,0,230).astype('uint8')[:,None]).resize((1080,1080))
