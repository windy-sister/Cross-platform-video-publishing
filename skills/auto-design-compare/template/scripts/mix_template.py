from soundbase import *

D=load('src/data.json');s=D['ts'];sr=48000
v=read('record/dry.wav','highpass=f=68,acompressor=threshold=-19dB:ratio=2.5:attack=7:release=130:makeup=2dB',chan=2)
B=D['beats']
N=len(v)
bed=read(next(Path('record').glob('music*.wav')),chan=2)
# Splice out the 57s-90s dead-silence hole in music-155s-e9f791bae832.wav with a 2.0s equal-power crossfade
xf=round(2.0*sr)
seg1=bed[round(.2*sr):round(55.5*sr)]
seg2=bed[round(91.0*sr):round(151.5*sr)]
ang=np.linspace(0,np.pi/2,xf)[:,None]
clean_bed=np.concatenate([seg1[:-xf], seg1[-xf:]*np.cos(ang)+seg2[:xf]*np.sin(ang), seg2[xf:]], axis=0)
def tile_bed(length, offset_sec):
 k=round(offset_sec*sr)%len(clean_bed)
 buf=np.concatenate([clean_bed[k:], clean_bed[:k]], axis=0)
 chunks=[buf]
 total=len(buf)
 while total<length:
  prev=chunks[-1]
  a=np.linspace(0,np.pi/2,xf)[:,None]
  chunks[-1]=prev[:-xf]
  blend=prev[-xf:]*np.cos(a)+clean_bed[:xf]*np.sin(a)
  chunks.append(blend)
  chunks.append(clean_bed[xf:])
  total+=len(clean_bed)-xf
 return np.concatenate(chunks, axis=0)[:length]
m=np.zeros_like(v)
# Continuous music across all 3 chapters (zero silent holes)
for a,b,from_sec in [(0,s[22],0),(s[22],s[39],24),(s[39],s[-1],58)]:
 i=round(a*sr);j=round(b*sr);w=round(1.25*sr)
 m[i:j]=tile_bed(j-i,from_sec)
 m[i:i+w]*=np.linspace(.08,1,w)[:,None];m[j-w:j]*=np.linspace(1,0,w)[:,None]
m*=np.sqrt(np.mean(v*v)/np.mean(m*m))*10**(-18/20)
for a,b in [(s[3]-.3,s[4]),(s[8]-.19,s[9]),(s[11]-.34,s[11]+.3),(s[15]-.3,s[15]+.8),(s[17]-.26,s[17]+.2),(s[26]-.4,s[26]+.31),(s[36]-.27,s[36]+.32),(s[42]-.27,s[43]),(s[48]-.49,s[49]),(B[50][4]-.43,s[51]),(s[53]-.2,s[54]),(s[58]-.24,s[58]+.31)]:
 i=int(a*sr);j=int(b*sr);m[i:j]*=np.interp(np.arange(j-i),[0,8900,j-i-7400,j-i],[1,.08,.08,1])[:,None]
fx=np.zeros_like(m)
rng=np.random.default_rng(7033)
log=[]
def clock(d):return np.arange(round(d*sr))/sr
def nz(t,low,high):
 z=rng.normal(size=len(t))
 f=np.fft.rfftfreq(len(t),1/sr)
 a=np.fft.irfft(np.fft.rfft(z)*np.exp(-.5*(f/high)**4)*(1-np.exp(-.5*(f/low)**4)),n=len(t))
 return a/np.std(a)
def put(start,a,gain,pan=0):
 offset=round(start*sr)
 n=min(len(a),N-offset)
 if n<=0:return
 y=a[:n]*gain/max(abs(a))
 pan=np.clip(pan,-.84,.84)
 sound=np.stack([y*np.sqrt(1-pan),y*np.sqrt(1+pan)],axis=-1)
 fx[max(offset,0):offset+n]+=sound[max(0,-offset):]
def nzlocal(t,low,high,seed):
 global rng
 keep=rng
 rng=np.random.default_rng(round(seed*10000))
 z=nz(t,low,high)
 rng=keep
 return z
def air(anchor,d=.46,g=.15,direction=-1,kind='swish'):
 t=clock(d);u=t/d;z=2*u-1
 if anchor!=105.388:log.append([kind,anchor,d])
 core=np.exp(-z*z*7)
 high=np.exp(-((z+.06)**2)*13)
 wind=.79*nz(t,150,720)*core+.37*nz(t,920,3800)*high+.17*nz(t,2800,8700)*high
 body=1.04*nz(t,69,240)*np.exp(-(z-.09)**2*8)
 wave=(body+wind)*np.sin(np.pi*u)
 if kind=='light':
  wave=(.11*body+wind*.55+.44*high*nzlocal(t,3180,7050,anchor))*np.sin(np.pi*u)**.7
  g*=.72 if anchor<100 else .57
 if kind=='dolly':
  wave=(1.27*body+.36*wind)*np.sin(np.pi*u)
  g*=.83

 put(anchor-d*.5,wave,g,direction*.79*np.tanh(z*3.8))
def tap(s,g=.14,p=0,material=1,record=True):
 if record:log.append(['click',s])
 t=clock(.135)
 a=.78*nz(t,900*material,5700*material)*np.exp(-t*266)
 for f,decay,amp in [(560,96,.72),(1280,172,.45),(2460,155,.28),(255,84,.75)]:
  a+=amp*np.sin(6.283*t*f*material)*np.exp(-decay*t)
 put(s,a*(1-np.exp(-t*2400)),g,p)
