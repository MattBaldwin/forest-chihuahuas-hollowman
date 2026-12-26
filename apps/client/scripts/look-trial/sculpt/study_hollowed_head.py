"""Study for #326: writes a turnaround. Usage: python study_hollowed_head.py <folder>/"""
import sys
from people import *
R=sys.argv[1]
rng=np.random.default_rng(3)
reset(); p,g=load_base()
faces=face_faces(p,g,1.28)
def style(p):
    cl=EYE
    p=brush(p,(cl[0],cl[1],cl[2]),0.036,scale=1.16)
    # skin drawn over the bone: temples, cheeks and sockets sink; cheekbones and brow stand out
    p=brush(p,(0.055,1.488,0.09),(0.03,0.04,0.05),move=(-0.0165,0,-0.012))
    p=brush(p,(0.068,1.575,0.075),(0.022,0.032,0.04),move=(-0.008,0,-0.004))
    p=brush(p,(0.05,1.522,0.105),(0.026,0.014,0.04),move=(0.004,0.002,0.008))
    p=brush(p,(0.031,1.569,0.135),(0.036,0.016,0.03),move=(0,-0.004,0.0095))
    p=brush(p,(0.031,1.530,0.13),(0.026,0.013,0.03),move=(0,0,-0.005))
    p=brush(p,(0,1.53,0.155),(0.013,0.036,0.03),move=(0,0,0.005),scale=(0.8,1,1))
    p=brush(p,(0,1.505,0.165),(0.024,0.018,0.03),move=(0,-0.005,-0.002),scale=(0.82,1,1))
    p=brush(p,(0.05,1.468,0.055),(0.034,0.045,0.055),move=(0.004,-0.006,0))
    # throat: cords and a hollow
    p=brush(p,(0.05,1.38,0.03),(0.05,0.07,0.09),move=(-0.0145,0,0),scale=(0.85,1,1))
    # the whole face is a little too long
    t=smooth(1.555,1.43,p[:,1])*smooth(0.0,0.06,p[:,2]); p[:,1]-=0.017*t
    return p
p0=p.copy(); x,y,z=p0.T
# the jaw has dropped and slid to one side: split exactly where the lips meet, blending out to the ears
lips=smooth(MOUTH_Y+0.0002,MOUTH_Y-0.0002,y)
wide=smooth(MOUTH_Y+0.022,MOUTH_Y-0.022,y)*smooth(0.0,0.07,z)
k=smooth(0.030,0.022,np.abs(x))*smooth(0.085,0.11,z)
j=np.clip((lips*k+wide*(1-k))*smooth(1.385,1.43,y),0,1)
p=style(p)
pv=np.array([0,1.50,0.02]); ang=0.15*j
d=p-pv
yy=d[:,1]*np.cos(ang)-d[:,2]*np.sin(ang); zz=d[:,1]*np.sin(ang)+d[:,2]*np.cos(ang)
p=np.stack([p[:,0]+0.008*j,pv[1]+yy,pv[2]+zz],1)
eyes=[eye_fit(p,g,s) for s in 'lr']
o=make('head',p,faces); used=np.unique(np.concatenate([np.asarray(f) for f in faces])); paint(o,p0[used],'orig'); subdivide(o,2); og=painted(o,'orig')
q=points(o)
# planes: carve like bark, flattening small cells to facets
q0=q.copy()
seeds=q[rng.choice(len(q),420,replace=False)]
from scipy.spatial import cKDTree
_,ci=cKDTree(seeds).query(q*np.array([1,0.72,1])+0.0) if False else cKDTree(seeds*np.array([1,.55,1])).query(q*np.array([1,.55,1]))
for k in range(len(seeds)):
    m=ci==k
    if m.sum()<12: continue
    c0=q[m].mean(0); u,s_,vt=np.linalg.svd(q[m]-c0,full_matrices=False); n0=vt[2]
    if s_[2]/s_[1]>0.33: continue
    q[m]-=0.55*((q[m]-c0)@n0)[:,None]*n0
