"""Render the original three brake illustrations. python brakes.py all OUTPUT_DIR [--vertical]"""
import numpy as np, moderngl as gl, math, sys, subprocess, imageio_ffmpeg as ff
from pathlib import Path
from PIL import Image
from math import sin,cos,pi
root=Path(__file__).resolve().parent
out=Path(sys.argv[2]).resolve()
out.mkdir(exist_ok=True,parents=True)
vertical='--vertical' in sys.argv
race=sys.argv[1] in ('race','proof')
ctx=gl.create_standalone_context()
W,H=(1080,1920) if vertical else (1920,1080)
fbo=ctx.simple_framebuffer((W,H),samples=4)
dest=ctx.simple_framebuffer((W,H))
ctx.enable(gl.DEPTH_TEST)
prog=ctx.program(vertex_shader="""#version 330
in vec3 p,n,c;
in float type;
uniform mat4 model,view;
uniform float span,aspect;
out vec3 N,C,P,L;
flat out int mat;
void main(){
 vec4 v=view*model*vec4(p,1);
 gl_Position=vec4(v.x*2/span,v.y*2*aspect/span,-v.z*.08,1);
 N=mat3(view*model)*n; C=c; P=v.xyz; L=p; mat=int(type+.1);
}""",fragment_shader="""#version 330
in vec3 N,C,P,L;
flat in int mat;
uniform float hot,fade;
uniform int shot;
out vec4 color;
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
float sq(float x){return x*x;}
float band(float x,float y,float w){return exp(-sq((x-y)/w));}
void main(){
 vec3 n=normalize(N+vec3(1e-6));
 if(n.z<0)n=-n;
 vec3 r=reflect(vec3(0,0,-1),n);
 float rim=pow(1-n.z,3.);
 float h=hash(gl_FragCoord.xy)-.5;
 float a=atan(L.y,L.x),d=length(L.xy);
 float key=clamp(dot(n,normalize(vec3(-.5,.8,.42))),0.,1.);
 float soft=band(r.y,.53,.34)+.4*band(r.y,-.56,.14);
 float strip=band(r.y+.32*r.x,.68,.08)+.52*band(r.x,-.72,.09)+.41*band(r.y,-.45,.06);
 vec3 light=vec3(.77,.88,1.)*(.42*soft+strip)+vec3(1,.5,.26)*band(r.x,.89,.06);
 vec3 col=C*(.43+.55*key+.15*r.y)+light*.64+rim*vec3(.37,.46,.56);
 if(mat==1){ // tyre
 col=C*(.62+key*.55)+.11*light+rim*.24+h*.024;
 if(d>.275 && d<.337 && abs(n.z)>.08) col+=.015*cos(d*2300.)+.04*band(d,.325,.002);
 }else if(mat==2){ // polished rotor
 float u=sin(a*2.-.9);
 float fin=.28+.56*pow(abs(u),4.)+.18*pow(abs(cos(3.*a)),14.)+.045*sin(d*4100.)+.024*sin(d*1640.)+.025*sin(d*718.)+h*.058;
 col=vec3(.88,.94,1.)*fin+light*.19;
 if(d>.166 && d<.174)col*=.63;
 if(d>.102 && d<.17){
 float k=hot*(.86+.12*cos(d*550.)+.06*sin(15.*a-35.*d));
 col=mix(col,vec3(1.5,.22,.025)*k+vec3(.2,.035,0.)+vec3(.1,.6,.1)*pow(k,5.)+fin*.17,hot);
 }
 }else if(mat==3){ // red enamel
 col=C*(.66+key*.44)+light*.32+rim*.27;
 }else if(mat==4){col=C+light*.05+rim*.08;}
 else if(mat==5){col=C*(.65+key*.48)+light*.14+rim*.14+h*.095;}
 else if(mat==6){col=C*(.58+key*.45)+light*.29+rim*.24;}
 else if(mat==7){col=C;}
 if(shot==1)col=mix(col,vec3(.045,.083,.135),fade);
 color=vec4(clamp(col,0.,1.),1.);
}""")
prog["aspect"]=W/H
bg=ctx.program(vertex_shader="""#version 330
out vec2 q;void main(){q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(q*2.-1.,.999,1.);}""",fragment_shader="""#version 330
in vec2 q;uniform int shot;uniform float hot,aspect,clock;out vec4 f;
void main(){
 vec2 p=q-vec2(aspect<1.?.5:.63,.51);p.x*=aspect;
 float r=length(p);
 float h=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 vec3 col=vec3(.016,.03,.056)+vec3(.11,.165,.216)*exp(-r*r*2.3);
 if(shot==1)col+=vec3(.086,.113,.135)*exp(-pow(abs(q.y-.41)*6.,2.))-.135*exp(-pow(abs(q.y-(aspect<1.?.373:.224))*19.,2.)-p.x*p.x*2.);
 if(shot==2)col=vec3(.975,.965,.94)-.125*min(1.,r)-.15*exp(-pow(abs(q.y-(aspect<1.?.295:.156))*40.,2.)-p.x*p.x*14.);
 if(shot==3)col=mix(col,vec3(.053,.034,.038)+vec3(.62,.105,.012)*exp(-r*r*3.),hot);
 if(shot>=10){
   vec2 uv=q-.5;
   float lane=uv.y-uv.x*.114;
   float d=length(uv*vec2(aspect,1.));
   float b=exp(-d*d*9.);
   col=vec3(.01,.015,.024)+vec3(.147,.215,.286)*b;
   float light=exp(-abs(lane+.03)*5.);
   float k=floor(lane*420.);
   float jitter=fract(sin(k*.284)*412.7);
   float beam=pow(max(0.,cos((q.x-clock*(1.4+jitter)*2.+jitter*11.)*3.14159)),6.);
   if(shot==10||shot==11||shot==12){
     col+=light*vec3(.09,.205,.25);
     col+=vec3(.4,.67,.84)*step(.886,jitter)*light*beam;
     col+=vec3(.9,.126,.014)*exp(-abs(lane+.041)*350.);
     col+=vec3(.95,.28,.056)*exp(-abs(lane-.037)*92.)*beam;
     if(lane<-.101)col*=.42;
     col-=vec3(.1)*exp(-abs(lane+.133)*78.);
   }
   if(shot==13){
     col=vec3(.94,.948,.914)-vec3(.24,.19,.13)*d;
     col-=.19*exp(-abs(uv.y+.264)*70.)*exp(-abs(uv.x)*6.);
   }
   if(shot==14||shot==15){
     col+=vec3(.09,.24,.29)*b;
     float line=fract((uv.x+.16*uv.y)*18.+clock*.35);
     col+=.068*step(.965,line)*b;
     col+=vec3(.12,.19,.205)*exp(-abs(uv.y+.022)*260.);
   }
   if(shot>=16){
     col=mix(col,vec3(.06,.009,.004)+vec3(.76,.116,.009)*b,hot);
     col+=vec3(.86,.246,.039)*step(.935,jitter)*light*beam*hot;
   }
 }
 f=vec4(col+h*.014,1.);
}""")
bg["aspect"]=W/H
bgvao=ctx.vertex_array(bg,[])
rubber=(.055,.064,.08,1); black=(.062,.077,.1,5);dark=(.11,.145,.18,6)
steel=(.55,.6,.66,0);silver=(.77,.81,.83,0);white=(.97,.98,1,7)
rotor=(.45,.5,.56,2);red=(1,.185,.035,3);orange=(1,.35,.06,7)
paint=(.56,.68,.8,6) if race else (.075,.35,.72,6); glass=(.043,.091,.125,1)
def I():return np.eye(4)
def T(x=0,y=0,z=0):
 m=I();m[:3,3]=x,y,z;return m
