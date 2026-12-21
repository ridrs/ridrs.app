# SPDX-License-Identifier: AGPL-3.0-or-later
"""Measure seam heights on the actual triangular surface of both previews."""
from weld import *
from validate import part

def heights(folder):
    # Reconstruct the vertex correspondence, checking every triangle index
    # and coordinate instead of guessing identities across material seams.
    layers=json.load(open(folder/'work/bake.json'))['layers']
    seq=iter([(i,k) for i,k in enumerate(layers) if k['kind'] in ('surface','terrain')])
    y=np.full(len(v),np.nan)
    def read_block(tris):
        ids,remap=np.unique(tris,return_inverse=True)
        if len(ids)>245000 or len(tris)>420000:
            mid=len(tris)//2
            read_block(tris[:mid]);read_block(tris[mid:])
            return
        i,meta=next(seq)
        xyz,faces=part(folder/f'parts/part{i}.bin',True)
        np.testing.assert_array_equal(xyz[:,[0,2]],v[ids][:,[0,2]])
        np.testing.assert_array_equal(faces.ravel(),remap.ravel())
        assert np.all(np.isnan(y[ids])|(y[ids]==xyz[:,1]))
        y[ids]=xyz[:,1]
    read_block(outer)
    read_block(inner)
    assert next(seq,None) is None
    diff=np.abs(y[u]-((1-w)*y[a]+w*y[b]))
    assert np.isfinite(diff).all()
    return diff

mesh=np.load('work/refined.npz')
v=mesh['v']
f=mesh['f']
a,b,u,w=constraints(v,f)
colour=np.load('work/ground.npz')['flags'][:,1][f].any(1)
outer=np.vstack((mesh['far'],f[~colour]))
inner=f[colour]
_,idx=nearest(v[inner[:,0]][:,[0,2]])
inner=inner[np.argsort(idx)]
old=heights(Path('../fusion-f5'));new=heights(Path('.'))
d,i=nearest(v[u][:,[0,2]])
rise=v[u,1]-pavement[i]
def stats(m):
    def row(x):return [int(np.sum(x[m]>.01)),int(np.sum(x[m]>.05)),float(np.max(x[m],initial=0))]
    return [int(m.sum()),*row(old),*row(new)]
rows=[]
for j in range(20):
    m=(np.clip(((t[i]-29)//15),0,19)==j)
    rows.append([j+1,*stats(m)])
for label,m in [('all',d>=0),('uphill',rise>.25),('downhill',rise<-.25),('level',abs(rise)<=.25)]:
    print(label,stats(m))
np.savetxt('export/anschluesse.csv',rows,delimiter=',',header='block,tests,before_1cm,before_5cm,before_max_m,after_1cm,after_5cm,after_max_m',comments='',fmt=['%d']*4+['%.5f','%d','%d','%.5f'])
