# SPDX-License-Identifier: AGPL-3.0-or-later
"""Fit masonry cross-sections where a mapped bridge has sustained wall evidence."""
from source import *
from scipy.ndimage import gaussian_filter1d
class Parapets:
    def __init__(self):
        d=json.load(open('work/road.json'))
        route=np.array(d['route']);m=np.array(d['road']);s=route[:,0]
        self.items=[]
        spans=np.flatnonzero(m[:,4]==1)
        if not len(spans):return
        for span in np.split(spans,np.flatnonzero(np.diff(spans)>1)+1):
            if len(span)<2:continue
            u=np.arange(s[span[0]],s[span[-1]]+.2,.35)
            station=lambda a:np.interp(u,s,a)
            path=np.c_[station(route[:,1]),station(route[:,2])]
            direction=np.gradient(path,axis=0);direction/=np.linalg.norm(direction,axis=1)[:,None]
            normal=np.c_[-direction[:,1],direction[:,0]]
            axis=path-normal*station(m[:,1])[:,None]
            asphalt=station(m[:,0])
            width=station(m[:,2])
            tree=cKDTree(axis)
            pts=[];rgb=[]
            for j in range(20):
                v=np.load(f'work/s{j}.npz')
                p=v['v']
                a=(np.linalg.norm(p[:,[0,2]]-axis[len(axis)//2],axis=1)<np.ptp(u)+12)&np.isin(v['kind'],[3,4])
                if a.any():pts.append(p[a]);rgb.append(v['color'][a])
            if not pts:continue
            p=np.vstack(pts);color=np.vstack(rgb)
            _,idx=tree.query(p[:,[0,2]])
            w=np.sum((p[:,[0,2]]-axis[idx])*normal[idx],axis=1)
            h=p[:,1]-asphalt[idx]
            for sign in (-1,1):
                measured=(abs(w*sign-width[idx])<1.6)&(h>.04)&(h<1.45)&(idx>0)&(idx<len(u)-1)
                samples=np.full((len(u),5),np.nan)
                for k in range(len(u)):
                    ok=measured&(abs(idx-k)<=2)
                    if ok.sum()<10 or np.ptp(h[ok])<.24:continue
                    samples[k]=[np.median(w[ok]*sign),np.percentile(h[ok],95),*np.median(color[ok],axis=0)]
                good=np.isfinite(samples[:,0])
                if good.mean()<.50:continue
                gap=cKDTree(u[good,None]).query(u[:,None])[0]
                fit=gaussian_filter1d(np.stack([np.interp(u,u[good],c[good]) for c in samples.T],1),3,axis=0)
                contact=axis+normal*sign*fit[:,0,None]
                bottom=asphalt-.1
                top=asphalt+fit[:,1]
                # Measured inner contour, inferred cap and outer return. The inner
                # shoulder overlaps the existing deck by a few centimetres only.
                ex=np.maximum(fit[:,0]-.05,0)
                face=axis+normal*sign*ex[:,None]
                outer=face+normal*sign*.31
                deck=axis+normal*sign*np.minimum(width-.08,ex-.015)[:,None]
                def row(xz,y):return np.c_[xz[:,0],y,xz[:,1]]
                rings=np.stack([row(deck,bottom-.08),row(face,bottom),row(face,top-.09),row(face,top),
                       row(outer,top),row(outer,bottom-.52),row(deck,bottom-.52)],1)
                shade=np.array([.78,.78,.92,1.22,1.14,.77,.71])
                tones=(fit[:,None,2:]*.78+np.array([44,39,35]))*shade[None,:,None]
                keep=(gap<3.0)
                k=np.flatnonzero(keep[1:]&keep[:-1])
                a=(7*k[:,None]+np.arange(6)).ravel()
                f=np.vstack((np.c_[a,a+7,a+1],np.c_[a+1,a+7,a+8])).astype('i')
                print('bridge',sign,'metres',len(k)*.35,'observed',good.mean(),'height',np.median(fit[:,1]))
                self.items.append((rings.reshape(-1,3),tones.reshape(-1,3),f,cKDTree(contact[keep]),asphalt[keep]))
    def retain(self,x):
        ok=np.ones(len(x),bool)
        for _,_,_,tree,h in self.items:
            d,i=tree.query(x[:,[0,2]],distance_upper_bound=1.03)
            j=np.flatnonzero(np.isfinite(d))
            ok[j]&=abs(x[j,1]-h[i[j]])>1.45
        return ok

    def attach(self,v,rgb,ids):
        for rings,_,_,_,_ in self.items:
            wall=rings.reshape(-1,7,3)
            center=wall[:,1][:,[0,2]]
            d,i=cKDTree(center).query(v[ids][:,[0,2]],distance_upper_bound=1.15,workers=2)
            sel=np.flatnonzero(np.isfinite(d))
            ix=ids[sel]
            level=wall[i[sel],1,1]+.10
            diff=v[ix,1]-level
            # Shape only the deck. Preserve lower terrain and recessed abutments.
            fac=np.clip((1.12-d[sel])/.65,0,1)*np.clip((.65-abs(diff))/.28,0,1)
            fac*=np.clip((nearest(v[ix][:,[0,2]])[0]-.85)/.46,0,1)
            v[ix,1]+=fac*(np.clip(diff,-.055,.035)-diff)