q=q0+(relax(q,edges(o),2)-q0)*0.8
set_points(o,q)
x,y,z=q.T
# where the face has gone: from his right temple down through the eye and cheek to the jaw
cx=-0.047; 
fld=np.hypot((x-(-0.052+0.10*(y-1.53)))/0.043,(y-1.528)/0.078)
fld+=0.42*(fbm(q*np.array([70,34,70]),4,3)-0.5)+0.30*(noise(q*np.array([170,60,170]),9)-0.5)
gone=(z>0.012)&(fld<0.86)
crack=np.where(z>0.0,fld-0.86,9)
F=[tuple(f.vertices) for f in o.data.polygons]
keep=[f for f in F if not gone[list(f)].any()]
# the edge curls outward like dry bark
n=normals(o); curl=gauss(np.maximum(crack,0),0.12)*(z>0.012)
q2=q+n*(0.0055*curl*(0.5+noise(q*60,2)))[:,None]
shell=make('shell',q2,keep)
ids=np.unique(np.concatenate([np.asarray(f) for f in keep])); bpy.data.objects.remove(o)
cav=cavity(shell,8)
og=og[ids]; ox,oy,oz=og.T; q=points(shell); x,y,z=q.T; cr=crack[ids]; n=normals(shell); ax=np.abs(x)
c=np.tile(rgb('#a39c8c'),(len(q),1))
c=blend(c,rgb('#c9c2ae'),0.6*smooth(0.1,0.9,n[:,1])+0.0)
c=blend(c,rgb('#6d6a5c'),0.7*smooth(0.35,0.75,fbm(q*45,1)))
c=blend(c,rgb('#5b4a45'),np.clip(cav*300,0,0.85))
c=blend(c,rgb('#d6ccb0'),np.clip(-cav*260,0,0.5))
# grain running down, as if skin were turning to bark
gr=noise(q*np.array([420,26,420]),12)
c=blend(c,rgb('#453a30'),0.55*smooth(0.62,0.85,gr)*np.clip(0.25+gauss(cr,0.45),0,1))
c=blend(c,rgb('#2a201a'),0.92*gauss(np.maximum(cr,0),0.06))
# hairline cracks running from the break
v1=np.abs(fbm(q*np.array([60,40,60]),21,3)-0.5)
c=blend(c,rgb('#1c1512'),0.9*smooth(0.014,0.004,v1)*smooth(0.75,0.1,cr)*(z>0.01))
e,er=eyes[0]
c=blend(c,rgb('#3a2a2a'),0.78*gauss(np.hypot((x-e[0])/1.25,y-e[1]+0.002),0.0175)*(z>0.08))
u=np.abs(ox)/0.027
lip=smooth(0.003,-0.002,np.where(oy>MOUTH_Y,oy-MOUTH_Y-0.009*np.sqrt(np.clip(1-u**1.8,0,1)),MOUTH_Y-oy-0.011*np.sqrt(np.clip(1-u**2,0,1))))*(oz>0.13)
c=blend(c,rgb('#57443d'),0.72*lip)
c=blend(c,rgb('#0d0807'),smooth(0.003,0.0,oz-(0.1455-9*ox**2))*(np.abs(ox)<0.03)*(np.abs(oy-MOUTH_Y)<0.014)*(oz>0.04))
c=blend(c,rgb('#40352c'),0.75*smooth(1.41,1.33,y)*(0.5+noise(q*50,8)))
hl=np.interp(np.degrees(np.arctan2(ax,z-0.02)),[0,25,42,55,66,75,88,100,115,140,180],[1.622,1.618,1.62,1.606,1.575,1.545,1.535,1.55,1.52,1.468,1.455])
c=blend(c,rgb('#2b2521'),0.75*smooth(-0.004,0.01,y-hl+0.02*(noise(q*90,31)-0.5)))
paint(shell,c)
# the inner wall: only what the break lets you see, joined to the edge all round it
F2=[tuple(f.vertices) for f in shell.data.polygons]
cen=np.array([q[list(f)].mean(0) for f in F2])
co=np.array([og[list(f)].mean(0) for f in F2])
hide=(np.linalg.norm(cen-eyes[0][0],axis=1)<0.024)|((np.abs(co[:,0])<0.034)&(np.abs(co[:,1]-1.483)<0.034)&(co[:,2]>0.03))|(cen[:,1]<1.38)
from collections import Counter
cnt=Counter(tuple(sorted((f[i],f[(i+1)%len(f)]))) for f in F2 for i in range(len(f)))
N=len(q); nn=relax(n,edges(shell),6); nn/=np.linalg.norm(nn,axis=1)[:,None]
inner=q-nn*(0.0034+0.004*smooth(0.1,0.7,cr))[:,None]
FF=list(F2)+[tuple(N+i for i in reversed(f)) for f,h in zip(F2,hide) if not h]
for f in F2:
    for i in range(len(f)):
        a_,b_=f[i],f[(i+1)%len(f)]
        if cnt[tuple(sorted((a_,b_)))]==1 and cr[a_]<0.3 and cr[b_]<0.3: FF.append((b_,a_,a_+N,b_+N))
