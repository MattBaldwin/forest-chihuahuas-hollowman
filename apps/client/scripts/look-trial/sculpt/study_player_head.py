"""Study for #326: writes a turnaround. Usage: python study_player_head.py <folder>/"""
import sys
from people import *
R=sys.argv[1]
rng=np.random.default_rng(7)
reset(); p,g=load_base()
cl,r=eye_fit(p,g,'l'); print('eye',cl,r)
faces=face_faces(p,g,1.30)
# --- a grown face: brow, long nose, wide jaw, squared chin
def style(p):
    p=brush(p,(cl[0],cl[1],cl[2]),0.036,scale=1.14)
    p=brush(p,(0.03,1.566,0.135),(0.036,0.016,0.03),move=(0,-0.0045,0.0065))      # brow ridge
    p=brush(p,(0,1.562,0.14),(0.018,0.02,0.03),move=(0,-0.002,0.005))
    p=brush(p,(0,1.532,0.155),(0.014,0.034,0.03),move=(0,0.001,0.0062),scale=(1.05,1,1)) # bridge
    p=brush(p,(0,1.512,0.165),(0.022,0.016,0.03),move=(0,-0.004,0.004),scale=(1.12,1,1))
    p=brush(p,(0.052,1.475,0.055),(0.036,0.045,0.055),move=(0.0095,-0.006,0.002))  # jaw corner
    p=brush(p,(0.024,1.432,0.105),(0.03,0.03,0.04),move=(0.0075,-0.007,0.005))     # chin width
    p=brush(p,(0,1.435,0.12),(0.03,0.03,0.04),move=(0,-0.006,0.0075))
    p=brush(p,(0.045,1.495,0.105),(0.022,0.026,0.035),move=(-0.0045,0,-0.0045))     # hollow cheek
    p=brush(p,(0.053,1.523,0.1),(0.024,0.016,0.035),move=(0.0035,0.001,0.0035))   # cheekbone
    p=brush(p,(0,MOUTH_Y,0.145),(0.036,0.019,0.03),move=(0,0,-0.0022),scale=(1.1,0.8,1))
    p=brush(p,(0.036,1.553,0.14),(0.026,0.012,0.02),move=(0.001,-0.0022,0.002))
    p=brush(p,(0.05,1.40,0.0),(0.05,0.07,0.08),move=(0.004,0,0))
    return p
p0=p.copy(); p=style(p)
eyes=[eye_fit(p,g,s) for s in 'lr']
o=make('head',p,faces); used=np.unique(np.concatenate([np.asarray(f) for f in faces])); paint(o,p0[used],'orig'); subdivide(o,2); og=painted(o,'orig')
q=points(o); n=normals(o)
# planes: flatten small areas toward their local mean for chiselled reads
cav=cavity(o,8); fine=cavity(o,2)
x,y,z=q.T; ax=np.abs(x)
SKIN=rgb('#c98c66'); FL=rgb('#c25c43'); 
c=np.tile(SKIN,(len(q),1))
c=blend(c,rgb('#dca57c'),0.5*smooth(0.0,0.8,n[:,1])*smooth(1.40,1.5,y))
c=blend(c,FL,0.42*gauss(np.hypot(ax-0.05,(y-1.515)*1.3),0.022)*smooth(0.05,0.1,z))
c=blend(c,FL,0.5*gauss(np.hypot(x,y-1.51),0.016)*smooth(0.14,0.16,z))
c=blend(c,FL,0.6*smooth(0.071,0.082,ax)*gauss(y-1.53,0.05)*(z<0.06))
c=blend(c,rgb('#8c4a38'),np.clip(cav*420,0,0.75))
c=blend(c,rgb('#e8b990'),np.clip(-cav*230,0,0.35))
# lips
ox,oy,oz=og.T; u=np.abs(ox)/0.026; top=0.0092*np.sqrt(np.clip(1-u**1.8,0,1))*(1-0.16*gauss(ox,0.0035)); bot=0.0115*np.sqrt(np.clip(1-u**2,0,1))
lip=smooth(0.0012,-0.0012,np.where(oy>MOUTH_Y,oy-MOUTH_Y-top,MOUTH_Y-oy-bot))*(oz>0.135)*(u<1.02)
c=blend(c,rgb('#3a1712'),0.85*gauss(oy-MOUTH_Y,0.0011)*(np.abs(ox)<0.027)*(oz>0.135))
c=blend(c,rgb('#a85a47'),0.6*lip)
# eye sockets, lash line
for e,er in eyes:
    d=np.linalg.norm(q-e,axis=1)-er
    near=np.hypot(x-e[0],y-e[1])<er*1.35
    c=blend(c,rgb('#7d4634'),0.35*gauss(np.hypot((x-e[0])/1.3,y-e[1]),0.016)*smooth(0.1,0.12,z))
    up=(y-e[1])>-0.001
    c=blend(c,rgb('#1d100b'),np.where(near&up,0.95*smooth(0.0021,0.0008,d),0))
    c=blend(c,rgb('#6b3427'),np.where(near&~up,0.6*smooth(0.0016,0.0006,d),0))
