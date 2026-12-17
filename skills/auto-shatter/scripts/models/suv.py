from parts import *
M('gbody')
# main body and raised waist
rect(0,-.064,.021,1.826,4.506,.668,blue,.117)
rect(0,-.079,.583,1.835,4.479,.171,blue,.084)
rect(0,-.489,.739,1.77,3.46,.604,glaze,.097)
rect(0,-.633,1.327,1.735,3.157,.12,blue,.115)
rect(0,-.633,1.438,1.652,3.084,.036,blue,.097)
for j in range(-3,4):rect(j*.189,-1.095,1.468,.071,1.861,.024,blue,.03)
rect(0,.384,1.471,1.211,.858,.021,black,.061)
rect(0,.384,1.492,1.167,.82,.01,glaze,.054)
# raked windshield
front=T(0,1.259,.721)@R(.468,1,2)
rect(0,0,0,1.783,.05,.76,black,.011,front)
rect(0,0,.068,1.674,.063,.619,glaze,.016,front)
for x in [-.52,.224]:
 strut((x+.244,1.321,.766),(x-.119,1.257,.857),.009,steel)
 strut((x-.254,1.281,.848),(x+.296,1.278,.839),.014,rub)
# sculpted hood
rect(0,1.713,.736,1.428,1.005,.104,graph,.07)
rect(0,1.709,.762,1.405,1.006,.106,blue,.071)
for a in range(6):rect(0,1.337+.024*a,.864,1.071,.014,.008,rub,.004)
for s in [-1,1]:
 strut((.585*s,1.262,.871),(.537*s,2.151,.872),.012,blue)
 for q in [-1,1]:
  y=q*1.4
  rect(s*.915,y,.349,.302,.982,.139,graph,.065)
  rect(s*.915,y,.404,.292,.961,.111,blue,.07)
  for end in [-1,1]:rect(.944*s,y+end*.445,-.045,.238,.084,.48,black,.031)
 rect(s*.813,1.99,.742,.144,.235,.052,black,.036)
 rect(s*.813,1.99,.791,.125,.202,.045,ice,.024)
 rect(.887*s,-.64,1.396,.032,3.032,.042,titan,.013)
 for y in [-2.142,-1.28,-.123,1.155]:
  rect(s*.875,y,.683,.076,.128,.681,blue,.024)
 for y in [-1.162,-.023,.961]:
  strut((s*.919,y,.062),(s*.919,y,.734),.006,black)
 for y in [-.998,.092]:
  rect(.93*s,y,.601,.046,.19,.041,black,.02)
 for y in [-.175,.856]:
  for z in [.244,.589]:rect(.922*s,y,z,.035,.066,.065,blue,.017)
 rect(.946*s,-.077,-.101,.192,1.749,.077,titan,.04)
 for j in range(4):box(s*(.947+.023*j),-.077,-.022,.009,1.639,.009,rub)
 rect(.915*s,-.094,.475,.042,4.311,.062,graph,.019)
 strut((s*.849,.939,.782),(1.051*s,.913,.949),.034,black)
 rect(1.09*s,.901,.855,.249,.146,.184,blue,.065)
 rect(1.09*s,.833,.864,.234,.027,.153,glaze,.011)
 box(1.09*s,.975,.943,.172,.01,.016,white)
# Front and tail signature elements
rect(0,2.198,.01,1.893,.225,.255,graph,.09)
rect(0,2.244,.096,.923,.128,.143,dark,.049)
rect(0,2.213,.301,1.793,.101,.416,blue)
rect(0,2.273,.305,1.084,.06,.41,black,.026)
for j in range(4):box(0,2.303,.379+j*.083,1.037,.022,.026,titan)
face=R(-pi/2,1,2)
ring(0,.174,2.302,.024,glaze,T(0,0,.505)@face,58)
ring(.147,.157,2.326,.011,silver,T(0,0,.505)@face,58)
for j in range(3):
 a=T(0,0,.505)@face@R(2*pi*j/3)
 prism([(-.021,0),(.021,0),(0,-.157)],2.326,.013,silver,a)
