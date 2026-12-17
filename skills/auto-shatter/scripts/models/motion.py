from suv import *
def render3(key,i,t,p):
 begin(key)
 if key=='m':
  import roof
  roof.show(i,t,p)
 else:power(key=='g',i,t,p)
 return finish(1 if key=='m' else 0)