bpy.data.objects.remove(shell)
shell=make('shell',np.concatenate([q,inner]),FF)
allc=np.concatenate([c,np.tile(rgb('#1a120d'),(N,1))])
paint(shell,allc[np.unique(np.concatenate([np.asarray(f) for f in FF]))])
shell.data.materials.append(paint_material(0.92))
sc_outer=None
# what is inside: the back of the shell, dark, and roots that have grown up it
def tube(path,r,seg=6):
    path=np.array(path); t=np.gradient(path,axis=0); t/=np.linalg.norm(t,axis=1)[:,None]
    a=np.cross(t,[0.3,0.2,1]); a/=np.linalg.norm(a,axis=1)[:,None]; b=np.cross(t,a)
    P=np.concatenate([path[i]+r[i]*(np.cos(2*np.pi*k/seg)*a[i]+np.sin(2*np.pi*k/seg)*b[i])[None] for i in range(len(path)) for k in range(seg)])
    Q=[(i*seg+k,i*seg+(k+1)%seg,(i+1)*seg+(k+1)%seg,(i+1)*seg+k) for i in range(len(path)-1) for k in range(seg)]
    return P,Q,np.zeros((len(P),2))
roots=[]
for i in range(15):
    a=rng.uniform(-0.045,0.012); zz=rng.uniform(0.02,0.085); s=rng.uniform(0,6)
    ys=np.linspace(1.36,rng.uniform(1.53,1.60),16); tt=np.linspace(0,1,16)
    path=np.stack([a*(0.3+tt)-0.012*tt+0.010*np.sin(7*tt+s),ys,zz*(0.35+0.75*tt)+0.009*np.cos(6*tt+s)],1)
    roots.append(tube(path,0.0034*(1-0.8*tt)*rng.uniform(0.7,1.5)+0.0006))
ro=hair_object('roots',roots,lambda i,uv,pp:np.tile(rgb(['#5a3f2a','#3f2c1f','#74543a'][i%3]),(len(pp),1))); ro.data.materials.append(paint_material())
lin=make('lining',p*1.0,[f for f in faces]); lq=points(lin); ln=normals(lin); set_points(lin,lq-ln*0.02)
bpy.data.objects.remove(lin)
# lank hair: thin wet locks, missing where the shell broke
sc=Scalp(shell); locks=[]
def hroot(phi,th):
    d=np.array([np.sin(phi)*np.sin(th),np.cos(th),np.cos(phi)*np.sin(th)]); h=sc.t.ray_cast(Vector(np.array([0,1.565,0.02])+d*0.4),Vector(-d))[0]; return np.array(h)
def fall(q,n,t):
    f=q-np.array([0.004,1.70,0.0]); f/=np.linalg.norm(f); return f*(1-t)+np.array([0,-0.6-1.4*t,0])
for th0,num,lo,L in ((0.2,12,0,0.2),(0.45,17,14,0.2),(0.85,22,34,0.17),(1.25,24,60,0.13)):
    for i in range(num):
        ph=np.radians(lo+(360-2*lo)*(i+rng.uniform(-.3,.3))/(num-1))
        r0=hroot(ph,th0+rng.normal(0,.08))
        if r0[2]>0.045 and r0[0]>-0.03 and r0[0]<0.055: continue
        if r0[0]<-0.03 and r0[2]>0.0 and rng.random()<.8: continue
        locks.append(comb(sc,r0,fall,L*rng.uniform(.6,1.25),lambda t,a=rng.uniform(.0,.004):a*t,0.0085*rng.uniform(.6,1.3),0.0016,steps=12,curl=rng.normal(0,.15),tip=0.05,droop=0.35))
hh=hair_object('hair',locks,lambda i,uv,pp:blend(np.tile(rgb('#17120f'),(len(pp),1)),rgb('#4a4136'),0.55*gauss(uv[:,0]-.5,.2)*(i%3)/2)); hh.data.materials.append(paint_material())
# the eye that is left: clouded, looking at you
b=eyeball('ball',eyes[0][0]-np.array([0,0,0.001]),eyes[0][1]*0.985,gaze=(-0.12,0.05,1),iris='#93a58f',white='#b9b39c',iris_size=0.42); b.data.materials.append(paint_material(0.92))
turnaround(R+'hollowed_face.png',[-0.005,1.51,0.03],0.72,yaws=(0,-35,35,90),size=(560,700),samples=20,bg=(0.09,0.11,0.10))
turnaround(R+'hollowed_torch.png',[-0.005,1.51,0.03],0.72,yaws=(0,-35),size=(560,700),samples=20,mood='torch',bg=(0.012,0.02,0.03))
