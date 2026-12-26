import moderngl as gl, numpy as np, math,os
from math import sin,cos,pi,exp,sqrt
from functools import lru_cache
from PIL import Image,ImageFont,ImageDraw
from pathlib import Path
W=1080;H=1920;ss=2
import sys
backend=os.environ.get('MECHANIM_BACKEND','egl' if sys.platform.startswith('linux') else '')
ctx=gl.create_standalone_context(require=430,**({'backend':backend} if backend else {}))
vsh="""#version 430
in vec3 p,n,col; in float mat;
uniform mat4 m,vp;
out vec3 pos,N,C;out vec3 course;out float M;
void main(){course=p;pos=(m*vec4(p,1.)).xyz; N=mat3(m)*n; C=col;M=mat;gl_Position=vp*vec4(pos,1.);}
"""
fsh="""#version 430
uniform float time,flow,breath; in vec3 pos,N,C,course; in float M;
uniform vec3 eye,hot;uniform float gain;
out vec4 F;
float sq(float a){return a*a;}
float noise(vec2 x){vec3 p=fract(vec3(x.xyx)*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float vn(vec2 x){vec2 f=fract(x),i=floor(x); f=f*f*(3.-2.*f);return mix(mix(noise(i),noise(i+vec2(1,0)),f.x),mix(noise(i+vec2(0,1)),noise(i+vec2(1,1)),f.x),f.y);}
void main(){
 vec3 V=normalize(eye-pos),A=normalize(N);if(dot(A,V)<0.)A=-A;
 vec3 R=reflect(-V,A);
 float nv=max(dot(A,V),0.),fres=pow(max(0.,1.-nv),3.);
 float key=max(0.,dot(A,normalize(vec3(-.47,.82,.58))));
 float k=.35+.45*key+.18*A.y+.12*abs(A.x);
 float g=noise(floor(gl_FragCoord.xy))-.5;
 vec3 steel=vec3(.78,.87,1.);
 float panels=.26+.14*R.y+.2*smoothstep(.08,.11,R.y)+.31*smoothstep(.53,.6,-R.y);
 panels+=1.18*exp(-sq((R.y-.63+.24*R.x)*8.))+ .68*exp(-sq((R.y+.36)*19.))+.52*exp(-sq((R.x+.58)*14.));
 panels+=1.15*smoothstep(.68,.76,abs(R.x))*(1.-smoothstep(.16,.32,abs(R.z+.28)))+.8*exp(-sq((R.y-.04+.3*R.x)*34.));
 vec3 color=C*(k*.65+panels*.77)+steel*(fres*.42+.04*panels);
 if(M>0.5)color=C*(.38+key*.70+.18*A.y)+steel*(panels*.064+fres*.22);
 if(M>1.5)color=C*(.32+.56*key+panels*.25)+steel*(fres*.36+.08*panels);
 if(M>2.5)color=C;
 if(M>3.5 && M<6.5){
   bool air=M>4.5 && M<5.5;
   float v=air?breath:flow;
   float phase=course.x; 
   float s=C.x*(air?2.1:1.82)-time*(air?3.8:4.5)*v;
   float u=C.y;
   float band=fract(s-.16*sin(u*6.283));
   float ripple=vn(vec2(8.*s,22.*u))*0.4+vn(vec2(3.*s,44.*u))*.6;
   float dash=smoothstep(.77,.94,band)*(1.-smoothstep(.958,.99,band));
   vec3 hue=air?vec3(.026,.53,.92):vec3(.98,.432,.034);
   color=hue*(.36+.49*nv+.39*ripple+.38*fres)+vec3(.84,.92,1.)*(.28*pow(fres,.84)+.14*panels*panels+.08*ripple);
   color=mix(color,air?vec3(.84,1.,1.):vec3(1.,.94,.47),dash*.94*v);
   if (M>5.5) color*=vec3(1.,1.18,1.25);
   if(air)color*=.22+.78*v;
   else color*=.52+.48*v;
 }
 color=mix(color,hot*(.56+.63*key+panels*.27)+steel*fres*.26,gain);
 F=vec4(color+g*.021,1.);}
"""
pr=ctx.program(vertex_shader=vsh,fragment_shader=fsh)
post=ctx.program(vertex_shader="""#version 430
out vec2 uv;
void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0,1);}""",fragment_shader="""#version 430
in vec2 uv;out vec4 F;
uniform sampler2D tex,depthT,osd;
uniform vec2 size;
uniform float weight;
float z(vec2 p){return .1/(1.-texture(depthT,p).r*.999);}
void main(){
 vec2 U=vec2(uv.x,1.-uv.y);vec2 px=1./size;
 vec3 c=vec3(0.);
 for(int i=-1;i<=1;i+=2)for(int j=-1;j<=1;j+=2)c+=.25*texture(tex,U+vec2(i,j)*px*.25).rgb;
 float D=z(U);float ao=0.;
 if(D<75.){
 for(int i=0;i<16;i++){float a=2.4*i;float d=D-z(U+px*vec2(sin(a),cos(a))*(2.+i*.98));ao+=smoothstep(.015,.08,d)*(1.-smoothstep(.12,1.15,d));}
 c*=1.-.047*ao;
 }else{
 vec2 q=U-vec2(.5,.55);float v=exp(-dot(q*q,vec2(2.6,13.)));
 c=vec3(.028,.033,.049)+v*vec3(.128,.15,.175);
 }
 c=mix(vec3(.029,.034,.048),c,1.-smoothstep(.227,.445,abs(U.y-.528)));
 c=mix(c,vec3(.033,.04,.055),.95*smoothstep(.268,.335,U.y-.5));float grain=fract(sin(dot(floor(uv*size),vec2(13.0,21.1)))*2954.3)-.5;
 vec4 o=texture(osd,uv);
 F=vec4(mix(c+.012*grain,o.rgb,o.a)*weight,1.);
}""")
tex=ctx.texture((W*ss,H*ss),4);dep=ctx.depth_texture(tex.size);dep.compare_func='';dep.filter=(gl.NEAREST,gl.NEAREST)
fbo=ctx.framebuffer([tex],dep);out=ctx.simple_framebuffer((W,H),components=4,dtype='f2')
osd=ctx.texture((W,H),4)
quad=ctx.vertex_array(post,[])
for i,n in enumerate(['tex','depthT','osd']):post[n].value=i
post['size'].value=W,H;
post['weight'].value=1
def accumulate(im,positions,func,center):
 osd.write(im.tobytes())
 post['weight'].value=1./len(positions)
 ctx.blend_func=(gl.ONE,gl.ONE)
 out.use();out.clear()
 for pos in positions:
  func(pos)
  out.use();ctx.enable_only(gl.BLEND)
  tex.use(0);dep.use(1);osd.use(2);quad.render(vertices=3)
  ctx.disable(gl.BLEND)
 return out.read(components=3,alignment=1)