def R(a,i=0,j=1):
 m=I();m[i,i]=m[j,j]=cos(a);m[i,j]=-sin(a);m[j,i]=sin(a);return m
def M(name):
 global data
 if 'data' in globals() and data:
  ar=np.vstack(data).astype('f4')
  objects[last[0]]=ctx.vertex_array(prog,[(ctx.buffer(ar.tobytes()),'3f 3f 3f 1f','p','n','c','type')])
 last[0]=name;data=[]
objects={};last=['']
def faces(a,b,c,d,col,norm=None,m=None):
 v=np.stack([a,b,c,a,c,d],axis=-2).reshape(-1,3)
 if norm is None:
  n=np.cross(b-a,d-a)
  n=n/np.maximum(1e-10,np.linalg.norm(n,axis=-1,keepdims=True))
  n=np.repeat(n.reshape(-1,3),6,axis=0)
 else:n=np.stack([norm[0],norm[1],norm[2],norm[0],norm[2],norm[3]],axis=-2).reshape(-1,3)
 if m is not None:
  v=v@m[:3,:3].T+m[:3,3];n=n@m[:3,:3].T
 data.append(np.column_stack([v,n,np.broadcast_to(col,(len(v),4))]))
def skin(v,col,smooth=False,m=None):
 def sides(x):return (x[:-1,:-1],x[:-1,1:],x[1:,1:],x[1:,:-1])
 n=np.cross(np.gradient(v,axis=0),np.gradient(v,axis=1)) if smooth else None
 faces(*sides(v),col,sides(n) if smooth else None,m)