c=blend(c,rgb('#3a1f13'),0.6*smooth(0.071,0.0735,ax)*gauss(z-0.052,0.0075)*smooth(1.497,1.52,y)*smooth(1.56,1.55,y))
# stubble
st=smooth(1.497,1.482,y+0.0-0.35*np.maximum(0,ax-0.035)*-1*0-0.25*np.maximum(0,ax-0.03))*smooth(1.385,1.43,y)*smooth(0.0,0.035,z)
st=np.maximum(st, smooth(1.499,1.494,y)*smooth(1.482,1.486,y)*(ax<0.026)*(z>0.12))*(1-lip)
c=blend(c,rgb('#5a3524'),0.42*st*(0.72+0.55*noise(q*900,3)))
# scalp under the hair, with a hairline that frays
hl_front=1.598-0.0*ax
line=np.where(z>0.02, 1.607-2.6*np.maximum(0,ax-0.03)**1.5*3, 0)
def hairline(x,y,z):
    ax=np.abs(x); a=np.degrees(np.arctan2(ax,z-0.02))
    h=np.interp(a,[0,25,42,55,66,75,88,100,115,140,180],[1.598,1.598,1.605,1.592,1.560,1.520,1.532,1.566,1.532,1.492,1.482])
    ear=(np.abs(z-0.012)<0.045)&(ax>0.0735)&(y<1.578)
    return np.where(ear,-0.02,y-h)
hh=hairline(x,y,z)+0.006*(noise(q*160,5)-0.5)+0.004*(noise(q*500,6)-0.5)
HD=rgb('#2c150c')
c=blend(c,HD,0.93*smooth(-0.004,0.007,hh))
paint(o,c); o.data.materials.append(paint_material())
sc=Scalp(o)
balls=[eyeball('ball',e,er*0.99,gaze=(0.05 if i==0 else -0.0,-0.03,1)) for i,(e,er) in enumerate(eyes)]
for b in balls: b.data.materials.append(paint_material())

# a cap under the locks: the scalp, lifted where hair grows, thin at its edge
hq=points(o); hn=normals(o); H=hairline(*hq.T)+0.004*(noise(hq*160,5)-0.5)
fs=[tuple(f.vertices) for f in o.data.polygons]
keep=[f for f in fs if H[list(f)].min()>0.0005]
capo=make('cap',hq+hn*(-0.0012+0.0135*smooth(0.0,0.03,H)*(0.55+0.45*smooth(1.50,1.57,hq[:,1])))[:,None],keep)
apply(capo,'DECIMATE',ratio=0.1)
cs=Scalp(capo)
locks=[]; tone=[]; brow=[]
def face_hit(x,y): return np.array(sc.t.ray_cast(Vector((x,y,0.3)),Vector((0,0,-1)))[0])
# brows: a tapering ridge that thins to its tail, broken by three hairs' worth of layers
for s in (1,-1):
    for (t0,t1,dy,w) in ((0,0.8,0.0,0.0043),(0.22,1.0,0.0008,0.0031),(0.0,0.45,-0.0012,0.0030)):
        ts=np.linspace(t0,t1,8)
        pp=[]
        for t in ts:
            q0=face_hit(s*(0.0125+0.0405*t),1.5562+0.0075*np.sin(np.pi*min(1,t*0.8+0.05))-0.0045*t*t+dy+(0.0012 if s>0 else 0))
            pp.append(q0+np.array([0,0,0.0005]))
        k=np.linspace(0,1,8)
        prof=np.minimum(1,0.5+2.5*k)*(1-0.8*k**2)
        locks.append(ribbon(pp,np.tile([0,0,1.],(8,1)),w*prof,0.0014*prof)); tone.append(-1)
