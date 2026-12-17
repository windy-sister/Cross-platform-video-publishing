from geometry import *
lime=(.73,.99,.25,7);cyan=(.06,.9,.99,7);amber=(1,.38,.04,7);ice=(.55,.8,.95,4)
blue=(.077,.297,.83,3);redbody=(.84,.032,.058,3);bronze=(.95,.46,.12,6)
graph=(.078,.094,.119,9);glaze=(.059,.116,.166,8);titan=(.32,.38,.44,0)
cast=(.51,.56,.61,10);rub=(.045,.048,.055,1);cable=(1.,.242,.031,3)
ax=R(-pi/2,0,2)
def ease(a,b,t):
 u=min(1,max(0,(t-a)/(b-a)));return u*u*(3-2*u)
def rect(x,y,z,w,h,d,c,r=.06,m=None):
 r=min(r,.49*w,.49*h)
 pts=[(x+i*(w/2-r)+r*cos(a+k*pi/2),y+j*(h/2-r)+r*sin(a+k*pi/2)) for k,(i,j) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]) for a in np.linspace(0,pi/2,6)]
 prism(pts,z,d,c,m,b=min(.017,d*.23))
def smooth(pts,n=8):
 a=np.array(pts,dtype=float);a=np.vstack([a[0],a,a[-1]]);v=np.linspace(0,1,n,endpoint=False)[:,None]
 out=[.5*((2*b)+(-a0+c)*v+(2*a0-5*b+4*c-d)*v**2+(-a0+3*b-3*c+d)*v**3) for a0,b,c,d in zip(a,a[1:],a[2:],a[3:])]
 return np.vstack(out+[a[-1]])
def hose(pts,r,c):line(smooth(pts),r,c)
def bolt(x,y,z,d=.013,m=I()):
 a=m@T(x,y,z);ring(0,d*1.27,0,d*.32,dark,a,12);ring(0,d,d*.31,d*.87,silver,a,6,.0018);ring(0,d*.46,d*1.18,.0008,black,a,6)
def strut(a,b,r,c):
 d=np.subtract(b,a);h=np.linalg.norm(d);z=d/h;x=np.cross(z,[.2,.81,.22]);x/=np.linalg.norm(x);m=T(*a);m[:3,:3]=np.stack([x,np.cross(z,x),z],axis=1)
 ring(0,r,0,h,c,m,18,b=r*.18)
def glob(x,y,z,a,b,c,col,m=I()):
 lathe([(cos(v),sin(v)) for v in np.linspace(-pi/2,pi/2,18)],col,38,m@T(x,y,z)@np.diag([a,b,c,1]),True)
def wheel(name,off):
 M(name)
 lathe([(.235,-.118),(.273,-.14),(.327,-.134),(.347,-.12),(.357,-.088),(.357,.088),(.347,.12),(.327,.134),(.287,.139),(.235,.124)],rubber,106,smooth=True)
 for j in range(46 if off else 63):
  a=R(2*pi*j/(46 if off else 63))
  for s in [-1,1]:
   for seg in range(2):
    m=a@T(z=s*(.029+seg*.057))@R(s*(.34 if off else .139),1,2)
    box(.356,0,-.026,.014 if off else .009,.037 if off else .029,.052,(.165,.174,.19,1),m)
 for n in range(3):
  box(.365,0,-.083,.004,.024,.166,(.39,.421,.46,6),R(2*pi*n/3))
 for s in [-1,1]:
  for d in [.264,.314,.329]:ring(d,d+.0025,.137*s,.002,rub,N=104)
  for j in range(36):box(.292,0,s*.138,.019,.003,.0015,black,R(j*pi/18))
 ring(.202,.242,-.118,.241,graph,N=88,b=.014)
 ring(.229,.244,.119,.011,titan,N=98,b=.004)
 ring(.02,.183,.042,.027,rotor,N=86)
 ring(.039,.083,.066,.036,titan,N=54)
 for j in range(24):
  for i in range(2):ring(0,.005,.069,.0014,rub,R(j*pi/12+i*.09)@T(.14+i*.023),8)
 for j in range(5):
  for s in [-1,1]:
   m=R(j*2*pi/5)
   pts=[(.039,-.023*s),(.082,.027*s),(.197,.101*s),(.221,.064*s),(.108,-.002*s),(.078,-.027*s)]
   prism(pts,.089,.052,graph,m,b=.011,top=titan if off else steel)
   prism([(.073,.014*s),(.21,.079*s),(.20,.093*s),(.092,.031*s)],.141,.002,black,m)
  bolt(.052*cos(j*2*pi/5),.052*sin(j*2*pi/5),.143,.010)
 ring(0,.047,.099,.053,graph,N=62,b=.008)
 ring(.031,.036,.152,.003,steel,N=55)
 ring(0,.023,.152,.002,titan,N=54)
