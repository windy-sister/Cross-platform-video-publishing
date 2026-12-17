from parts import *
# Mazda RF. Local x points rearward, y is height, z faces the near side.
wine=(.67,.023,.036,3);scarlet=(.93,.042,.046,3);shade=(.312,.013,.024,3)
honey=(.991,.516,.056,3)
def S(x,y,z):return np.diag([x,y,z,1])
def profile(x,pts):
 t=smooth(pts,16);return np.interp(x,t[:,0],t[:,1])
def loft(paths,c,m=None):
 skin(np.array([smooth(v,5) for v in paths]),c,True,m)
def patch(xs,top,bottom,depth,col):
 v=[]
 for x in xs:
  a,b=top(x),bottom(x)
  v.append([[x,a,depth],[x,.5*(a+b),depth+.013],[x,b,depth]])
 skin(np.asarray(v),col,True)
M('shell')
xx=np.linspace(-1.943,1.941,261)
rises=[(-1.97,-.058),(-1.78,.059),(-1.46,.158),(-1.18,.186),(-.918,.176),(-.49,.133),(-.075,.123),(.349,.144),(.814,.175),(1.196,.202),(1.53,.192),(1.818,.146),(1.956,.054)]
ys=profile(xx,rises)
widths=profile(xx,[(-1.953,.466),(-1.751,.739),(-1.262,.879),(-.813,.829),(-.101,.806),(.616,.834),(1.191,.889),(1.711,.836),(1.95,.612)])
def wheelgap(x):return min(abs(x+1.25),abs(x-1.074))
def low(x):
 d=wheelgap(x)
 if d<.365:return -.234+math.sqrt(.365**2-d*d)
 return -.377+.021*max(0,(-x-1.61)/.342)+.081*max(0,(x-1.53)/.426)
def edge(x,y,z):
 h=low(x);u=max(0,min(1,(wheelgap(x)-.326)/.174))
 return [[x,h+.002,z-.11],[x,h+.01,z-.003],[x,h+.031,z+.003],[x,h+(y-h)*.24,z-.018*u],[x,h+(y-h)*.56,z-.008*u],[x,h+(y-h)*.756,z+.004],[x,h+(y-h)*.86,z-.009],[x,y-.008,z-.073],[x,y,z-.136]]
for s in [-1,1]:
 mat=S(1,1,s)
 paths=[edge(x,y,w) for x,y,w in zip(xx,ys,widths)]
 skin(np.array(paths),redbody,True,mat)
 for core in [-1.25,1.074]:
  pts=[[core+.366*cos(a),-.235+.366*sin(a),s*(np.interp(core+.366*cos(a),xx,widths)+.002)] for a in np.linspace(0,pi,54)]
  line(pts,.008,scarlet)
  pts=[[core+.359*cos(a),-.235+.359*sin(a),s*(np.interp(core+.359*cos(a),xx,widths)-.014)] for a in np.linspace(0,pi,54)]
  line(pts,.013,black)
  ring(0,.36,-.042,.084,black,T(core,-.246,s*.687),68)
 def sidepath(pts,c,r,offs=.003):
  line([(x,y,s*(np.interp(x,xx,widths)+offs)) for x,y in smooth(pts,9)],r,c)
 sidepath([(-.568,.111),(-.674,-.026),(-.669,-.296),(-.485,-.317),(.248,-.294),(.456,-.245),(.561,-.035),(.576,.138)],rub,.006)
 sidepath([(-.854,-.326),(-.47,-.365),(.012,-.366),(.672,-.318)],shade,.022)
 sidepath([(-.849,-.386),(-.07,-.403),(.661,-.375)],graph,.015)
 sidepath([(-.741,.045),(-.362,.049),(.175,.057),(.659,.089)],scarlet,.006)
 sidepath([(-.832,.072),(-.204,.099),(.226,.119),(.61,.139)],black,.012,-.039)
 glob(.316,.062,s*.837,.128,.027,.016,shade)
 glob(.313,.067,s*.851,.106,.015,.011,scarlet)
 glob(-.746,-.007,.844*s,.069,.014,.016,steel)
 glob(-.746,-.006,.856*s,.058,.008,.009,white)
 glob(0,0,0,.15,.043,.053,glaze,T(-1.753,.018,s*.761)@R(.298))
 hose([[-1.907,-.055,s*.61],[-1.791,.014,s*.751],[-1.65,.065,s*.799]],.013,ice)
 glob(1.711,.049,s*.837,.103,.079,.043,shade)
 ring(.046,.075,0,.015,scarlet,T(1.711,.049,s*.874)@S(1,1,s),66)
 ring(.041,.056,0,.019,(1,.097,.048,7),T(1.711,.049,s*.874)@S(1,1,s),64)
 glob(1.837,.051,s*.783,.105,.038,.03,redbody)
 sidepath([(1.78,.046),(1.838,.054),(1.911,.062)],red,.012,.021)
 strut((-.368,.104,.763*s),(-.318,.187,s*.899),.021,black)
 glob(-.325,.211,s*.922,.105,.061,.084,redbody)
 glob(-.276,.211,s*.93,.071,.051,.079,glaze)
 rect(-.087,-.117,s*.393-.188,.399,.106,.376,graph,.039)
 rect(.149,.14,s*.401-.216,.151,.467,.432,graph,.057,R(-.159))
 rect(.179,.388,s*.401-.152,.122,.171,.304,black,.055,R(-.14))
 for h in [.363,.395,.427]:strut((.15,h,s*.553),(.191,h,s*.53),.007,dark)
 # seatback hoops
 hose([[.294,.088,s*.205],[.294,.367,s*.241],[.294,.433,s*.408],[.294,.367,s*.538],[.294,.092,s*.553]],.026,titan)
 # windscreen perimeter
 hose([[-1.017,.15,.739*s],[-.867,.274,.731*s],[-.567,.472,.682*s],[-.419,.554,.648*s]],.029,wine)
 hose([[-.874,.231,.731*s],[-.621,.399,.693*s],[-.416,.517,.655*s]],.012,graph)
 strut((.308,.161,s*.663),(.899,.149,s*.682),.018,rub)
