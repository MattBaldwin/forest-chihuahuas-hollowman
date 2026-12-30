import json,sys,os
from PIL import Image
import numpy as np
d=sys.argv[1]
for name in ['up','side']:
    g=json.load(open(f'{d}/{name}.json'))
    fs=sorted(os.listdir(f'{d}/{name}'))
    ims=[np.asarray(Image.open(f'{d}/{name}/{f}').convert('L'),dtype=np.float32) for f in fs]
    def patch(c,rad):
        x,y=int(c['x']),int(c['y']); r=max(2,int(rad))
        return [im[max(0,y-r):y+r+1,max(0,x-r):x+r+1].mean() for im in ims]
    def sw(v): v=np.array(v); return 100*(v.max()-v.min())/max(v.mean(),1)
    out=[]
    for i,l in enumerate(g['lights']):
        out.append(f"L{i} {sw(patch(l,l['w']*0.15)):.1f}%")
    print(name,len(ims),'frames |',' '.join(out))
    st=[sw(patch(s,max(2,s['w']*0.6))) for s in g['stars']]
    print('  stars',len(st),' '.join(f'{v:.0f}%' for v in st))
    a=np.stack(ims); rng=a.max(0)-a.min(0)
    print(f'  pixels changing >8 levels: {100*(rng>8).mean():.1f}% of the screen; >20: {100*(rng>20).mean():.2f}%')
    if g['mist']:
        m=g['mist']; H,W=ims[0].shape
        y0=max(0,int(m['y']+m['h']*0.3)); y1=min(H,int(m['y']+m['h']*0.7))
        cols=[im[y0:y1,:].mean(0) for im in ims]
        # how far the mist's column profile moves: best shift between first and each frame
        base=cols[0]-cols[0].mean(); best=0
        for c in cols[::max(1,len(cols)//40)]:
            c=c-c.mean(); sh=max(range(-40,41),key=lambda s:np.dot(np.roll(c,s),base)); best=max(best,abs(sh))
        print(f'  mist band rows {y0}-{y1}: brightness swing {sw([c.mean() for c in cols]):.1f}%, travel up to {best}px')