wheel('street',False);wheel('trail',True)
M('brake')
rect(-.139,0,.07,.068,.184,.033,red,.029)
for i in range(4):box(-.136,.018*(i-1.5),.104,.026,.006,.002,white)
for name,c in [('back',amber),('push',lime),('electric',cyan)]:
 M(name);box(0,-.11,0,.066,.6,.032,c)
 prism([(-.143,.13),(0,.413),(.143,.13)],0,.032,c)
 for v in [-.53,-.65]:box(0,v,0,.066,.057,.03,c)
M('nose')
prism([(-.099,0),(0,.13),(.099,0)],0,.02,lime)
M('motor')
# Ribbed end bell, laminated stator, split case and power electronics
ring(.049,.194,-.144,.285,cast,ax,68,.017)
for j in range(11):ring(.18,.206,-.13+.024*j,.009,titan,ax,68,.003)
for s in [-1,1]:
 m=R(-s*pi/2,0,2)
 ring(.047,.211,.134,.024,steel,m,64,.009)
 ring(.047,.183,.156,.017,titan,m,64,.005)
 for d in [.067,.115,.145,.17]:ring(d,d+.008,.173,.009,cast,m,60,.002)
 for j in range(16):
  rot=m@R(j*pi/8)
  box(.126,0,.169,.125,.009,.015,steel,rot)
  if j%2==0:bolt(.189,0,.157,.013,rot)
 ring(.038,.072,.172,.023,dark,m,48,.005)
 ring(.03,.056,.192,.009,steel,m,46)
rect(0,.028,.123,.38,.239,.141,titan,.045)
rect(0,.028,.247,.389,.254,.026,steel,.036)
rect(0,.028,.274,.321,.191,.037,cast,.026)
for j in range(8):box((j-3.5)*.03,.021,.31,.009,.148,.009,titan)
for s in [-1,1]:
 for q in [-1,1]:bolt(s*.17,.028+q*.106,.274,.009)
 rect(.106*s,-.124,.186,.082,.066,.067,cable,.013)
M('axles')
for s in [-1,1]:
 for d in [-1,1]:
  a=T(0,1.4*d,0)@R(-s*pi/2,0,2)
  ring(0,.037,.028,.86,steel,a,24)
  for j in range(6):ring(.035,.07-j*.003,.609+j*.019,.016,black,a,22,.006)
  ring(0,.103,.746,.062,titan,a,34)
  for q in [-1,1]:
   strut((s*.412,1.4*d+q*.336,-.12),(s*.815,1.4*d,-.087),.027,steel)
   strut((s*.532,1.4*d+q*.256,.175),(s*.784,1.4*d,.095),.023,titan)
   strut((s*.334,1.4*d+q*.33,-.117),(s*.47,1.4*d+q*.345,.118),.033,dark)
  a=T(s*.681,1.4*d,-.04)
  ring(0,.027,0,.412,titan,a,22)
  for z in [.081,.345]:ring(0,.076,z,.018,steel,a,26)
  v=np.linspace(0,pi*12,103);line(np.array([s*.681+.055*np.cos(v),1.4*d+.055*np.sin(v),.108+.222*v/(pi*12)]).T,.009,(.92,.258,.045,3))
  ring(0,.068,.359,.027,dark,a,30);bolt(s*.681,1.4*d,.347,.022)
M('gbase')
rect(0,0,-.196,1.303,2.204,.234,dark,.15)
rect(0,0,.034,1.225,2.116,.057,titan,.074)
for s in [-1,1]:
 x=s*.59
 for j in range(5):
  cy=.383*(j-2)
  rect(s*.25,cy,.092,.457,.351,.059,graph,.042)
  for jj in range(6):box(s*.25,cy+(jj-2.5)*.047,.151,.364,.012,.008,dark)
  for a in [-1,1]:bolt(s*.461,cy+a*.137,.15,.0125)
 hose([[x*.81,-1.93,.036],[x*.89,-1.67,.145],[x,-1.08,.139],[x,.88,.139],[x*.89,1.67,.145],[x*.81,1.93,.036]],.062,graph)
 box(x,0,.191,.068,2.22,.015,titan)
 for j in range(11):bolt(x,(j-5)*.202,.209,.013)
 for d in [-1,1]:
  rect(0,d*1.775,.018,.964,.095,.098,dark,.023)
  hose([[s*.28,d*1.25,.347],[s*.263,d*1.094,.324],[s*.102,d*.955,.2],[s*.056,d*.688,.192]],.021,cable)
  hose([[s*.442,d*1.396,.279],[s*.498,d*1.101,.183],[s*.503,d*.849,.169],[s*.503,d*.437,.15]],.014,steel)
