# SPDX-License-Identifier: AGPL-3.0-or-later
"""Smooth displacement from non-control correspondences and measured ground contacts."""
from measure_train import *
from scipy.ndimage import gaussian_filter1d
def clamp(x): return np.clip(x,0,1)
def smooth(x):
    a=clamp(x);return a*a*(3-2*a)
def frame(x):
    d,k=nearest(x[:,[0,2]])
    n=(x[:,[0,2]]-c[k][:,[0,2]])/np.maximum(d[:,None],.01)
    return d,k,n
class Field:
    def __init__(self):
        x,layer,d,w,y,h,e,s=observations()
        # Distant extrapolations and almost parallel correspondences receive little weight.
        support=smooth((s-.025)/.066)*smooth((.305-abs(e))/.16)*smooth((d-1.10)/.52)
        lateral=layer==3
        support*=np.where(e<0,.24*smooth((.11+e)/.095),1.+1.45*smooth((e-.038)/.079))
        support*=np.where(lateral,1.,smooth((1.3-abs(h))/.65))
        support*=np.isin(layer,[1,3])
        # Do not pull a background wall forward into the free space in front of it.
        width=np.clip(w,-.08,.72)*np.where(lateral,1.,0.)
        vertical=np.clip(y,-.215,.065)*np.where(lateral,1.,1.)
        self.scale=np.array([1.,1.62,1.])
        take=support>.005
        self.tree=cKDTree(x[take]*self.scale)
        self.val=np.c_[support,width,vertical,lateral][take]
    def offset(self,x,wall):
        # Compact support with a zero at the outer boundary, for a continuous join.
        d,j=self.tree.query(x*self.scale,k=24,distance_upper_bound=1.14,workers=2)
        obs=self.val[np.minimum(j,len(self.val)-1)]
        w=clamp(1-(d/1.14)**2)**3*obs[:,:,0]
        if wall:
            w*=.3+.7*obs[:,:,3]
        else:
            w*=1-.56*obs[:,:,3]
        den=w.sum(1)
        return (w[:,:,None]*obs[:,:,1:3]).sum(1)/(den[:,None]+.75)
    def warp(self,x):
        d,k,n=frame(x)
        delta=self.offset(x,True)
        x[:,[0,2]]+=n*delta[:,0,None]*.86
        x[:,1]+=delta[:,1]*1.17
def sides(fit):
    faces=[]
    for j in range(20):
        data=np.load(f'work/ext{j}.npz')
        x=data['v'];mat=data['kind']
        fit.warp(x)
        d,k,n=frame(x)
        h=x[:,1]-pavement[k]
        ok=np.isin(mat,[1,2,3,4,8,9])&(d<13)&(h>-.5)&(h<5)
        faces.append(np.c_[x[ok],n[ok],h[ok],data['color'][ok],mat[ok]])
        np.save(f'work/warped{j}.npy',x)
    return np.vstack(faces)