def lathe(prof,col,N=128,m=None,smooth=False,az=(0,2*pi)):
 a=np.linspace(*az,N+1)[None,:]
 r,z=np.array(prof,dtype=float).T[:,:,None]
 v=np.stack(np.broadcast_arrays(r*np.cos(a),r*np.sin(a),z),axis=2)
 skin(v,col,smooth,m)
def ring(lo,hi,z,h,col,m=None,N=128,b=.0008):
 b=min(b,h*.32,(hi-lo)*.3)
 lathe([(lo,z),(hi-b,z),(hi,z+b),(hi,z+h-b),(hi-b,z+h),(lo,z+h),(lo,z)],col,N,m)
def prism(poly,z,h,col,m=None,b=.0,top=None):
 v=np.array(poly);ctr=v.mean(0)
 def layer(t,k):return np.column_stack([ctr+(v-ctr)*k,np.full(len(v),t)])
 base=layer(z,1);lid=layer(z+h-b,1);cap=layer(z+h,1-b/max(.001,np.ptp(v[:,1])))
 for x,y,c in [(base,lid,col),(lid,cap,col)]:
  if x is lid and b==0:continue
  faces(x,np.roll(x,-1,0),np.roll(y,-1,0),y,c,m=m)
 for x,c in [(cap,top or col),(base,col)]:
  mid=np.broadcast_to(x.mean(0),x.shape)
  faces(x,np.roll(x,-1,0),mid,mid,c,m=m)
def box(x,y,z,w,h,t,col,m=None):
 prism([(x-w/2,y-h/2),(x+w/2,y-h/2),(x+w/2,y+h/2),(x-w/2,y+h/2)],z,t,col,m)
def line(pts,r,col):
 p=np.array(pts);u=np.gradient(p,axis=0);u/=np.maximum(1e-9,np.linalg.norm(u,axis=1)[:,None])
 v=np.cross(u,[.05,.1,1]);v/=np.maximum(1e-9,np.linalg.norm(v,axis=1)[:,None])
 w=np.cross(u,v);a=np.linspace(0,2*pi,8)[None,:,None]
 skin(p[:,None,:]+r*(np.cos(a)*v[:,None,:]+np.sin(a)*w[:,None,:]),col,True)