for j in [-1,0,1]:box(0,.585*j,.167,1.174,.045,.022,steel)
M('lbase')
# Narrow central pack and a perimeter spaceframe
rect(0,.424,-.166,.38,1.53,.327,graph)
rect(0,.424,.157,.34,1.489,.041,titan,.034)
for j in range(13):
 y=-.226+.108*j;rect(0,y,.196,.272,.092,.024,black,.011)
 for s in [-1,1]:bolt(.112*s,y,.22,.009)
for s in [-1,1]:
 rect(s*.706,.259,-.114,.124,1.62,.191,graph,.056)
 for q in [-1,1]:strut((s*.723,.24+q*.746,.066),(s*.512,.236+q*1.324,.104),.051,titan)
 for j in range(2):
  hose([[s*(.21+.034*j),1.28,.31],[s*(.202+.038*j),.958,.199],[s*(.208+.038*j),.202,.12],[s*(.208+.038*j),-.217,.13],[s*(.48+.045*j),-.46,.186],[s*(.554+.038*j),-1.053,.145],[s*.49,-1.526,.186]],.014,cable if not j else steel)
 for y in [.94,-.428]:
  strut((0,y,.032),(s*.675,y,.045),.035,titan)
  strut((s*.177,y,.032),(s*.684,y-.244,.057),.021,steel)
 rect(s*.466,.192,-.147,.366,1.282,.047,graph,.04)
 for j in range(7):box(s*.452,.076+j*.081,-.099,.284,.022,.017,dark)
M('v12')
rect(0,-.844,.031,.695,1.106,.32,cast)
for s in [-1,1]:
 m=T(s*.297,-.816,.338)@R(.48*s,0,2)
 rect(0,0,-.068,.294,1.088,.191,titan,.036,m)
 rect(0,0,.119,.29,1.07,.071,graph,.039,m)
 for n in range(6):
  y=.409-n*.164
  rect(0,y,.171,.235,.136,.036,dark,.029,m)
  for q in [-1,1]:bolt(.114*q,y,.21,.0115,m)
  hose([(s*.313,y-.816,.263),(s*(.435+.013*n),y-.826,.243),(s*(.566+.008*n),y-.947,.198),(s*(.619-.013*n),-1.478,.096),(s*.418,-1.886,.135)],.025,(.61,.443,.269,0))
  hose([(s*.081,y-.815,.622),(s*.179,y-.816,.688),(s*.229,y-.816,.639),(s*.286,y-.819,.491)],.053,titan)
 for j in range(3):box(.031*j-.031,0,.207,.014,.969,.016,silver,m)
 rect(s*.118,-.815,.521,.187,1.096,.152,graph,.072)
 for q in [-1,1]:box(.118*s+.053*q,-.81,.675,.009,.906,.008,bronze)
 for j in range(5):bolt(s*.118,-.383-.218*j,.675,.0125)
 strut((s*.724,-.509,.32),(s*.592,-1.463,.513),.019,steel)
 strut((s*.724,-.509,.32),(s*.187,-.25,.251),.024,steel)
 ring(.045,.091,-2.017,.247,titan,T(s*.476,0,.141)@R(-pi/2,1,2),48,.008)
for j in range(5):box(0,-.426-j*.207,.61,.082,.1,.019,steel)
# Transverse gearbox with end bearings, webs and fasteners
for y,z,d in [(-1.529,.199,.244),(-1.838,.19,.177)]:
 a=T(0,y,z)@ax
 ring(0,d,-.472,.944,cast,a,68,.025)
 for j in range(12):ring(d-.009,d+.019,-.451+j*.081,.018,titan,a,48,.004)
 for q in [-1,1]:
  e=T(0,y,z)@R(q*pi/2,0,2)
  ring(0,d*.9,.472,.03,steel,e,50,.007)
  ring(.052,d*.72,.501,.01,dark,e,50)
  for j in range(12):
   a=e@R(j*pi/6)
   box(d*.56,0,.509,d*.64,.012,.024,cast,a);bolt(d*.78,0,.533,.011,a)
  ring(.044,.068,.525,.031,silver,e,48)
  ring(0,.044,.526,.016,black,e,48)
for s in [-1,1]:
 for j in range(3):
  x=s*(.18+j*.04);hose([[x,-1.498,.411],[x,-1.727,.493],[x,-1.946,.521],[x*.69,-1.911,.724],[x*.52,-1.804,.735]],.013,cable)
M('end')