# hood, deck and inner tub
for a,b in [(-1.944,-.926),(.982,1.942)]:
 v=[]
 for x in np.linspace(a,b,72):
  y=np.interp(x,xx,ys);z=np.interp(x,xx,widths)
  v.append([[x,y-.021-(.045 if x<-.94 else .016)*(1-u*u),u*(z-.117)] for u in np.linspace(-1,1,38)])
 skin(np.array(v),redbody,True)
for x in [-1.94,1.94]:
 z=.522 if x<0 else .646
 rect(x,-.154,-z,.031,.356,z*2,wine,.014)
 for s in [-1,1]:
  if x<0:
   hose([(-1.931,-.188,.483*s),(-1.852,-.241,.67*s),(-1.782,-.241,.731*s),(-1.658,-.226,.78*s)],.021,graph)
   hose([(-1.95,-.345,.42*s),(-1.868,-.358,.652*s),(-1.699,-.364,.781*s),(-1.617,-.364,.812*s)],.019,black)
   glob(-1.832,-.194,.684*s,.061,.076,.02,graph)
  else:
   hose([(1.93,-.273,.62*s),(1.803,-.298,.755*s),(1.542,-.333,.832*s)],.023,black)
   glob(1.697,-.124,s*.836,.074,.012,.007,scarlet)
 if x<0:
  rect(x-.018,-.16,-.43,.024,.168,.86,black,.011)
  rect(x-.018,-.347,-.506,.035,.032,1.012,graph,.01)
 else:
  rect(x+.019,-.118,-.197,.023,.131,.394,rub,.01)
  rect(x+.021,-.248,-.56,.021,.084,1.12,graph,.009)
  for s in [-1,1]:
   ring(.031,.043,0,.11,steel,T(1.847,-.27,s*.47)@ax,45)
rect(-.124,-.382,-.729,3.21,.069,1.458,black,.031)
rect(-.647,.013,-.678,.553,.124,1.354,black)
rect(.823,.071,-.724,.945,.055,1.446,graph,.024)
ring(.141,.166,-.008,.031,black,T(-.378,.213,.38)@R(-1.27,0,2),62)
# curved windshield
v=[]
for j in np.linspace(0,1,25):
 v.append([[-.991+.529*j-.059*(1-q*q),.147+.395*j+.02*sin(pi*j),(.739-.089*j)*q] for q in np.linspace(-1,1,43)])
skin(np.array(v),glaze,True)
line([[-.449-.031*(1-z*z),.544,.648*z] for z in np.linspace(-1,1,33)],.025,black)
M('sail')
for s in [-1,1]:
 mat=S(1,1,s)
 loft([[(.326,.565,.627),(.355,.523,.643),(.401,.442,.668),(.432,.317,.702),(.373,.134,.774)],
       [(.471,.535,.636),(.527,.499,.651),(.611,.392,.676),(.666,.265,.726),(.613,.144,.781)],
       [(.669,.471,.644),(.717,.426,.661),(.8,.348,.692),(.934,.226,.739),(.927,.163,.795)],
       [(.907,.36,.671),(.948,.329,.694),(1.012,.291,.723),(1.116,.211,.765),(1.133,.188,.791)],
       [(1.419,.188,.751),(1.43,.18,.756),(1.417,.174,.766),(1.401,.17,.774),(1.387,.163,.78)]],redbody,mat)
 hose([(.329,.562,.63*s),(.579,.503,.637*s),(.842,.393,.667*s),(1.193,.246,.727*s),(1.414,.189,.749*s)],.012,scarlet)
 hose([(.382,.533,s*.636),(.471,.449,s*.669),(.504,.293,s*.722),(.384,.151,s*.782)],.018,black)
 hose([(.394,.135,s*.774),(.79,.161,s*.789),(1.113,.182,s*.793),(1.391,.167,s*.778)],.012,shade)
 for x,y in [(.601,.176),(.885,.214)]:
  ring(0,.026,0,.023,titan,T(x,y,.701*s),21)