def wheel():
 lathe([(.245,-.11),(.279,-.126),(.321,-.122),(.344,-.111),(.352,-.093),(.354,-.081),(.354,.081),(.351,.105),(.337,.119),(.305,.125),(.275,.124),(.251,.109),(.245,.09),(.245,-.11)],rubber,192,smooth=True)
 for z in [-.071,-.023,.023,.071]:ring(.353,.3544,z-.004,.008,(.013,.019,.023,4))
 for i in range(84):
  m=R(i*pi/42)
  for s in [-1,1]:
   box(.355,0,s*.084-.024,.002,.004,.048,black,m@R(.36*s,1,2))
   box(.341,0,-.125,.01,.002,.25,rubber,m)
 for i in range(80):
  if i%20 in range(11):box(.296,0,.124,.021 if i%3 else .015,.009,.001,(.13,.145,.16,4),R(i*pi/40))
 ring(.243,.254,-.104,.218,dark)
 ring(.24,.259,.109,.009,silver,b=.002)
 ring(.229,.245,.094,.017,black)
 for i in range(10):
  m=R(i*pi/5)
  prism([(.041,-.016),(.159,-.019),(.238,-.055),(.245,-.03),(.188,-.003),(.243,.027),(.241,.04),(.151,.014),(.04,.013)],.063,.052,dark,m,.009,silver)
  prism([(.083,-.007),(.162,-.009),(.208,-.033),(.168,.002),(.077,.006)],.115,.002,black,m)
 ring(0,.069,.03,.087,dark)
 ring(0,.039,.113,.008,steel)
 ring(0,.034,.121,.002,black)
 for i in range(5):
  m=R(2*pi*i/5+.32)@T(.052)
  ring(0,.010,.117,.002,black,m,24)
  ring(0,.0065,.118,.006,steel,m,6)
 for i in [-1,0,1]:box(i*.011,0,.123,.005,.025,.002,orange,R(-.35))
M('wheel');wheel()
M('disc')
for side in [-1,1]:
 ring(.088,.173,.011 if side>0 else -.019,.008,rotor,N=240)
 for i in range(30):
  for j in range(4):
   m=R(pi*i/15+.016*j**1.45)@T(.117+j*.014)
   ring(0,.0029,side*.019-.0002,.0004,black,m,16)
   ring(.0029,.00324,side*.019-.00014,.00028,steel,m,16)
for i in range(66):
 box(.132,0,-.012,.078,.004,.024,dark,R(i*pi/33)@R(.035))
ring(.03,.099,-.02,.04,dark)
ring(.034,.084,.019,.037,dark,b=.004)
ring(.031,.078,.055,.003,steel)
ring(0,.033,-.038,.102,black)
ring(.01,.025,.062,.006,steel,N=12)
for i in range(12):
 m=R(i*pi/6)@T(.092)
 ring(0,.0063,.02,.002,steel,m,12);ring(0,.0033,.022,.001,black,m,6)
for i in range(5):
 m=R(i*pi*.4)@T(.056)
 ring(0,.011,.058,.002,black,m,32)
 ring(0,.007,.059,.017,steel,m,12)
 for k in range(6):ring(.006,.0076,.06+.0024*k,.001,dark,m,16)
M('pad')
def arc(r,a):return [(r*sin(x),r*cos(x)) for x in np.linspace(-a,a,25)]
prism(arc(.171,.49)+arc(.106,.49)[::-1],0,.014,(.21,.21,.22,5),b=.002)
prism(arc(.18,.55)+arc(.102,.55)[::-1],.014,.007,dark,b=.002)
for s in [-1,1]:
 box(.09*s,.131,.014,.018,.019,.008,steel)
 ring(0,.023,.021,.004,red,T(.038*s,.133),48)
 ring(0,.017,.025,.003,black,T(.038*s,.133),48)
 ring(.013,.015,.028,.001,steel,T(.038*s,.133),48)
for i in [-1,0,1]:box(i*.006,.141,.021,.003,.026,.001,orange,R(-.05))
M('caliper')
for z in [-.074,.035]:
 prism([(-.11,.121),(-.082,.085),(.075,.084),(.109,.111),(.096,.162),(.06,.187),(-.059,.187),(-.096,.162)],z,.045,red,b=.011)
 for s in [-1,1]:
  ring(0,.009,z+.044,.003,dark,T(s*.082,.127),8)