PART=0.026
def down(q,n,t):
    f=q-np.array([0.01,1.70,-0.03]); f/=np.linalg.norm(f)
    return f*np.array([0.55,1,1])+np.array([0,-0.7,-0.12*(q[2]<0)])
def over(q,n,t):   # from the parting across to his right, falling forward then back round the temple
    return np.array([-1,-0.25-0.75*t, 0.55-1.25*t])
def left(q,n,t): return np.array([0.7,-1.0,-0.12-0.5*t])
def add(r0,fl,L,lift,w,th2,k,**kw):
    locks.append(comb(cs,r0,fl,L,lift,w,th2,gap=-0.0015,**kw)); tone.append(k)
HC=np.array([0,1.565,0.02])
def dirn(phi,th): return np.array([np.sin(phi)*np.sin(th),np.cos(th),np.cos(phi)*np.sin(th)])
def root(phi,th):
    r=cs.t.ray_cast(Vector(HC+dirn(phi,th)*0.4),Vector(-dirn(phi,th)))[0]
    return np.array(r) if r is not None else np.array([0,0,0.])
# back and sides: long rows from the crown down, each covering the last one's roots
for (th0,num,L,w,lo) in ((2.0,13,0.030,0.0105,100),(1.72,15,0.044,0.0115,72),(1.4,15,0.064,0.0125,70),(1.05,14,0.084,0.0135,68),(0.7,12,0.104,0.014,70),(0.32,9,0.11,0.0145,85)):
    for i in range(num):
        phi=np.radians(lo+(360-2*lo)*(i+rng.uniform(-0.2,0.2))/(num-1))
        r0=root(phi,th0+rng.normal(0,0.05))
        if hairline(*r0)<0.006: continue
        deg=abs(np.degrees((phi+np.pi)%(2*np.pi)-np.pi))
        if deg<118: L_=min(L,max(0.022,(r0[1]-1.556)*1.12))
        else: L_=min(L,(r0[1]-1.482)*1.1+0.004)
        amp=rng.uniform(0.0005,0.0035); kick=np.clip(rng.normal(0.0015,0.0025),0,0.005)
        add(r0,down,L_*rng.uniform(0.86,1.12),lambda t,a=amp,k=kick:a*np.sin(np.pi*t)+k*t**3,w*rng.uniform(0.8,1.15),0.0036,rng.random(),steps=10,curl=rng.normal(0,0.12))
# the top: every lock swept back and across from the hairline, row behind row like the back
def swept(q,n,t):
    side=np.clip((q[0]-0.026)/0.03,-1,1)          # splits at a parting high on his left
    return np.array([0.62*side*(side<0)+0.45*side*(side>=0), 0.12-0.75*t, -1.0+0.25*t])