for s in [-1,1]:
 a=T(.706*s,0,.507)@face
 ring(0,.158,2.241,.063,graph,a,56,.009)
 ring(.119,.138,2.302,.014,white,a,62)
 ring(0,.095,2.301,.023,glaze,a,58)
 ring(0,.047,2.325,.006,ice,a,54)
 rect(s*.76,-2.335,.161,.243,.048,.099,red,.017)
rect(0,-2.289,.008,1.948,.232,.169,black,.074)
rect(0,-2.414,.268,.802,.303,.764,graph,.101)
rect(0,-2.563,.321,.708,.035,.648,blue,.016)
rect(0,-2.573,.355,.646,.027,.577,black,.01)
box(0,-2.212,1.311,.394,.049,.038,red)
M('finish')
def power(g,i,t,p):
 body=False
 if g:
  sign=-1 if i==9 else 1
  angle=sign*pi*({2:2.46*(1-ease(0,.84,p))/pi,4:.53*ease(.43,1,p),5:.815*ease(.02,1,p),7:2*ease(.01,1,p),9:.74*ease(.445,1,p)}.get(i,0))
  body=i in [2,3,7]
  pitch={2:-1.165*(1-ease(.04,.79,p)),3:0,4:.08,5:-.96+.891*p,6:-.881+.63*p,7:-.39-.29*p,9:.133}.get(i,0)
  span={2:5.53+.09*p+.67*sin(pi*p)**2,3:5.617,4:5.39,5:5.104,6:4.74-.50*p,7:6.19,9:5.346}.get(i,5.8)
  cam(span,R(pitch,1,2)@R(angle)@T(z=-.503 if body else -.117))
 else:
  sign=1
  lift=ease(.06,.64,p)
  if i==4:cam(3.73-.484*p,R(-.833+.57*p,1,2)@R(.31-.61*p)@T(y=-1.379,z=-.199))
  elif i==7:cam(2.409-.851*p,R(-1.056+.47*p,1,2)@R(-.646+1.283*p)@T(0,1.561,-.523))
  else:
   u=ease(.04,.52,p)
   if i==5:cam(1.93+2.596*u,R(-.95+1.11*u,1,2)@R(.774-.942*u+.137*p)@T(.292*(1-u),-1.39*(1-u),-.191))
   else:cam(4.66-.291*p,R(-.571+.416*p,1,2)@R(-.358+.599*p)@T(z=-.173))
 if not body:
  draw('gbase' if g else 'lbase');draw('axles')
  if not g:
   draw('v12')
   draw('motor',T(0,-1.67,.674+(.28*(1-lift) if i==7 else 0)))
 if g and (i!=2 or p>.37):draw('nose',T(0,1.718 if body else 1.99,.932 if body else .38))
 if body:draw('gbody')
 for s in [-1,1]:
  for d in [-1,1]:
   rev=(-s*sign) if g else 1
   y=d*1.4
   orient=R(-s*pi/2,0,2)
   base=T(s*.885,y)
   if i in [2,3,4,6,7] and not (g and i in [4,7]):rot=0
   else:rot=rev*t*3.681
   draw('trail' if g else 'street',base@R(rot,1,2)@orient)
   if not body:
    draw('brake',base@orient)
    if g or d==1:draw('motor',T(s*.392,y,.094+(.252*(1-ease(0,.61,p)) if i in [4,6] else 0)))
   if (g and i in [4,5,9] and (i!=9 or p>.363)) or (not g and (i in [4,5,8] and (i==8 or d==1) and (i!=5 or p>.272))):
    draw(('back' if rev>0 else 'push') if g else 'electric',T(s*1.256,y-.115*rev*sin(t*6),.309)@R(pi if rev>0 else 0))