for s in [-1,1]:box(s*.048,.18,-.06,.038,.023,.12,red)
for i in range(3):box((i-1)*.017,.132,.08,.009,.039,.001,white,R(-.3)@T(-.039))
M('car')
# Loft an original sport coupe through transverse sections, with open arches.
X=np.array([-2.25,-2.19,-1.98,-1.65,-1.32,-.89,-.68,-.31,.08,.58,.93,1.4,1.88,2.17,2.22])
roof=[.51,.61,.701,.767,.796,.83,.91,1.165,1.275,1.29,1.24,1.04,.86,.83,.69]
belt=[.47,.55,.647,.72,.75,.733,.716,.711,.725,.773,.808,.823,.806,.76,.68]
wide=[.62,.83,.96,1,1,.96,.945,.937,.946,.975,1,1.02,1,.915,.84]
def interp(x,y):
 i=max(0,min(len(X)-2,np.searchsorted(X,x)-1));u=(x-X[i])/(X[i+1]-X[i]);k=np.gradient(y,X)
 return (1-u)**2*((1+2*u)*y[i]+u*(X[i+1]-X[i])*k[i])+u*u*((3-2*u)*y[i+1]+(u-1)*(X[i+1]-X[i])*k[i+1])
def section(x,s):
 w=interp(x,wide);b=interp(x,belt);h=interp(x,roof);u=min(abs(x+1.32),abs(x-1.4))
 ar=.353+math.sqrt(max(0,.397**2-u**2)) if u<=.397 else max(.135,.353-(u-.397)*11)
 b=max(b,ar+.04);h=max(h,b+.009)
 return np.array([[x,y,s*z*w] for y,z in [(ar,.94),(ar+.025,1),(ar*.57+b*.43,.99),(b-.023,1),(b,.986),(b+.012,.922),(b+.018,.823),(b+(h-b)*.92,.687),(h-.002,.60),(h+.018,.39),(h+.022,0)]])
xs=np.linspace(-2.25,2.22,380)
for s in [-1,1]:
 v=np.array([section(x,s) for x in xs])
 for j in range(10):
  for l,r in zip([-3,-.76,-.09,.03,.75,.84,1.46],[-.76,-.09,.03,.75,.84,1.46,3]):
   window=(j==6 and l in [-.76,.03,.84]) or (j>=7 and l in [-.76,.84])
   sub=v[(xs>=l-.012)&(xs<r),j:j+2]
   skin(sub,glass if window else (black if j==0 else paint),True)
 for j in [0,3,5,6,7]:line(v[:,j],.006,dark if j in (0,6,7) else (.3,.63,.8,6))
 for x in [-.784,.769]:
  line(section(x,s)[:7],.006,black)
 box(.548,.704,s*.946,.172,.022,.02,dark)
 for x in [-1.32,1.4]:
  lathe([(.353,-.121),(.398,-.121),(.398,.108),(.384,.122)],black,100,T(x,.353,s*.865),az=(0,pi))
 box(.02,.135,s*.936,.715*2,.063,.065,black)
 line([[-.58,.79,.846*s],[-.53,.846,1.048*s]],.022,dark)
 ring(0,.078,.978,.171,paint,T(-.52,.861)@R(pi if s<0 else 0,0,2),24,b=.026)
 for k in range(2):
  line([[-2.273,.444+k*.041,.4*s],[-2.221,.476+k*.041,.762*s],[-2.076,.544+k*.04,.908*s]],.014,white)
box(-.07,.146,-.88,3.85,.126,1.76,black)
for x in [-2.25,2.22]:
 p=section(x,1)
 skin(np.stack([p,section(x,-1)]),paint)
box(-2.229,.224,-.795,.083,.194,1.59,black)
box(-2.228,.123,-.83,.151,.043,1.66,dark)
for z in np.arange(-.75,.76,.048):box(-2.275,.218,z,.013,.162,.013,dark)
for y in [.155,.319,.364]:box(-2.27,y,-.77,.013,.014,1.54,paint)
M('guides')
for z in np.arange(.1,1.46,.048):ring(0,.0017,z,.025,orange,N=8)
M('end')
def smooth(a,b,t):
 t=min(1,max(0,(t-a)/(b-a)));return t*t*(3-2*t)