def thud(s,g=.2,weight=1):
 log.append(['impact',s])
 t=clock(.59)
 a=(np.sin(6.283*weight*(58*t+2.1*(1-np.exp(-42*t))))+.48*nz(t,68,245))*np.exp(-12.5*t)
 a+=.44*nz(t,250,1300)*np.exp(-47*t)
 put(s,a*(1-np.exp(-600*t)),g)
def latch(s,d,large):
 log.append(['hatch',s,d])
 tap(s,.179,.42,.71);tap(s+.057,.105,.35,1.51)
 t=clock(d);u=t/d
 a=nz(t,420,1780)*.46+nz(t,90,423)*.57+.14*nz(t,2200,5900)
 motor=(185 if large else 235)*(1+.76*np.sin(u*np.pi)**.54)
 phase=np.cumsum(motor)*2*np.pi/sr
 put(s+.028,(a+.5*np.sin(phase)+.19*np.sin(phase*2.07))*np.sin(u*np.pi)**.68,.099 if large else .075,.36-.27*u)
 tap(s+d,.126,.25,.54);tap(s+d+.048,.052,.26,.94)
def rule(s,d,side=1,vol=1):
 log.append(['tape',s,d])
 t=clock(d);u=t/d
 a=nz(t,1680,8200)*.45+nz(t,350,1060)
 put(s,a*np.sin(np.pi*u)**.8,.065*vol,side*(u-.5))
 for j,v in enumerate(np.arccos(1-2*np.arange(1,13)/13)/np.pi):
  tap(s+d*v,(.062 if j%4==1 else .035)*vol,side*(v-.5),1.34+.21*rng.random(),False)
 tap(s+d,.135*vol,.46*side,.91)
def flecks(s,d,count=27):
 log.append(['scatter',s,d])
 for j in range(count):
  u=rng.uniform(0,1)
  tap(s+u*d,.061*(1-u*.55),rng.uniform(-.55,.71),rng.uniform(.63,2.4),False)

for t,d,k in D['cuts']:
 if k=='h': air(t,.34,.135,-1)
 if k=='w': air(t,.32,.082,.87,'light')
 if k=='d': air(t,.38,.105,.03,'dolly')
for t in [s[3]+.063,s[8]+.04,B[58][3]+.03]:thud(t,.217)
for i,j in [(1,3),(1,5),(5,2),(5,4),(6,3),(7,3),(7,5),(9,4),(10,3),(10,4),(12,1),(12,2),(14,2),(16,0),(16,1),(16,2),(18,0),(18,1),(19,1),(20,0),(21,2),(23,2),(23,5),(24,3),(25,1),(25,3),(27,1),(28,3),(30,3),(30,4),(31,0),(34,7),(35,1),(36,0),(38,1),(38,3),(40,3),(41,4),(43,1),(43,2),(44,2),(44,3),(44,6),(47,2),(47,4),(49,4),(50,4),(51,1),(51,4),(53,0),(54,3),(56,2),(57,2)]:tap(B[i][j]+.027,.115,rng.uniform(-.42,.42),rng.uniform(.68,1.27))
for i,j,d,p in [(0,0,.38,0),(1,3,.42,.5),(2,0,.44,.15),(5,3,.48,-.36),(6,1,.52,.91),(7,4,.46,-1),(9,5,.42,-1),(14,1,.44,.05),(14,7,.46,.3),(17,0,.38,-.26),(18,4,.48,-1),(19,1,.44,.81),(20,2,.40,.2),(21,1,.38,.08),(23,1,.44,-.49),(23,4,.44,.54),(24,4,.50,.92),(28,4,.44,0),(30,1,.34,.71),(33,2,.44,.2),(34,3,.46,.73),(35,1,.42,-.23),(36,0,.34,.52),(40,1,.44,.06),(40,2,.48,.76),(41,1,.42,.42),(44,5,.40,-.5),(49,2,.42,-1),(50,0,.44,-1),(52,4,.44,0),(56,0,.52,.5),(57,0,.42,-.68)]:air(B[i][j]+d*.31,d,.088 if i in (30,31,32) else .105,p)
for t,d in [(27.73,1.14),(30.86,.87),(32.53,.5),(34.4,.74)]:flecks(t,d,15)
for i,j,d in [(12,1,.53),(12,2,.57),(27,0,.64),(27,1,.83),(28,0,.74),(28,1,.69)]:rule(B[i][j],d,1,.68)
latch(B[51][7],1.17,True)
save('record/cues.json',sorted(log,key=lambda row:row[1]))
write('record/effects.wav',fx)
for a in [v,m,fx,v+m+fx]:print('peak/rms',round(float(np.abs(a).max()),3),round(20*np.log10(np.std(a)),2))
write('record/mix.wav',v+m+fx)
def proc(args):
 return sp.run([ff,'-y','-hide_banner','-nostats','-i','record/mix.wav','-af',*args],stderr=sp.PIPE,check=True).stderr.decode('utf8','ignore')
f='loudnorm=I=-16:LRA=9:TP=-1.9:print_format=json'
r=proc([f,'-f','null','-']);a=json.loads(r[r.rfind('{'):r.rfind('}')+1]);f+=':measured_I={input_i}:measured_LRA={input_lra}:measured_TP={input_tp}:measured_thresh={input_thresh}:offset={target_offset}:linear=true'.format(**a)
result=proc([f,'-ar','48000','-ac','2','-c:a','pcm_s16le','public/audio/master.wav']);print(result[-340:]);Path('record/loudness.txt').write_text(result)



