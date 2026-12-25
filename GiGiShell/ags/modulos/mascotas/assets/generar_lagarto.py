#!/usr/bin/env python3
# Dibuja la mascota de la barra (un camaleón) y deja `lagarto.png` (una fila por
# gesto, un fotograma por columna) y `lagarto.json` (medidas y duración en ms de
# cada fotograma, que lee estado/comportamiento.ts). Tras cualquier retoque:
#   python3 generar_lagarto.py
#
# No son rejillas a mano sino un modelo articulado: así la cola se desenrolla y
# el cuerpo gira sin redibujar nada. Coordenadas "patas abajo": `y` crece desde
# la barra (y=0) hacia fuera; en la hoja, la fila 0 toca la barra.
import json, math, os
import numpy as np
from PIL import Image

# Celdas por fotograma y columna del origen del cuerpo.
W,H,OX=84,33,40
P={'o':(28,70,74),'s':(79,158,150),'b':(148,227,213),'l':(214,250,238),'r':(98,186,176),
   'e':(249,226,175),'p':(8,8,12),'t':(243,139,168),'T':(250,179,200)}
class C:
    def __init__(s): s.g=np.full((H,W),'',dtype='<U1'); s.Y,s.X=np.mgrid[0:H,0:W].astype(float); s.X=s.X-OX+.5; s.Y=s.Y+.5
    def put(s,m,c): s.g[m]=c
    def circ(s,x,y,r): return (s.X-x)**2+(s.Y-y)**2<=r*r
    def cap(s,a,b,r1,r2):
        dx,dy=b[0]-a[0],b[1]-a[1]; L=dx*dx+dy*dy or 1e-9
        t=np.clip(((s.X-a[0])*dx+(s.Y-a[1])*dy)/L,0,1)
        return (s.X-a[0]-t*dx)**2+(s.Y-a[1]-t*dy)**2<=(r1+(r2-r1)*t)**2
    def poly(s,pts):
        m=np.zeros((H,W),bool); n=len(pts); j=n-1
        for i in range(n):
            (x1,y1),(x2,y2)=pts[i],pts[j]
            if y1!=y2: m^=((y1>s.Y)!=(y2>s.Y))&(s.X<(x2-x1)*(s.Y-y1)/(y2-y1)+x1)
            j=i
        return m
def knee(a,b,l,sg):
    dx,dy=b[0]-a[0],b[1]-a[1]; d=max(.01,math.hypot(dx,dy)); h=math.sqrt(max(0,l*l-d*d/4))
    return ((a[0]+b[0])/2-dy/d*h*sg,(a[1]+b[1])/2+dx/d*h*sg)
