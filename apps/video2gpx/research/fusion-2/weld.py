# SPDX-License-Identifier: AGPL-3.0-or-later
from source import *
def sew(v,f,verbose=True):
    # A material seam often has two distinct vertex indices sharing one point
    # in the base terrain. Keep the two sets of attributes but unify heights.
    base=np.load('work/refined.npz')['v']
    ids=np.unique(f)
    d,idx=nearest(base[ids][:,[0,2]])
    ids=ids[(d<14)&(base[ids,6]<0)&(abs(base[ids,1]-pavement[idx])<6.)]
    p=base[ids]
    key=np.rint((p[:,:3].astype(float)-p[:,:3].min(0))*1000).astype('int64')
    code=(key[:,0]*1000000+key[:,1])*4000000+key[:,2]
    _,first,inv,count=np.unique(code,return_index=True,return_inverse=True,return_counts=True)
    lo=np.full(len(first),1000.);hi=-lo
    np.minimum.at(lo,inv,v[ids,1]);np.maximum.at(hi,inv,v[ids,1])
    spread=hi-lo
    basic=(count>1)
    if verbose:print('duplicated',basic.sum(),'gap >2mm',np.sum(spread>.002),'size',np.percentile(spread[basic],[50,95,99,100]))
    sel=basic[inv]
    wt=np.where(p[:,5]<.01,3.,1.)
    y=np.bincount(inv,weights=wt*v[ids,1])/np.bincount(inv,weights=wt)
    v[ids[sel],1]=y[inv[sel]]
    if verbose:
        nodes=np.arange(len(v));nodes[ids]=ids[first[inv]]
        g=nodes[f]
        edges=np.sort(np.vstack([g[:,[0,1]],g[:,[1,2]],g[:,[2,0]]]),1)
        _,ix,n=np.unique(edges[:,0]*len(v)+edges[:,1],return_index=True,return_counts=True)
        border=edges[ix[n==1]]
        xyz=v[border,:3].mean(1)
        d,i=nearest(xyz[:,[0,2]])
        k=(d<9)&(abs(xyz[:,1]-pavement[i])<1.5)
        print('open',len(border),k.sum(),'m',np.linalg.norm(v[border[k,0],:3]-v[border[k,1],:3],axis=1).sum())
        print('sample',np.c_[t[i],d,xyz[:,1]-pavement[i]][k&(t[i]>54)&(t[i]<57)][:8])
if __name__=='__main__':
    sew(np.load('work/new.npz')['v'],np.load('work/refined.npz')['f'])

def constraints(v,f):
    base=np.load('work/refined.npz')['v']
    edges=np.sort(np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1)
    _,ix,n=np.unique(edges[:,0].astype('int64')*len(v)+edges[:,1],return_index=True,return_counts=True)
    b=edges[ix[n==1]]
    xyz=base[b,:3].mean(1)
    d,i=nearest(xyz[:,[0,2]])
    use=(d<11.75)&(d>1.08)&(abs(xyz[:,1]-pavement[i])<3.)&(base[b,6]<0).all(1)&(base[b,5]<50).all(1)
    b=b[use]
    # At a T junction, find the corresponding point on the longer edge in the
    # original geometry. A separate deck, curb or overhang must keep its height.
    ids=np.unique(b)
    orig=base[ids,:3].astype(float)
    ref=base[b,:3].astype(float)
    mid=ref.mean(1)
    tree=cKDTree(mid[:,[0,2]])
    d,ii=tree.query(orig[:,[0,2]],k=14,distance_upper_bound=.23,workers=2)
    same=b[np.minimum(ii,len(b)-1)]
    good=np.isfinite(d)&(same!=ids[:,None,None]).all(2)
    i,j=np.where(good)
    aa,bb=same[i,j].T
    ray=base[bb,:3]-base[aa,:3]
    q=orig[i]-base[aa,:3]
    length=np.linalg.norm(ray[:,[0,2]],axis=1)
    t0=np.einsum('ij,ij->i',q[:,[0,2]],ray[:,[0,2]])/np.maximum(length**2,1.e-10)
    fraction=np.clip(t0,0,1)
    diff=q-ray*fraction[:,None]
    horizontal=np.linalg.norm(diff[:,[0,2]],axis=1)
    valid=(horizontal<.007)&(abs(diff[:,1])<.025)&(length>.02)
    a=aa[valid];z=bb[valid];u=ids[i[valid]];w=fraction[valid]
    return a,z,u,w

def contacts(v,f):
    base=np.load('work/refined.npz')['v']
    a,z,u,w=constraints(v,f)
    value=np.where(base[:,5]<.01,3.,1.)
    # Iteratively project pairs onto the common boundary. The material seam stays.
    for step in range(10):
        delta=(1-w)*v[a,1]+w*v[z,1]-v[u,1]
        if step==0:print('contact constraints',len(delta),np.percentile(abs(delta),[50,95,99,100]),'over 1cm',sum(abs(delta)>.01))
        move=delta/(1/value[u]+(1-w)**2/value[a]+w**2/value[z])
        idx,inv=np.unique(np.r_[u,a,z],return_inverse=True)
        adj=np.bincount(inv,weights=np.r_[move,-move*(1-w),-move*w])
        total=np.bincount(inv,weights=np.r_[np.ones(len(w)),1-w,w])
        v[idx,1]+=.93*adj/(np.maximum(.001,total)*value[idx])
    print('after',np.percentile(abs(delta),[50,95,99,100]),'over 1cm',sum(abs(delta)>.01))