def frame(shot,t):
 fbo.use();fbo.clear();hot=smooth(2.35,4.97,t) if shot==3 else 0
 bg['shot']=shot;bg['hot']=hot;bgvao.render(vertices=3)
 prog['shot']=shot;prog['hot']=hot
 def draw(name,m=I(),fade=0):
  prog['model'].write(m.T.astype('f4').tobytes());prog['fade']=fade
  objects[name].render()
 if shot==1:
  u=smooth(.2,2.69,t);v=smooth(.52,2.91,t)
  angle=.76+.085*u+.05*t/4.6
  span=5.39-3.48*u-.11*t/4.6
  target=np.array([-.19,.62,.0])*(1-u)+np.array([-1.32,.352,1.38])*u
  view=R(.265-.072*u,1,2)@R(-angle,0,2)@T(*(-target))
  if vertical:
   span=5.22-3.61*u-.065*t/4.6
   view=R(-.12*u)@R(.31+.075*u,1,2)@R(-angle,0,2)@T(*(-target-[0,0,.10*u]))
  prog['span']=span;prog['view'].write(view.T.astype('f4').tobytes())
  draw('car',I(),u*.74)
  for x in [-1.32,1.4]:
   for s in [-1,1]:
    m=T(x,.353,.86*s)@R(pi if s<0 else 0,0,2)
    if x<0 and s==1:continue
    draw('disc',m,u*.76);draw('wheel',m,u*.76)
  base=T(-1.32,.353,.86)
  draw('disc',base@R(.55-t*1.47))
  draw('caliper',base@R(1.04))
  if v>.13:draw('guides',base@np.diag([1,1,.78*v,1]))
  draw('wheel',base@T(z=.03+1.095*v)@R(.55-t*1.47))
 elif shot==2:
  u=smooth(1.99,3.64,t)
  ang=1.04+.35*smooth(.1,2.5,t)-.75*smooth(2.56,5.4,t)
  view=T(.097,.003,0)@R(.18,1,2)@R(-ang,0,2)
  if vertical:view=T(0,-.008)@R(.18,1,2)@R(-ang,0,2)
  prog['span']=(.55-.143*smooth(.1,4.97,t)) if vertical else .885-.147*smooth(.1,4.97,t);prog['view'].write(view.T.astype('f4').tobytes())
  draw('disc',R(-t*3.15+1.575*max(0,t-3.1)**2/1.8))
  for s in [-1,1]:
   draw('pad',T(z=s*(.019+.173*(1-u)))@R(pi if s<0 else 0,0,2))
 else:
  view=T(.116,.007)@R(.18,1,2)@R(-.82+.68*smooth(-.3,6,t),0,2)
  if vertical:view=T(0,-.01)@R(.18,1,2)@R(-.82+.68*smooth(-.3,6,t),0,2)
  prog['span']=(.354+.064*smooth(-.1,5.7,t)) if vertical else .4+.307*smooth(-.1,5.7,t);prog['view'].write(view.T.astype('f4').tobytes())
  draw('disc',R(-3.8*t+1.9*t*t/5.9));draw('caliper',R(-.85))
 ctx.copy_framebuffer(dest,fbo)
 return dest.read(components=3,alignment=1)