def frame(fase=None,cola=0.,lengua=0.,ojo=(0,0),parpado=0,ang=0.,brazos=None,bajo=0.,onda=0.,boca=0,cabeza=0.,aire=None,mece=0,corre=False):
    """aire: fase del pataleo sin tocar la barra. ang: 0 andando, 90 colgado. cola 0 enrollada..1 estirada. bajo: 1 tumbado."""
    c=C(); th=math.radians(ang); piv=(-7,8.4-5.2*bajo+(1.2*ang/90))
    # Al andar solo se mueven las patas: un vaivén del cuerpo menor que una celda
    # se redondea distinto en cada fotograma y hace bailar píxeles de la boca.
    def R(x,y):
        return (piv[0]+x*math.cos(th)-y*math.sin(th),piv[1]+x*math.sin(th)+y*math.cos(th))
    hipR,hipF=R(0,0),R(11,-.2)
    def pie(cad,base,ph):
        if ang>45: return (base,.6)
        if aire is not None:
            a=2*math.pi*(aire+ph); return (cad[0]+base+4.5*math.sin(a),4.2+1.3*math.cos(a))
        if fase is None: return (cad[0]+(base),.6)
        q=(fase+ph)%1
        # Pie apoyado una parte `ap` del ciclo, de +z a -z: el cuerpo avanza 2z/ap
        # celdas por ciclo, lo mismo que dice CELDAS_POR_PASO en comportamiento.ts.
        z,ap=(4,.5) if corre else (3,.6)
        if q<ap: return (cad[0]+base+z*(1-2*q/ap),.6)
        k=(q-ap)/(1-ap); return (cad[0]+base-z+2*z*k,.6+2*math.sin(math.pi*k))
    def pata(h,f,col,sg,l=5.0):
        k=knee(h,f,l,sg)
        if col=='b': c.put((c.cap(h,k,2.4,2.)|c.cap(k,f,1.9,1.6))&(c.g!=''),'s')
        c.put(c.cap(h,k,1.5,1.1)|c.cap(k,f,1.05,.8),col)
        c.put(c.cap((f[0]-1.2,f[1]),(f[0]+1.4,f[1]),.62,.62),col)
    def brazo(h,i,col):
        h=(h[0]+mece,h[1])
        a=math.radians(brazos[i]); e=(h[0]+4.6*math.cos(a),h[1]+4.6*math.sin(a)); a2=a+math.radians(30)
        m=(e[0]+4*math.cos(a2),e[1]+4*math.sin(a2)); c.put(c.cap(h,e,1.4,1.)|c.cap(e,m,1.,.8),col)
        for d in(-.6,.6): c.put(c.cap(m,(m[0]+1.5*math.cos(a2+d),m[1]+1.5*math.sin(a2+d)),.55,.5),col)
    sp=2.2*bajo
    # lejanas
    pata(hipR,pie(hipR,-4.2 if ang>45 else 2.5-sp,.5),'s',1)
    if brazos: brazo(hipF,1,'s')
    else: pata(hipF,pie(hipF,-1+sp,0),'s',-1)
    # cola: curvatura que crece hacia la punta; estirada cae casi recta con una onda
    x,y=R(-1.5,1.8); a=math.pi-th*.1+(.25-.3*cola if ang<45 else 0); n=60; L=30; pts=[(x,y)]
    for i in range(n):
        t=i/n; k=(1-cola)*(.03+.47*t**.8)+cola*.035*math.sin(t*5+onda*6.28)
        a-=k*L/n
        x+=math.cos(a)*L/n; y+=math.sin(a)*L/n; pts.append((x,max(.7,y)))
    for i in range(n):
        t=i/n; c.put(c.cap(pts[i],pts[i+1],1.9*(1-t)**.9+.6,1.9*(1-t)**.9+.6),'r' if int(t*9)%2 else 'b')
    # cuerpo arqueado
    lomo=[(-2,1.6,2.8),(1,2.7,3.6),(4.5,3.3,4.1),(8,2.9,3.8),(11,2.2,3.0),(13.5,2.6,2.6)]
    for p,q in zip(lomo,lomo[1:]): c.put(c.cap(R(p[0],p[1]),R(q[0],q[1]),p[2],q[2]),'b')
    cuerpo=np.isin(c.g,['b'])
    ux,uy=c.X-piv[0],c.Y-piv[1]; lx=ux*math.cos(th)+uy*math.sin(th); ly=-ux*math.sin(th)+uy*math.cos(th)
    dentro=(lx>-2)&(lx<13)
    c.put(cuerpo&dentro&(ly<.4),'l')
    for sx in(1,4.6,8.2): c.put(cuerpo&(abs(lx-sx-(ly-3)*.25)<.65)&(ly>2.6),'r')
    # cabeza
    hx,hy=14.6,3.6+cabeza
    if lengua>0:
        a0=R(hx+5,hy-1.1); a1=R(hx+5+lengua*19,hy-1.1+lengua*.6); c.put(c.cap(a0,a1,.62,.62),'t'); c.put(c.circ(*a1,1.45),'T')
    c.put(c.poly([R(hx-4.2,hy),R(hx-4.6,hy+5.4),R(hx-2.6,hy+5.4),R(hx+3,hy+2)]),'b')
    c.put(c.cap(R(hx,hy),R(hx+3.8,hy-.9),3.2,1.8),'b')
    c.put(c.cap(R(hx-4,hy+4.9),R(hx-.4,hy+3.2),.6,.5),'r')
    c.put(c.cap(R(hx+1.8,hy-1.7-boca),R(hx+5.2,hy-1.5-boca),.45,.45),'s')
    # cresta
    for sx in(-1,2,5,8): c.put(c.circ(*R(sx,[4.6,6.4,7.5,7][(sx+1)//3]),.7),'r')
    pata(hipR,pie(hipR,-9 if ang>45 else -1.5-sp,0),'b',1)
    if brazos: brazo(hipF,0,'b')
    else: pata(hipF,pie(hipF,.8+sp,.5),'b',-1)
    ex,ey=R(hx+.6,hy+.7)
    ex,ey=math.floor(ex)+.5,math.floor(ey)+.5
    c.put(c.circ(ex,ey,1.5),'r' if parpado else 'e')
    if parpado: c.put((abs(c.X-ex)<1.6)&(abs(c.Y-ey)<.5),'o')
    else: c.put((c.X==ex+ojo[0])&(c.Y==ey+ojo[1]),'p')
    # contorno exterior (la lengua no lleva)
    s=~np.isin(c.g,['','t','T']); q=np.pad(s,1); n4=q[:-2,1:-1]|q[2:,1:-1]|q[1:-1,:-2]|q[1:-1,2:]
    c.put((c.g=='')&n4,'o')
    im=np.zeros((H,W,4),np.uint8)
    for k,v in P.items(): im[c.g==k]=(*v,255)
    return Image.fromarray(im)

def suave(t): return t*t*(3-2*t)
def cola(v,ms,**k): return (frame(cola=v,**k),ms)
# Colgado el cuerpo no se balancea: girarlo unos grados lo redondea entero de nuevo
# en cada fotograma. El movimiento lo ponen los brazos y los ojos.
def colgar(brazos,**k): return frame(ang=90,brazos=brazos,**k)

A={}
A['andar']=[(frame(fase=i/8,onda=i/8,ojo=(1,0)),150) for i in range(8)]
COLA_CORRIENDO=.45
A['arranca']=[(frame(fase=i/8,cola=COLA_CORRIENDO*suave(i/7),ojo=(1,0)),130-10*i) for i in range(8)]
A['correr']=[(frame(fase=i/8,cola=COLA_CORRIENDO,ojo=(1,0),corre=True),45) for i in range(8)]
A['frena']=[(frame(fase=i/8,cola=COLA_CORRIENDO*suave(1-i/7),ojo=(1,0)),60+12*i) for i in range(8)]
A['quieto']=[(frame(ojo=(1,0)),1300),(frame(ojo=(0,1)),700),(frame(ojo=(-1,0)),900),(frame(parpado=1),130),(frame(),600),(frame(ojo=(1,-1),cabeza=-1),700)]
# Estiramiento completo, recogida y medio tirón rápido.
A['cola']=[cola(0,500)]+[cola(suave(i/7),85) for i in range(1,8)]+[cola(1,140,onda=i/6) for i in range(1,6)]+[cola(1-suave(i/6),80) for i in range(1,7)]+[cola(0,350),cola(.3,50),cola(.6,180),cola(.35,60),cola(.1,60),cola(0,800)]
# Apunta, dispara la lengua y mastica lo que no ha cazado.
A['lengua']=[(frame(ojo=(1,0)),500),(frame(ojo=(1,1),cabeza=1),450),(frame(ojo=(1,0),boca=.8),260)]+[(frame(lengua=v,ojo=(1,0),boca=1),ms) for v,ms in((.4,35),(1,110),(.7,45),(.3,45))]+[(frame(boca=b,parpado=p),ms) for b,p,ms in((1,0,120),(0,0,120),(1,0,120),(0,1,160),(0,0,700))]
A['bajar']=[(frame(ang=a,brazos=b,ojo=(1,0)),ms) for a,b,ms in((18,(-50,-60),110),(48,(-10,-30),90),(80,(20,0),80),(100,(60,40),110),(90,(50,40),110))]
A['subir']=[(im,ms) for im,ms in reversed(A['bajar'][:3])]
# Intenta subir, casi llega con las manos, se escurre y cae de nuevo colgado.
A['resbala']=[(frame(ang=a,brazos=b,ojo=o,boca=c),ms) for a,b,o,c,ms in((80,(20,0),(1,0),0,90),(48,(-10,-30),(1,0),0,130),(26,(-48,-58),(1,1),0,260),(26,(-40,-66),(1,1),.8,170),(26,(-48,-58),(-1,0),.8,170),(55,(-30,-50),(-1,0),.8,60),(84,(-5,-25),(1,0),.8,60),(104,(60,40),(1,0),.8,110),(90,(50,40),(1,0),0,110))]
# Una vuelta de brazos; la media sirve para cuelgues de «una y media».
A['manotea']=[(colgar((25+50*math.sin(i*math.pi/2),25-50*math.sin(i*math.pi/2+.6)),ojo=((1,0) if i%4<2 else (-1,0)),boca=.8),110) for i in range(4)]
A['medioManoteo']=A['manotea'][:2]
# Una sola forma de brazos que se mece en bloque: girarlos poco a poco redibuja
# las manos distintas en cada fotograma.
CAIDOS=(62,50)
A['colgado']=[(colgar(CAIDOS,mece=m,parpado=p),ms) for m,p,ms in((0,0,520),(1,0,520),(0,0,390),(0,1,130),(0,0,520))]
# `bajo` separa el cuerpo dos celdas justas: con decimales cambia la silueta.
A['arrastrado']=[(frame(aire=i/6,bajo=-2/5.2,cola=.22+.1*math.sin(i*math.pi/3),ojo=((1,0) if i%6<3 else (-1,0)),boca=.8),80) for i in range(6)]
A['agacharse']=[(frame(bajo=.5),160)]
A['duerme']=[(frame(bajo=1,parpado=1,cabeza=v),900) for v in(-1,-2)]
A['agachado']=[(frame(bajo=1,cabeza=-1,ojo=o,parpado=p),ms) for o,p,ms in(((1,0),0,800),((-1,0),0,600),((0,1),0,470),((0,0),1,130))]
# Temblor: el mismo dibujo una celda a cada lado, sin deformarlo.
def mover(im,celdas): return Image.fromarray(np.roll(np.array(im),celdas,axis=1))
A['tiembla']=[(mover(frame(bajo=1,cabeza=-1,ojo=(1,0) if i<4 else (-1,0)),i%2),65) for i in range(8)]

if __name__=='__main__':
    destino=os.path.dirname(os.path.abspath(__file__))
    hoja=Image.new('RGBA',(W*max(map(len,A.values())),H*len(A)))
    for fila,fotogramas in enumerate(A.values()):
        for i,(im,_) in enumerate(fotogramas): hoja.paste(im,(i*W,fila*H))
    hoja.save(os.path.join(destino,'lagarto.png'),optimize=True)
    with open(os.path.join(destino,'lagarto.json'),'w') as f:
        json.dump({'ancho':W,'alto':H,'gestos':{k:[ms for _,ms in v] for k,v in A.items()}},f,indent=2); f.write('\n')
