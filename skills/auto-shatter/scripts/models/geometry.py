import numpy as np,moderngl as gl,math,sys
from pathlib import Path
from math import sin,cos,pi
ctx=gl.create_standalone_context()
W=H=1080
size=(W,H)
fbo=ctx.simple_framebuffer(size,samples=4)
clr=ctx.texture(size,4)
zbuf=ctx.depth_texture(size);zbuf.compare_func=''
zbuf.filter=(gl.NEAREST,gl.NEAREST)
flat=ctx.framebuffer([clr],zbuf)
dest=ctx.simple_framebuffer(size)
prog=ctx.program(vertex_shader="""#version 330
in vec3 p,n,c;
in float type;
uniform mat4 model,view;
uniform float span;
out vec3 N,C,P,L;
flat out int mat;
void main(){
 vec4 v=view*model*vec4(p,1);
 gl_Position=vec4(v.xy*2/span,-v.z*.16,1);
 N=mat3(view)*transpose(inverse(mat3(model)))*n; C=c; P=v.xyz; L=p; mat=int(type+.1);
}""",fragment_shader="""#version 330
in vec3 N,C,P,L;
flat in int mat;
out vec4 color;
float sq(float x){return x*x;}
float band(float x,float y,float w){return exp(-sq((x-y)/w));}
float strip(float x,float y,float w){return 1.-smoothstep(.28*w,w,abs(x-y));}
void main(){
 vec3 n=normalize(N+vec3(1e-8));
 if(n.z<0)n=-n;
 vec3 r=reflect(normalize(vec3(P.xy*.105,-1.)),n);
 float rim=pow(max(0.,1.-n.z),3.);
 float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
 float d=length(L.xy);
 float key=clamp(dot(n,normalize(vec3(-.5,.8,.52))),0.,1.);
 float soft=band(r.y,.47,.34)+.44*band(r.y,-.53,.17);
 float win=strip(r.y+.24*r.x,.58,.112)+.84*strip(r.x+.13*r.y,-.77,.083)+.53*strip(r.y-.13*r.x,-.57,.055);
 vec3 env=vec3(.74,.88,1.)*(.36*soft+win)+vec3(1.,.77,.54)*strip(r.x-.26*r.y,.832,.061);
 vec3 col=C*(.34+.71*key+.18*r.y)+env*.66+rim*vec3(.32,.41,.55);
 if(mat==1){
  col=C*(.81+key*.92)+.135*env+rim*.24+grain*.019;
  if(d>.261 && d<.352 && abs(n.z)>.25)col+=.022*cos(d*1620.)+.029*band(d,.312,.0016);
 }else if(mat==2){
  float a=atan(L.y,L.x);
  col=vec3(.85,.91,1.)*(.46+.18*sin(a*2.)+.07*cos(d*1640.)+.038*cos(d*2700.))+.17*env;
 }else if(mat==3){
  float coat=strip(r.y+.16*r.x,.32,.052)*.26+strip(r.x+.36*r.y,-.35,.028)*.19;
  float glow=.42+.74*key+.36*soft+.29*max(0.,r.y);
  col=C*glow+env*(.2+.34*rim)+rim*vec3(.26,.28,.31)+coat+grain*.02;
 }else if(mat==4)col=C+env*.08+rim*.16;
 else if(mat==5)col=C*(.64+key*.39)+env*.078+rim*.135+grain*.038;
 else if(mat==6)col=C*(.38+key*.63)+env*.29+rim*.22;
 else if(mat==7)col=C;
 else if(mat==8)col=C*(.61+soft*.5)+rim*.45+.21*env+vec3(.02,.035,.06)*smoothstep(-.1,.6,r.y);
 else if(mat==9)col=C*(.86+key*.51)+.14*env+rim*.13+.017*sin(dot(L,vec3(406.,-390.,548.)))*sin(dot(L,vec3(392.,400.,-299.)));
 else if(mat==10)col=C*(.68+key*.41)+env*.39+rim*.32+grain*.048;
 color=vec4(clamp(col,0.,1.),1.);
}""")
post=ctx.program(vertex_shader="""#version 330
out vec2 uv;
void main(){
 uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(uv*2.-1.,0.,1.);
}""",fragment_shader="""#version 330
uniform sampler2D rgb,depth;
in vec2 uv;
uniform float span;
uniform int mode;
out vec4 color;
void main(){
 vec3 c=texture(rgb,uv).rgb;float z=texture(depth,uv).r;
 vec2 q=uv-.5;
 if(z>.999){
  float rad=clamp(1.-4.*dot(q,q),0.,1.);
  if(mode==1){
   c+=.046*rad;
   vec2 g=(q+vec2(0.,(span>3.5?.87:span>2.7?.983:.683)/span))*vec2(2.02,28.);float ell=dot(g,g);
   c*=1.-.49*exp(-ell);
  }else c+=vec3(.061,.076,.095)*rad;
 }else{
  float ao=0.;
  vec2 v=vec2(.815,.58);
  for(int i=0;i<40;i++){
   v=mat2(-.737,.676,-.676,-.737)*v;
   float x=(float(i)+.5)/40.;
   float r=(1.7+x*x*52.);
   float dz=(z-texture(depth,uv+v*r/1080.).r)*12.5;
   float b=span*r/1080.;
   ao+=smoothstep(.07,.84,dz/b)*(1.-smoothstep(.06,.57,dz));
  }
  c*=max(.39,1.055-1.42*ao/40.);
 }
 color=vec4(c,1.);
}""")
quad=ctx.vertex_array(post,[])
post['rgb']=0;post['depth']=1
def begin(key):
 ctx.enable(gl.DEPTH_TEST);fbo.use()
 fbo.clear(*{'m':(.941,.925,.892,1),'l':(.043,.047,.066,1),'g':(.055,.078,.09,1)}[key])
def finish(mode=0):
 ctx.copy_framebuffer(flat,fbo)
 dest.use();ctx.disable(gl.DEPTH_TEST)
 clr.use(0);zbuf.use(1);post['mode']=mode;quad.render(vertices=3)
 return np.frombuffer(dest.read(components=3,alignment=1),np.uint8).reshape(H,W,3)[::-1,:,::-1].copy()
def draw(name,m=None):
 prog['model'].write((np.eye(4) if m is None else m).T.astype('f4').tobytes());objects[name].render()
def cam(span,m):
 prog['span']=float(span);post['span']=float(span);prog['view'].write(m.T.astype('f4').tobytes())


rubber=(.055,.064,.08,1); black=(.062,.077,.1,5);dark=(.11,.145,.18,6)
steel=(.55,.6,.66,0);silver=(.77,.81,.83,0);white=(.97,.98,1,7)
rotor=(.45,.5,.56,2);red=(1,.185,.035,3);orange=(1,.35,.06,7)
paint=(.075,.35,.72,6); glass=(.043,.091,.125,1)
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
 w=np.cross(u,v);a=np.linspace(0,2*pi,12)[None,:,None]
 skin(p[:,None,:]+r*(np.cos(a)*v[:,None,:]+np.sin(a)*w[:,None,:]),col,True)