def racing(k,t,duration):
 p=t/duration
 ease=1-(1-p)**3
 fbo.use();fbo.clear()
 hot=0 if k<6 else (.13+.46*p if k==6 else .66+.34*ease)
 bg['shot']=10+k;bg['clock']=t;bg['hot']=hot;bgvao.render(vertices=3)
 prog['shot']=1;prog['hot']=hot
 def cam(width,view):
  prog['span']=width*(1 if vertical else 1.82)
  prog['view'].write(view.T.astype('f4').tobytes())
 def draw(name,m=I(),fade=0):
  prog['model'].write(m.T.astype('f4').tobytes());prog['fade']=fade
  objects[name].render()
 base=T(-1.32,.353,.86)
 if k in [0,1,2]:
  if k==0:
   target=T(.26,-.62,-.05)
   cam(4.89+.68*ease-.28*p,R(.096-.016*p)@R(.21+.11*p,1,2)@R(-1.25+.53*ease+.10*p,0,2)@target)
  if k==1:
   cam(.80+.24*ease-.16*p,R(.17-p*.19)@R(.13,1,2)@R(-.79+.69*p,0,2)@T(1.32,-.353,-.90))
  if k==2:
   v=smooth(.12,1.25,t)
   cam(.97+.77*v-.072*p,R(-.21)@R(.33+.18*p,1,2)@R(-.89+.18*p,0,2)@T(1.32,-.353,-.9-.56*v))
  shadow=[0,.54,.81][k]
  draw('car',I(),shadow)
  for x in [-1.32,1.4]:
   for s in [-1,1]:
    m=T(x,.353,.86*s)@R(pi if s<0 else 0,0,2)
    if x<0 and s==1:continue
    draw('disc',m,shadow);draw('wheel',m@R(6*t),shadow)
  angle=[7.8,6.7,2.73][k]*t
  draw('disc',base@R(angle));draw('caliper',base@R(1.04))
  v=v if k==2 else 0
  if v>.09:draw('guides',base@np.diag([1,1,.79*v,1]))
  draw('wheel',base@T(z=.03+1.10*v)@R(angle))
 if k==3:
  cam(.362+.082*ease,R(-.17)@R(.123,1,2)@R(-.98+.81*ease,0,2))
  draw('disc',R(4.82*t))
 if k in [4,5]:
  v=0 if k==4 else smooth(.32,1.04,t)
  ang=.81+.57*ease if k==4 else 1.42-.61*smooth(.6,1.64,t)
  cam((.49+.097*ease) if k==4 else .561-.134*v,T(0,-.009)@R(.08 if k==4 else -.12)@R(.14,1,2)@R(-ang,0,2))
  draw('disc',R(4.71*t-.45*v))
  for s in [-1,1]:draw('pad',T(z=s*(.019+.17*(1-v)))@R(pi if s<0 else 0,0,2))
 if k in [6,7]:
  if k==6:
   cam(.359-.037*ease,T(-.041,-.018)@R(-.26+.24*p)@R(.23,1,2)@R(-.87+.66*p,0,2))
  else:
   cam(.417+.046*p,R(-.12+.30*p)@R(.15,1,2)@R(-.39+.41*ease,0,2))
  draw('disc',R(4.4*t if k==6 else 3.42*t-1.71*t*p))
  draw('caliper',R(-.76))
 ctx.copy_framebuffer(dest,fbo)
 return dest.read(components=3,alignment=1)
if race:
 durations=[1.6,1.2,2,1.6,2,1.6,1.6,2.8]
 if sys.argv[1]=='proof':
  for i,dur in enumerate(durations):
   for j,t in enumerate([.43,dur-.12]):
    im=Image.frombytes('RGB',(W,H),racing(i,t,dur)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    im.resize((360,640) if vertical else (640,360)).save(out/f'race{i}{j}.jpg',quality=95)
 else:
  with subprocess.Popen([ff.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','30','-i','-','-vf','vflip','-pix_fmt','yuv420p','-c:v','libx264','-crf','19','-preset','fast',str(out/('race.mp4' if vertical else 'race-wide.mp4'))],stdin=subprocess.PIPE) as p:
   for k,dur in enumerate(durations):
    for frame_no in range(round(dur*30)):p.stdin.write(racing(k,frame_no/30,dur))
   p.stdin.close()
  assert not p.returncode
elif __name__=='__main__':
 for i,dur in enumerate([4.6,4.9,5.8],1):
  if sys.argv[1]=='test':
   for j,t in enumerate([.2,2,dur-.22]):
    im=Image.frombytes('RGB',(W,H),frame(i,t)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    im.resize((450,800) if vertical else (800,450)).save(out/f'{i}{j}.jpg',quality=95)
  elif sys.argv[1] in (str(i),'all'):
   with subprocess.Popen([ff.get_ffmpeg_exe(),'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','30','-i','-','-vf','vflip','-pix_fmt','yuv420p','-c:v','libx264','-crf','20','-preset','medium',str(out/f'shot{i}.mp4')],stdin=subprocess.PIPE) as p:
    for k in range(round(dur*30)):p.stdin.write(frame(i,k/30))
    p.stdin.close()
   assert not p.returncode