I=np.eye(4);X=np.array([1,0,0]);Y=np.array([0,1,0]);Z=np.array([0,0,1])
def T(x=0,y=0,z=0):
 a=I.copy();a[:3,3]=[x,y,z];return a
def S(s):return np.diag((s,s,s,1.))
def R(axis,a):
 c,s=cos(a),sin(a);b=I.copy();j,k=(axis+1)%3,(axis+2)%3;b[j,j]=b[k,k]=c;b[j,k]=-s;b[k,j]=s;return b
def rx(a):return R(0,a)
def ry(a):return R(1,a)
def rz(a):return R(2,a)
def unit(x):return x/(np.linalg.norm(x,axis=-1,keepdims=True)+1e-14)
def mat(m):return np.ascontiguousarray(m.T,'f4').tobytes()
def camera(target,az,el,width,dist=0,roll=0):
 global vp,eye
 d=dist or width*2.25
 z=unit(np.array([sin(az)*cos(el),sin(el),cos(az)*cos(el)]))
 x=unit(np.cross(Y,z));y=np.cross(z,x);eye=np.asarray(target)+z*d
 v=I.copy();v[:3,:3]=np.stack([x,y,z]);v=rz(roll)@v@T(*-eye)
 p=np.array([[2*d/width,0,0,0],[0,2*d/width*9/16,0,0],[0,0,-100.1/99.9,-20/99.9],[0,0,-1,0]])
 vp=p@v;pr['vp'].write(mat(vp));pr['eye'].value=tuple(eye)
 fbo.use();ctx.enable(gl.DEPTH_TEST);fbo.clear()
