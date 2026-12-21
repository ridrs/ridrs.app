# SPDX-License-Identifier: AGPL-3.0-or-later
from previous_test import read_world as original_world
from audit import *
from rays import tree
def run(updated=False):
    v,f=read_world() if updated else original_world()
    centre=v[f].mean(1)
    ns=cKDTree(centre)
    item=json.load(open('work/bake.json' if updated else '../fusion-f5/work/bake.json'))['layers']
    layers=np.repeat([['terrain','surface','parapet','edge','horizon'].index(l['kind']) for l in item],[l['m'] for l in item])
    for key in ['train']:
        data=np.load('work/'+key+'.npy')
        indices=tree.query(data[:,3:5].reshape(-1,1))[1]
        o=c[indices].astype('f')
        dr=np.repeat(data[:,:3],2,axis=0)-o
        dist=np.linalg.norm(dr,axis=1)
        r=np.ascontiguousarray(dr/dist[:,None],'f')
        z=np.full((len(o),8),np.nan,'f');ids=np.full(z.shape,-1,'i')
        for k in np.unique(along[indices]//30):
            sel=np.flatnonzero(along[indices]//30==k)
            p=o[sel].mean(0)
            rows=np.array(ns.query_ball_point(p,39+np.linalg.norm(o[sel]-p,axis=1).max()))
            g=f[rows]
            a=np.full((len(sel),8),np.nan,'f')
            hits=np.full(a.shape,-1,'i')
            ptr=lambda x:ct.c_void_p(x.ctypes.data)
            org=o[sel];direction=r[sel]
            verts,ii=np.unique(g,return_inverse=True)
            xyz=v[verts];face=ii.reshape(-1,3).astype('i')
            assert lib.cast(len(g),ptr(face),ptr(xyz),len(org),ptr(org),ptr(direction),ptr(a),ptr(hits))==0
            z[sel]=a
            ids[sel]=np.where(hits>=0,rows[hits],-1)
        near=z[:,0]<dist-np.maximum(.5,dist*.10)
        pair=near.reshape(-1,2).all(1)
        print(key,near.sum(),pair.sum(),np.bincount(layers[ids[near,0]]))
        np.savez('work/'+key+('-updated.npz' if updated else '-vis.npz'),z=z,id=ids,layer=layers[ids],o=o,dr=dr.astype('f'))
if __name__=='__main__':run()
