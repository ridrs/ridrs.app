# SPDX-License-Identifier: AGPL-3.0-or-later
"""Find the surfaces responsible for the first and expected hits in the two-view test."""
from audit import *
from collections import Counter
import ctypes as ct
def probe():
    vv=[];ff=[];n=0;layers=[]
    for i,k in enumerate(json.load(open('work/bake.json'))['layers']):
        if k['kind']=='horizon': continue
        v,f=part(Path('parts')/f'part{i}.bin',True)
        layers.extend([k['kind']]*len(f))
        ff.append(f+n);vv.append(v);n+=len(v)
    v,f=np.vstack(vv),np.vstack(ff)
    tree=cKDTree(v[f].mean(1))
    first=Counter();both=Counter();details=[]
    for j in range(20):
        d=np.load(A/f'work/audit{j}.npz')
        e=np.load(f'work/audit{j}.npz')
        h=e['hits'][:2];D=d['distance'][:2]
        flags=(h[:,:,0]<D-np.maximum(.5,.1*D))&np.any(abs(h[:,:,1:]/D[:,:,None]-1)<.1,axis=2)
        sel=e['near']&flags.all(0)
        if not sel.any():continue
        times=np.r_[d['t0'][sel],d['t1'][sel]]
        o=c[cKDTree(t[:,None]).query(times[:,None])[1]].astype('f')
        dr=np.tile(d['xyz'][sel],(2,1))-o
        dist=np.linalg.norm(dr,axis=1)
        r=np.ascontiguousarray(dr/dist[:,None],'f')
        for k in np.unique(times//2):
            u=np.where(times//2==k)[0]
            p=o[u].mean(0)
            rows=np.array(tree.query_ball_point(p,40+np.linalg.norm(o[u]-p,axis=1).max()))
            ids,idx=np.unique(f[rows],return_inverse=True)
            xyz=v[ids];g=idx.reshape(-1,3).astype('i')
            a=np.full((len(u),8),np.nan,'f')
            hits=np.full(a.shape,-1,'i')
            ptr=lambda x:ct.c_void_p(x.ctypes.data)
            org=o[u];direction=r[u]
            assert lib.cast(len(g),ptr(g),ptr(xyz),len(u),ptr(org),ptr(direction),ptr(a),ptr(hits))==0
            for b,q in enumerate(u):
                ok=np.flatnonzero(abs(a[b]/dist[q]-1)<.1)
                if len(ok)==0 or hits[b,0]<0:continue
                kind=layers[rows[hits[b,0]]];behind=layers[rows[hits[b,ok[0]]]]
                first[kind]+=1;both[(kind,behind)]+=1
                details.append([round(times[q],3),kind,behind,round(float(a[b,0]),3),round(float(dist[q]),3)])
    print(first,both)
    import csv
    with open('export/widersprueche.csv','w') as fout:
        out=csv.writer(fout);out.writerow(['video_s','first','behind','distance_m','expected_m'])
        out.writerows(details)
if __name__=='__main__':probe()