loft([[(.325,.542,.634*q),(.326,.565,.636*q),(.404,.561,.636*q),(.508,.528,.64*q),(.522,.51,.641*q)] for q in [-1,-.7,0,.7,1]],wine)
M('top')
# rolled edge, seals and hard liner
v=[]
for j in np.linspace(-1,1,27):
 v.append([[.197*q,.025+.009*(1-q*q)+.025*(1-j*j),.639*j] for q in np.linspace(-1,1,17)])
skin(np.array(v),scarlet,True)
rect(0,0,-.628,.398,.035,1.256,graph,.012)
for s in [-1,1]:
 rect(0,.012,s*.634-.01,.394,.043,.024,wine,.013)
 rect(0,-.015,s*.631-.012,.392,.013,.021,rub,.006)
 rect(0,-.006,s*.648-.005,.341,.014,.01,honey,.006)
 for x in [-.174,.174]:bolt(x,0,.651*s,.009)
M('window')
rect(0,0,-.595,.026,.372,1.19,glaze,.011)
for s in [-1,1]:box(0,.186*s,-.597,.048,.019,1.194,black)
M('bar')
rect(.5,0,-.5,1,.087,1,titan,.041)
rect(.5,0,.501,.726,.036,.018,dark,.015)
M('pivot')
ring(0,.029,-.022,.047,graph,N=29,b=.004)
bolt(0,0,.025,.017)
M('storage')
# The section view is only exposed for the luggage explanation.
rect(.729,-.064,.901,.624,.37,.018,graph,.048)
rect(.729,-.069,.92,.566,.316,.021,black,.031)
rect(1.451,-.046,.898,.759,.342,.018,graph,.054)
rect(1.451,-.049,.921,.715,.298,.013,(.14,.082,.058,5),.051)
rect(1.466,-.065,.944,.537,.199,.027,(.56,.246,.084,6),.039)
rect(1.466,-.06,.972,.521,.173,.016,(.65,.32,.132,5),.037)
for x in [1.296,1.626]:
 rect(x,-.067,.989,.033,.19,.008,(.221,.091,.037,6),.01)
 rect(x,-.028,.997,.044,.038,.007,bronze,.008)
 rect(x,-.027,1.005,.029,.025,.004,graph,.003)
hose([[1.384,.034,.987],[1.405,.076,.987],[1.519,.076,.987],[1.544,.034,.987]],.011,titan)
for y in [-.101,-.024]:
 rect(.741,y,.945,.449,.058,.025,honey,.017)
 for z in [.554,.928]:bolt(z,y,.973,.009)
box(.748,-.167,.952,.417,.021,.024,steel)
M('end')
def link(a,b,z):
 delta=np.subtract(b,a);length=np.linalg.norm(delta)
 draw('bar',T(*a,z)@R(math.atan2(delta[1],delta[0]))@S(length,.497,.024))
def foldarm(a,b,z,side):
 d=np.subtract(b,a);length=np.linalg.norm(d)
 mid=np.add(a,b)*.5+side*np.array([-d[1],d[0]])/length*math.sqrt(max(.00001,.398**2-(length/2)**2))
 link(a,mid,z);link(mid,b,z+.016)
 for v in (a,b,mid):draw('pivot',T(*v,z+.029))
def show(i,t,p):
 lift=ease(.003,.273,p)-ease(.718,.998,p)
 fold=ease(.21,.562,p);low=ease(.47,.799,p)
 if i==1:
  a=.189-.391*ease(0,1,p);cam(4.589-.247*p,R(.122-.064*p,1,2)@R(a,0,2)@T(y=-.259))
 elif i==2:cam(2.95+.237*p,R(.19,1,2)@R(-.41+.71*p,0,2)@T(-.45,-.319))
 else:cam(2.13+.18*cos(t),R(.13,1,2)@R(-.225+.28*t,0,2)@T(-1.03,-.054))
 draw('shell')
 for s in [-1,1]:
  for x in [-1.25,1.074]:
   m=T(x,-.218,s*.755)@S(.908,.908,.844*s)
   draw('brake',m);draw('street',m)
 dx=.252*lift;dy=.531*lift
 draw('sail',T(dx,dy))
 if lift>.003:
  for s in [-1,1]:
   foldarm((.525,.115),(.604+dx,.164+dy),.66*s,-1)
   foldarm((.851,.167),(.94+dx,.184+dy),.684*s,-1)
 draw('window',T(.46+.193*fold,.333-.479*ease(.132,.57,p),0)@R(-1.507*ease(.21,.61,p)))
 mid=T(.119+.182*fold+.419*low,.537+.084*sin(pi*fold)-.619*low)
 draw('top',mid)
 for side in [-1,1]:draw('pivot',mid@T(-.199,.046,.639*side)@S(.672,.672,.672))
 draw('top',mid@T(-.199,.046)@R(-pi*fold)@T(-.199,-.046))
 if .001<lift and low<.84 and p<.785:
  x=mid[0,3]+.128;y=mid[1,3]-.018
  for s in [-1,1]:
   link((.607,.134),(x,y),.599*s)
   draw('pivot',T(x,y,.614*s))
 if i==3:draw('storage')


