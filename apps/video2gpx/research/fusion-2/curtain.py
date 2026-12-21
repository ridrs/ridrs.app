# SPDX-License-Identifier: AGPL-3.0-or-later
from source import *
from scipy.ndimage import gaussian_filter1d
du=.25
s=np.arange(0,along[-1],du)
def station(a):
    return np.interp(s,along,a)
axis=gaussian_filter1d(np.c_[station(c[:,0]),station(c[:,2])],6,axis=0,mode='nearest')
h=gaussian_filter1d(station(np.load('work/height.npy')),3)
vel=np.gradient(axis,axis=0)
normal=np.c_[-vel[:,1],vel[:,0]]/np.linalg.norm(vel,axis=1)[:,None]
index=cKDTree(axis)
def local(v):
    _,k=index.query(v[:,[0,2]],workers=2)
    w=((v[:,[0,2]]-axis[k])*normal[k]).sum(1)
    return k,w,v[:,1]-h[k]
def points():
    all=[]
    for j in range(20):
        d=np.load(f'work/ext{j}.npz')
        v=np.load(f'work/warped{j}.npy')
        k,w,y=local(v)
        all.append(np.c_[k,w,y,d['kind'],d['color']])
    return np.vstack(all)
from scipy.ndimage import binary_closing,median_filter,label,maximum_filter1d
from scipy.sparse import diags
from scipy.sparse.linalg import spsolve
def solve(z,wt,lam):
    m=len(z)
    eye=np.ones(m)
    D=diags([eye,-2*eye,eye],[0,1,2],shape=(m-2,m)).tocsr()
    # Robust curvature penalty follows bends while suppressing jumps between sheets.
    value=z.copy()
    for _ in range(3):
        w=wt/(1+((value-z)/.44)**2)+.002
        value=spsolve(diags(w)+lam*(D.T@D),z*w)
    return value