def adjust():
    from scipy.sparse import coo_matrix
    fit=Field()
    side=sides(fit)
    mesh=np.load('work/refined.npz')
    ground=np.load('work/ground.npz')
    v=ground['v'];tone=ground['tone'];flags=ground['flags']
    old=v[:,1].copy()
    f=mesh['f']
    ids=np.unique(f)
    # A measured foot and crest per horizontal cell. Project both onto the bank
    # behind the face and match the approach to the lowest visible contour.
    q=np.floor(side[:,[0,2]]/.24).astype(int)
    key=q[:,0]*100000+q[:,1]
    _,first,inv,count=np.unique(key,return_index=True,return_inverse=True,return_counts=True)
    lo=np.full(len(first),1000.);hi=-lo
    np.minimum.at(lo,inv,side[:,1]);np.maximum.at(hi,inv,side[:,1])
    mean=lambda a: np.bincount(inv,weights=a)/count
    xz=np.c_[mean(side[:,0]),mean(side[:,2])]
    normal=np.c_[mean(side[:,3]),mean(side[:,4])]
    p=mean(side[:,1]-side[:,5])
    col=np.c_[*[mean(side[:,k]) for k in (6,7,8)]]
    stem=(lo-p<.88)&(hi-p>.14)&(count>=3)
    foot=cKDTree(xz[stem])
    xz=xz[stem];normal=normal[stem];p=p[stem]
    lo=lo[stem];hi=hi[stem];col=col[stem]
    # The height on the hidden side is conditioned on the original slope.
    # This avoids extending walls over valleys or creating a bank under a bridge.
    adj=np.zeros(len(v));smoothable=np.zeros(len(v))
    shade=tone.astype(float)
    for start in range(0,len(ids),30000):
        ix=ids[start:start+30000]
        x=v[ix];d,i,n=frame(x)
        can=(d>1.1)&(d<13)&(x[:,6]<0)&(x[:,5]<50)&(abs(x[:,1]-pavement[i])<6.2)
        ix=ix[can];x=x[can];i=i[can];d=d[can]
        if not len(x):continue
        rel=x[:,1]-pavement[i]
        safe=smooth((d-1.12)/.65)*smooth((13-d)/1.3)
        delta=fit.offset(x[:,:3],False)[:,1]*safe
        uv=x[:,[0,2]]
        r,j=foot.query(uv,k=12,distance_upper_bound=2.15,workers=2)
        j=np.minimum(j,len(xz)-1)
        a=((uv[:,None]-xz[j])*normal[j]).sum(2)
        tang=np.maximum(0,r*r-a*a)
        weights=np.exp(-tang/.42-(a/1.25)**2)
        def avg(value): return (weights*value).sum(1)/np.maximum(.00001,weights.sum(1))
        conf=smooth(weights.sum(1)/3.2)*safe
        cross=avg(a);bottom=avg(lo[j]-p[j]);height=avg(hi[j]-p[j])
        face=avg(smooth((hi[j]-lo[j]-.12)/.40))
        # Before the wall, flatten isolated bumps to the local visible foot.
        front=smooth((.30-cross)/.42)*conf
        base=np.clip(bottom-.02,-.26,.14)
        change=np.clip(base-rel-delta,-1.4,.15)
        delta+=front*change*np.where(flags[ix,0],.08,.44)*smooth((1.28-abs(rel))/.85)
        # Rejoin the uphill bank directly behind a vertical face. Follow its colour
        # through the transition instead of showing the fallback material in gaps.
        rise=smooth((rel-.16)/.84)
        back=smooth((cross-.07)/.45)*smooth((1.85-cross)/.85)*conf*rise
        crest=np.maximum(rel, height-.09)
        delta+=np.clip(crest-rel-delta,-.26,1.6)*back*face
        color=np.stack([avg(col[j,k]) for k in range(3)],axis=1)
        blend=conf*smooth((cross+.19)/.66)*np.where(flags[ix,0],.06,.79)
        blend*=np.where(flags[ix,2],.42,1.)
        shade[ix]+=blend[:,None]*(color*1.04+6-shade[ix])
        adj[ix]=delta
        smoothable[ix]=safe*smooth((d-1.6)/1.25)*conf*smooth((2-abs(rel))/1.4)
    # Shared edges are modified together. Smooth only where the old surface
    # had a material/height transition, protecting the wheel track.
    base=v[:,1]+adj
    pairs=np.column_stack([f.ravel(),f[:,[1,2,0]].ravel()])
    a,b=pairs.T
    weights=1/np.maximum(.10,np.linalg.norm(v[a,:3]-v[b,:3],axis=1))
    M=coo_matrix((weights,(a,b)),shape=(len(v),len(v))).tocsr()
    M=M+M.T
    den=np.maximum(.01,np.asarray(M.sum(axis=1)).ravel())
    h=base.copy()
    for _ in range(2):
        h+=smoothable*.54*np.clip(M@h/den-h,-.19,.19)
    v[:,1]=h
    print('terrain abs change',np.percentile(abs(h-old)[ids],[50,90,95,99,100]),flush=True)
    np.savez('work/new.npz',v=v,tone=shade.clip(0,255).astype('u1'),flags=flags)
if __name__=='__main__':adjust()
