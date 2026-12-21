# SPDX-License-Identifier: AGPL-3.0-or-later
"""Repeat the packed cross-sections on the masonry subset, using each source's semantic labels."""
from sections import *
from finish import Correct
from bridge import Parapets
from curtain import Walls
def labels(folder):
    old=folder.name=='fusion-f5'
    groups=json.load(open(folder/'work/bake.json'))
    sides=[(i,k) for i,k in enumerate(groups['layers']) if k['kind']=='edge']
    assert len(sides)==20
    # Match the very same TSDF vertices to the display mesh. Inferred closing
    # triangles receive the class of the edge they descend from.
    if not old:fit=Correct()
    output={}
    for j,(i,k) in enumerate(sides):
        d=np.load(folder/'work'/f'{"s" if old else "ext"}{j}.npz')
        v,f=part(folder/'parts'/f'part{i}.bin',True)
        x=d['v'] if old else np.load(f'work/warped{j}.npy')
        if not old:
            with np.load(f'work/cap{j}.npz') as changed:
                x[changed['ids']]=changed['xyz']
            fit.change(x,'edge')
        s=groups['segments'][j]
        err,ii=cKDTree(x).query(v[:s['points']],workers=2)
        assert err.max()<.0001
        wall=(d['kind'][ii]==3)
        mask=np.zeros(len(f),bool)
        mask[:s['observed']]=wall[f[:s['observed']]].sum(1)>=2
        e=f[s['observed']:s['observed']+s['skirts']//2,:2]
        mask[s['observed']:]=np.tile(wall[e].all(1),2)
        output[i]=mask
    return output
if __name__=='__main__':
    line=np.load('work/walls.npy')
    results=[]
    for folder in [Path('../fusion-f5'),Path('.')]:
        results.append(check(folder,line,labels(folder)))
    old,new=results
    np.savetxt('export/mauern.csv',np.c_[old,new[:,3:]],delimiter=',',fmt='%.4f',comments='',header='t,x,z,'+','.join(key+'_'+m for key in ['before','after'] for m in ['base','mid','high','split_base','split_mid','split_high','foot_gap']))