def project(x):
 q=vp@np.r_[x,1];return (q[:2]/q[3]*[.5,-.5]+.5)*[1080,1920]
steel=(.61,.64,.69,0);shine=(.81,.84,.88,0);gun=(.26,.29,.34,0);black=(.055,.062,.075,1);rubber=(.095,.102,.12,1);copper=(.87,.51,.25,0);bronze=(.62,.31,.13,0);red=(.91,.127,.045,2);orange=(1,.32,.068,3);white=(.88,.94,1,3);dark=(.035,.041,.056,1)
class Mesh:
 def __init__(self):self.b=[]
 def add(self,P,N,c,m):
  a=np.empty((P.size//3,10),'f');a[:,:3]=P.reshape(-1,3)@m[:3,:3].T+m[:3,3];a[:,3:6]=N.reshape(-1,3)@m[:3,:3].T;a[:,6:]=c;self.b.append(a)
 def grid(self,A,B,c,m=I,smooth=False):
  p=np.stack((A[:-1],B[:-1],B[1:],A[1:]),axis=1)
  norm=unit(np.cross(p[:,2]-p[:,0],p[:,3]-p[:,1]))
  n=np.repeat(norm[:,None,:],4,1)
  if smooth:
   n[:,0]=n[:,1]=unit(norm+np.roll(norm,1,axis=0));n[:,2]=n[:,3]=np.roll(n[:,0],-1,axis=0)
  ids=[0,1,2,0,2,3];self.add(p[:,ids],n[:,ids],c,m)
 def lathe(self,profile,c=steel,m=I,n=96,arc=(0,2*pi),smooth=True):
  a=np.linspace(*arc,n+1);u=np.cos(a);v=np.sin(a)
  for i,(x,r) in enumerate(profile):
   p=np.array([x+0*u,r*u,r*v]).T
   if i:self.grid(last,p,c,m,smooth and n>=24 and arc==(0,2*pi))
   last=p
 def cyl(self,x0,x1,r,c=steel,ri=0,b=.012,m=I,n=80):
  b=min(b,(x1-x0)*.36,(r-ri)*.36);self.lathe([(x0,ri),(x0,r-b),(x0+b,r),(x1-b,r),(x1,r-b),(x1,ri),(x0,ri)],c,m,n)
 def box(self,x,y,z,dx,dy,dz,c,m=I,b=.008):
  a,h,l=dx/2,dy/2,dz/2;b=min(b,a*.8,h*.8,l*.8)
  def plane(x0,d):
   w=h-d;v=l-d;e=(b-d)*.85
   return np.array([[x0,j,k] for j,k in [(w,v-e),(w-e,v),(-w+e,v),(-w,v-e),(-w,-v+e),(-w+e,-v),(w-e,-v),(w,-v+e),(w,v-e)]])
  M=m@T(x,y,z);A=plane(-a+b,0);B=plane(a-b,0);self.grid(A,B,c,M)
  for s,P in [(-1,A),(1,B)]:
   L=plane(a*s,b*.7);self.grid(P,L,c,M);self.grid(L,np.array([[s*a,0.,0.]]*9),c,M)
 def bolt(self,x,r,n,size,m=I):
  for i in range(n):
   a=m@rx(i*2*pi/n)@T(0,r)
   self.cyl(x,x+size*.32,size*1.32,gun,m=a,n=16)
   self.cyl(x+size*.3,x+size*1.1,size,shine,b=size*.14,m=a,n=6)
   self.cyl(x+size*1.1,x+size*1.13,size*.52,black,m=a,n=6,b=0)
 def draw(self,m=I,g=0,h=(1,.31,.065)):
  if not hasattr(self,'v'):
   a=ctx.buffer(np.concatenate(self.b).tobytes());self.v=ctx.vertex_array(pr,[(a,'3f 3f 3f 1f','p','n','col','mat')]);self.b=[]
  pr['m'].write(mat(m));pr['gain'].value=g;pr['hot'].value=h;self.v.render()