class Walls:
    def __init__(self,bridge):
        data=points()
        self.table=np.zeros((2,len(s),10))
        train=np.load('work/train.npy')
        tk,tw,ty=local(train[:,:3])
        k,w,y,kind=data[:,:4].T
        self.items=[]
        self.ref=[]
        for sign in (-1,1):
            use=(kind==3)&(w*sign>1.3)&(w*sign<11.5)&(y>-.28)&(y<3.6)
            order=np.argsort(k[use])
            p=data[use][order]
            num=np.searchsorted(p[:,0],np.arange(len(s)+1))
            status=np.zeros(len(s))
            fit=np.full((len(s),10),np.nan)
            for i in np.flatnonzero(np.diff(num)>0):
                r=p[num[max(0,i-1)]:num[min(len(s),i+2)]]
                if len(r)<13:continue
                q=r[(r[:,2]>.03)&(r[:,2]<1.35)]
                if len(q)<12 or len(q)<.80*len(r):continue
                lo,top=np.percentile(q[:,2],[8,96])
                if top-lo<.25 or lo>.50 or top<.39 or top>1.23:continue
                dist=q[:,1]*sign
                width=np.median(dist)
                mid=np.abs(dist-width)<.53
                if mid.sum()<5:continue
                r=q[mid]
                top=np.percentile(r[:,2],96)
                status[i]=min(1,len(r)/26)
                fit[i]=[width,top,lo,np.ptp(dist),*np.median(r[:,4:],0),*np.median(r[r[:,2]>=top-.16,4:],0)]
            mask=binary_closing(status>0,np.ones(10,bool))
            for _,_,_,tree,_ in bridge.items:
                ok=np.flatnonzero(status>0)
                contact=axis[ok]+normal[ok]*sign*fit[ok,0,None]
                block=np.zeros(len(s),bool)
                block[ok[tree.query(contact)[0]<1.35]]=True
                mask[maximum_filter1d(block,5)]=False
            components,n=label(mask)
            total=0
            for b in range(1,n+1):
                ix=np.flatnonzero(components==b)
                valid=ix[status[ix]>0]
                if len(valid)<17 or len(valid)<.57*len(ix):continue
                ix=ix[(ix>=valid[0])&(ix<=valid[-1])]
                wt=status[ix]
                raw=np.stack([np.interp(ix,valid,c[valid]) for c in fit.T],1)
                # Multiple incompatible depths at one station destroy a simple median.
                # Follow the supported neighbours through these short intervals.
                stable=(raw[:,3]<2.25)&(raw[:,1]>.40)&(wt>0)
                if stable.sum()>=12:
                    near=cKDTree(ix[stable,None]).query(ix[:,None])[0]*du
                    fill=(~stable)&(near<9.)
                    for col in [1,4,5,6,7,8,9]:
                        raw[fill,col]=np.interp(ix[fill],ix[stable],raw[stable,col])
                width=solve(raw[:,0],wt,520.)
                # Use triangulated features independent of the test pairs as a
                # lower bound on the free space in front of this wall.
                top=solve(raw[:,1],wt,140.)
                cand=(tk>=ix[0])&(tk<=ix[-1])&(ty>-.14)&(ty<1.10)&(tw*sign>0)
                offset=tk[cand]-ix[0]
                res=tw[cand]*sign-width[offset]
                ok=(res>-.48)&(res<1.27)&(ty[cand]<top[offset]+.08)
                x=offset[ok];r=res[ok]
                votes=np.bincount(x,minlength=len(ix))
                weight=gaussian_filter1d(votes.astype(float),4.2)
                correction=gaussian_filter1d(np.bincount(x,weights=np.clip(r,-.12,.88),minlength=len(ix)),4.2)/(.32+weight)
                width+=correction*.97
                top=np.maximum(.39,top-np.maximum(correction,0)*.075)
                # Reject isolated excursions, anchor to the measurement on both sides.
                zoom=np.max(np.abs(np.diff(width)))
                if zoom>.24:width=solve(width,wt,3000.)
                # No sudden ledges on a continuous parapet.
                width=gaussian_filter1d(width,1.3,mode='nearest')
                contact=axis[ix]+normal[ix]*sign*width[:,None]
                contact=gaussian_filter1d(contact,1.15,axis=0,mode='nearest')
                top=h[ix]+top
                top=gaussian_filter1d(top,1.6)
                inner=contact+normal[ix]*sign*.032
                outer=inner+normal[ix]*sign*.215
                cap=inner-normal[ix]*sign*.026
                def row(xz,y):return np.c_[xz[:,0],y,xz[:,1]]
                low=h[ix]-.40
                rings=np.stack([row(inner,low),row(inner,h[ix]+.045),row(inner,top-.12),row(cap,top-.095),row(cap,top),row(outer,top),row(outer,low-.14)],1)
                body=gaussian_filter1d(raw[:,4:7],.85,axis=0)*.84+35
                upper=gaussian_filter1d(raw[:,7:],1.4,axis=0)*.80+49
                colors=np.stack([body*.68,body*.83,body,upper*.78,upper*.97,upper*1.07,body*.64],1)
                a=(7*np.arange(len(ix)-1)[:,None]+np.arange(6)).ravel()
                f=np.vstack((np.c_[a,a+7,a+1],np.c_[a+1,a+7,a+8])).astype('i')
                ends=np.array([[0,1,6],[1,2,6],[2,3,6],[3,4,6],[4,5,6]])
                f=np.vstack([f,ends,ends+7*(len(ix)-1)])
                self.items.append((rings.reshape(-1,3),colors.reshape(-1,3),f))
                self.ref.append(np.c_[contact,normal[ix]*sign,h[ix],top,np.minimum(raw[:,3]+.36,4.35),width])
                band=maximum_filter1d(np.minimum(raw[:,3]+.64,5.65),15)
                self.table[int(sign>0),ix,:8]=self.ref[-1]
                self.table[int(sign>0),ix,8]=band
                self.table[int(sign>0),ix,9]=1
                total+=(len(ix)-1)*du
            print('low walls',sign,round(total,1),len(self.ref))
        self.line=np.vstack(self.ref)
        self.tree=cKDTree(self.line[:,:2])
        np.save('work/walls.npy',self.line)
    def distance(self,x):
        k,w,y=local(x)
        p=self.table[(w>0).astype(int),k]
        return p,np.abs(w)-p[:,7],1-p[:,9]
    def retain(self,x,mat,segment):
        p,b,a=self.distance(x)
        masonry=np.isin(mat,[3,4,0,9,10,1])
        small=(x[:,1]<p[:,5]+.45)&(x[:,1]>p[:,4]-.57)
        # Compare in the same cross-section, also in a turn where the nearest
        # point on the fitted line may be several metres up the road.
        band=np.maximum(.74,p[:,8])
        substitute=(np.abs(b)<np.where(masonry,band,.43))&(a==0)&small
        # A low masonry support often carries a taller fence. Find these in
        # the source, before clipping. Seat its measured lower rim on the cap.
        k,w,y=local(x)
        row=k+len(s)*(w>0)
        dz=x[:,1]-p[:,5]
        fence=(mat==4)&(a==0)&(abs(b)<.68)
        def support(which):
            count=np.bincount(row[fence&which],minlength=2*len(s))
            return gaussian_filter1d(count.reshape(2,-1).astype(float),2,axis=1).ravel()[row]
        above=support((dz>.28)&(dz<1.6))
        below=support((dz>-.14)&(dz<.28))
        join=(above>2.5)&(below>1.)&(a==0)&(np.abs(b)<.67)&(dz>-.115)&(dz<.56)&np.isin(mat,[1,3,4,10])
        substitute[join]=False
        # Blend toward the wall centre only at the foot. The top stays put.
        ids=np.flatnonzero(join)
        blend=np.clip((.49-dz[ids])/.43,0,1)
        blend=blend**2*(3-2*blend)
        x[ids[:,None],[0,2]]+=p[ids,2:4]*((.14-b[ids])*blend)[:,None]
        np.savez(f'work/cap{segment}.npz',ids=ids,xyz=x[ids])
        print('fence',segment,len(ids),flush=True)
        return ~substitute
    def attach(self,v,rgb,ids):
        x=v[ids]
        p,b,a=self.distance(x)
        diff=x[:,1]-p[:,4]
        ok=(np.abs(b)<3.05)&(a<.60)&(b+p[:,7]>1.18)&(diff>-.85)&(diff<1.6)&(x[:,6]<0)&(x[:,5]<50)
        # Approach the inner face with a short, graded shoulder. Keep the original bed.
        ix=ids[ok]
        t=np.clip((1.71+np.minimum(p[ok,6]*.42,1.3)-np.abs(b[ok]+.38))/1.12,0,1)*np.clip((b[ok]+p[ok,7]-1.18)/.78,0,1)*np.clip((.6-a[ok])/.42,0,1)
        t=t*t*(3-2*t)
        v[ix,1]+=t*(np.clip(diff[ok],-.06,.085)-diff[ok])
        curb=np.exp(-((b[ok]+.17)/.14)**2)
        rgb[ix]=(rgb[ix]*(1-.27*t[:,None])+t[:,None]*np.array([.27*125,.27*120,.27*111])+curb[:,None]*14).clip(0,255)
