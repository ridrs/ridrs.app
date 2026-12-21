# SPDX-License-Identifier: AGPL-3.0-or-later
"""Fuse static class votes on the 5 cm mesh before constructing the ground."""
from source import *
import sys,ctypes as ct,cv2
cv2.setNumThreads(1)
lib=ct.CDLL('work/classify.dylib')
lib.vote.restype=None
def ptr(a):
    assert a.flags.c_contiguous
    return ct.c_void_p(a.ctypes.data)
def classify(j):
    with np.load(A/f'work/tsdf{j}-5.npz') as data:
        x,col,sam,f=[data[k] for k in ['x','col','sam','f']]
    # Simplify before reprojecting. Keep distinct height layers in each horizontal cell.
    q=np.floor((x-x.min(0))/.115).astype('i')
    key=(q[:,0]*(q[:,1].max()+1)+q[:,1]).astype('int64')*(q[:,2].max()+1)+q[:,2]
    inv=np.unique(key,return_inverse=True)[1].ravel()
    weight=np.bincount(inv)
    def mean(z):return np.stack([np.bincount(inv,v)/weight for v in z.T],1)
    v=mean(x).astype('f')
    cols=mean(col).round().astype('u1')
    g=inv[f].astype('i')
    a,b,d=g.T
    g=g[(a!=b)&(a!=d)&(b!=d)]
    lookup=np.zeros(256,'u1')
    for s,k in json.load(open(A/f'work/labels{j}.json')).items():
        lookup[int(s)]={'stone wall':3,'building':2,'tree':8,'road sign':7,'hedge':9}[k['name']]
    ids=np.zeros(len(v),'u1')
    np.maximum.at(ids,inv,lookup[sam])
    inputs=np.load(A/f'work/depth{j}.npz')
    z=inputs['z'].astype('f')
    cache={}
    masks=[];cams=[]
    from scipy.spatial.transform import Rotation
    original=np.array(manifest['track']['frames'])
    for u in inputs['t']:
        k=round((u-29)*4)
        ts,file,l=frames[k]
        assert abs(ts-u)<.0006 and k%7!=3
        if file not in cache:cache[file]=np.load(file)['masks']
        masks.append(cv2.resize(cache[file][l],(640,360),interpolation=cv2.INTER_NEAREST))
        pose=original[np.argmin(abs(original[:,0]-u))]
        assert abs(pose[0]-u)<.0006
        R=Rotation.from_quat(pose[5:9]).as_matrix()
        cams.append(np.c_[R,-R@pose[2:5]])
    M=np.array(masks,'u1');P=np.array(cams,'f')
    out=np.zeros((len(v),10),'u1')
    lib.vote(len(v),ptr(v),len(z),ptr(P),ptr(z),ptr(M),ptr(out))
    kind=out.argmax(1).astype('u1')
    kind[out.sum(1)==0]=10
    kind[(cols[:,4]>155)]=0
    kind[(kind!=0)&(ids>0)]=ids[(kind!=0)&(ids>0)]
    dist,ix=nearest(v[:,[0,2]],j)
    normal=np.cross(v[g[:,1]]-v[g[:,0]],v[g[:,2]]-v[g[:,0]])
    slope=np.abs(normal[:,1])/np.maximum(1e-10,np.linalg.norm(normal,axis=1))
    den=np.bincount(g.ravel(),minlength=len(v))
    up=np.bincount(g.ravel(),np.repeat(slope,3),minlength=len(v))/np.maximum(1,den)
    dy=v[:,1]-pavement[ix]
    # Signed relative to the path, not assumed to be the OSM road centre.
    valid=(dist<16)&(den>0)&(cols[:,3]>=2)&(out.sum(1)>=1)
    owned=(t[ix]>=29+15*j-.001)&(t[ix]<44+15*j)
    if j==0:owned|=ix==0
    if j==19:owned|=t[ix]>=329
    road=valid&(kind==0)&(up>.65)&(abs(dy)<.7)&(dist<10)
    ground=valid&(up>.56)&(kind!=0)&~np.isin(kind,[5,6,7,8,10])&(dy>-.85)&(dy<.85)
    sel=(road|ground)
    # Retain low bushes and rock. Exclude freestanding trees, poles and signs.
    vegetation=(kind==8)
    side=valid&~np.isin(kind,[0,5,6,7,10])&(dy>-.6)&(dy<6.0)&(dist>1.3)
    side &= (~vegetation|((ids!=8)&(dy<2.1))) & ((kind!=2)|(dy<3.6))
    side &= (dy>.14)|(up<.67)
    # Extend the observed components to their contact with the ground. Allow
    # low hedges and wall crowns one band beyond a coarse semantic contour.
    more=(dist>1.3)&(dist<16)&(dy>-.64)&(dy<6)&(cols[:,3]>=2)&~np.isin(kind,[5,6,7])
    more&=(ids!=8)&((kind!=2)|(dy<3.8))&((kind!=8)|(dy<2.8))
    more&=((dy>.135)|((dy>-.3)&(up<.78)))&((kind!=0)|(up<.66))
    side|=more&(out.sum(1)>0)&~np.isin(kind,[0,10])
    incident=np.bincount(g[(side[g].sum(1)>=1)].ravel(),minlength=len(v))
    side|=more&(incident>=2)
    triangles=g[(side[g].sum(1)>=2)&(owned[g].sum(1)>=2)]
    used,remap=np.unique(triangles,return_inverse=True)
    file=Path(f'work/ext{j}.npz')
    np.savez(file,
             v=v[used],color=cols[used,:3],kind=kind[used],dy=dy[used].astype('f'),g=remap.reshape(-1,3).astype('i'))
    print(j,len(v),'road',road.sum(),'verge',ground.sum(),'side',len(used),'classes',np.bincount(kind[used],minlength=11).tolist(),flush=True)
if __name__=='__main__':
    print('camera clearance baseline',np.percentile(c[:,1]-pavement,[0,1,50,99,100]))
    for j in map(int,sys.argv[1:]):classify(j)
