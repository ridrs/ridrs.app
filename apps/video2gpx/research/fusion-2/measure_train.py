# SPDX-License-Identifier: AGPL-3.0-or-later
from source import *
def observations(recast=False):
    d=np.load('work/train-updated.npz' if recast else 'work/train-vis.npz')
    o,dr,z=d['o'],d['dr'],d['z'][:,0]
    dist=np.linalg.norm(dr,axis=1)
    first=o+dr*(np.nan_to_num(z)/dist)[:,None]
    target=o+dr
    half=abs(dist-z)/dist
    use=(z>1.5)&(z<28)&(dist<29)&(half<.35)
    layer=d['layer'][:,0]
    ff=first[use];gg=target[use]
    part=layer[use]
    lateral,i=nearest(ff[:,[0,2]])
    n=ff[:,[0,2]]-c[i][:,[0,2]]
    n/=np.maximum(.15,lateral[:,None])
    shift=np.sum((gg[:,[0,2]]-ff[:,[0,2]])*n,axis=1)
    up=gg[:,1]-ff[:,1]+(pavement[i]-pavement[nearest(gg[:,[0,2]])[1]])
    return ff,part,lateral,shift,up,ff[:,1]-pavement[i],(dist[use]-z[use])/dist[use],np.repeat(np.load('work/train.npy')[:,5],2)[use]
if __name__=='__main__':
    ff,part,d,shift,up,h,frac,sine=observations()
    for tag in [1,3]:
        for sel in [(part==tag),(part==tag)&(frac>.1),(part==tag)&(frac<-.1)]:
            print(tag,sel.sum(),np.percentile(np.c_[d,shift,up,h,frac,sine][sel],[10,50,90],axis=0).round(2))