rows=((0.0045,17,0.098,0.0075),(0.017,16,0.098,0.0065),(0.031,14,0.094,0.0055),(0.045,12,0.09,0.0045),(0.058,10,0.085,0.004))
for row,(dy,num,L,amp0) in enumerate(rows):
    for i in range(num):
        ph=np.radians(np.interp(i,[0,num-1],[-60,60])+rng.normal(0,1.6))
        d2=np.array([np.sin(ph),0,np.cos(ph)]); a0=np.degrees(abs(ph))
        hy=np.interp(a0,[0,25,42,55,66],[1.598,1.598,1.605,1.592,1.56])+dy
        h=cs.t.ray_cast(Vector(np.array([0,hy,0.0])+d2*0.4),Vector(-d2))[0]
        if h is None: continue
        amp=amp0*rng.uniform(0.6,1.25)*(0.5+0.5*np.cos(ph))+0.0012
        add(h,swept,L*rng.uniform(0.85,1.12)*(0.8 if a0>45 else 1),lambda t,a=amp,k=max(0,rng.normal(0.001,0.003)):a*np.sin(np.pi*min(1,0.1+t*0.9))**0.8+k*t**3,0.0118*rng.uniform(0.75,1.2),0.0042,rng.random(),steps=11,curl=rng.normal(0,0.12),tip=0.08)
# the crown and the parting: covered from above, back to front so each row hides the last one's roots
for zz,num in ((-0.03,8),(-0.008,10),(0.014,11),(0.036,11),(0.056,11),(0.074,10)):
    for i in range(num):
        xx=np.interp(i,[0,num-1],[-0.056,0.058])+rng.normal(0,0.002)
        h=cs.t.ray_cast(Vector((xx,1.9,zz+rng.normal(0,0.003))),Vector((0,-1,0)))[0]
        if h is None: continue
        add(h,swept,rng.uniform(0.075,0.095),lambda t,a=rng.uniform(0.001,0.0045):a*np.sin(np.pi*min(1,0.1+t*0.9)),0.012*rng.uniform(0.8,1.15),0.0038,rng.random(),steps=10,curl=rng.normal(0,0.1),tip=0.08)
# two that got away, over the brow
for x0,L,dx in ((0.004,0.05,-0.75),(-0.016,0.043,-0.5)):
    h=np.array(cs.t.ray_cast(Vector((x0,1.606,0.4)),Vector((0,0,-1)))[0])
    add(h,lambda q,n,t,dx=dx:np.array([dx+0.3*t,0.35-1.9*t,0.6-0.5*t]),L,lambda t:0.011*np.sin(np.pi*min(1,0.15+0.75*t)),0.0066,0.0032,0.8,steps=10,tip=0.05)
H0,H1,H2=rgb('#2e160c'),rgb('#653118'),rgb('#a9642f')
h=hair_object('hair',locks,lambda i,uv,pp:np.stack([uv[:,0],uv[:,1],np.full(len(uv),tone[i]*0.5+0.5)],1))
idx=np.concatenate([np.full(len(l[0]),i) for i,l in enumerate(locks)])
apply(h,'SUBSURF',levels=2,render_levels=2,subdivision_type='SIMPLE')
u,v,k=painted(h).T; pos=points(h); nn=normals(h)
is_brow=k<0.3; 
st=noise(np.stack([u*13+k*400,v*1.6+k*77,k*900],1),4); st2=noise(np.stack([u*30+k*400,v*2.4,k*500],1),8)
c=blend(np.tile(H0,(len(u),1)),H1,smooth(0.0,0.3,v)*(0.45+0.55*smooth(0.2,0.75,st)))
c=blend(c,H2,np.clip((0.15+0.75*(k-0.5)*2)*gauss(v-0.5,0.3)*smooth(0.45,0.85,st),0,1)*0.8)
c=blend(c,H0*0.55,0.75*smooth(0.36,0.2,st2*0.5+st*0.5)+0.6*smooth(0.4,0.5,np.abs(u-0.5)))
c[is_brow]=rgb('#38190d')
set_points(h,pos-nn*(0.0009*smooth(0.45,0.2,st)*(~is_brow))[:,None])
paint(h,c); h.data.materials.append(paint_material())
cp=points(capo); paint(capo,np.tile(H0*0.9,(len(cp),1))); capo.data.materials.append(paint_material())
print('locks',len(locks),'hair tris',sum(len(f.vertices)-2 for f in h.data.polygons))
turnaround(R+'player_head.png',[0,1.525,0.03],0.72,yaws=(0,35,90,180),size=(560,700),samples=20)
