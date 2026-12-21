# SPDX-License-Identifier: AGPL-3.0-or-later
"""Cross-check the installed geometry against the same two-view controls as Variant A."""
from source import *
from validate import part
import ctypes as ct
from scipy.spatial.transform import Rotation
lib=ct.CDLL(str(A/'work/rays.dylib'))
def cast(v,f,o,r):
    a=np.full((len(o),8),np.nan,'f')
    hits=np.full(a.shape,-1,'i')
    def ptr(x):
        assert x.flags.c_contiguous and x.dtype.itemsize==4
        return ct.c_void_p(x.ctypes.data)
    if lib.cast(len(f),ptr(f),ptr(v),len(o),ptr(o),ptr(r),ptr(a),ptr(hits)):
        raise ValueError('grid too large')
    return a
def read_world():
    vv=[];ff=[];n=0
    for i,k in enumerate(json.load(open('work/bake.json'))['layers']):
        if k['kind']=='horizon': continue
        v,f=part(Path('parts')/f'part{i}.bin',True)
        ff.append(f+n);vv.append(v);n+=len(v)
    return np.vstack(vv),np.vstack(ff)
def main():
    v,f=read_world()
    centre=v[f].mean(1)
    tree=cKDTree(centre)
    frames=np.array(manifest['track']['frames'])
    right=Rotation.from_quat(frames[:,5:9]).as_matrix()[:,0]
    def trace(i,o,r):
        result=np.empty((len(o),8),'f')
        for k in np.unique(along[i]//24):
            sel=np.flatnonzero(along[i]//24==k)
            p=o[sel].mean(0)
            rows=tree.query_ball_point(p,40+np.linalg.norm(o[sel]-p,axis=1).max())
            ids,idx=np.unique(f[rows],return_inverse=True)
            result[sel]=cast(v[ids],idx.reshape(-1,3).astype('i'),o[sel],r[sel])
        return result
    # Lift the ray origin to include any surface penetrating through the camera.
    o=(c+[0,3,0]).astype('f')
    h=trace(np.arange(len(t)),o,np.tile(np.array([0,-1,0],'f'),(len(t),1)))
    top=o[:,1]-h[:,0]
    ground=np.load('work/height.npy')
    diff=top-ground
    print('full comparison missing',np.isnan(top).sum(),'over 1cm',np.sum(abs(diff)>.01),
          'delta',np.nanpercentile(diff,[0,50,100]),'clearance',np.nanmin(c[:,1]-top),flush=True)
    print('multiple >12cm',np.isfinite(h[:,1]).sum(),'within 1m',np.sum(h[:,1]-h[:,0]<1))
    print('top outliers',t[abs(diff)>.01][:20],flush=True)
    np.savetxt('export/fahrhoehe.csv',np.c_[t,along,pavement,ground,ground-pavement,top],delimiter=',',
        fmt='%.5f',header='video_s,path_m,base_m,road_m,delta_m,first_surface_m',comments='')
    def numbers(hits,D):
        first=hits[:2,:,0]
        flags=(first<D-np.maximum(.5,.1*D))&np.any(abs(hits[:2,:,1:]/D[:,:,None]-1)<.1,axis=2)
        return [D.size,np.sum(np.isnan(first)),np.sum(abs(first/D-1)<.1),flags.sum(),flags.all(0).sum()]
    totals=[];low=[]
    for j in range(20):
        d=np.load(A/f'work/audit{j}.npz')
        i,k=[cKDTree(t[:,None]).query(d[key][:,None])[1] for key in ['t0','t1']]
        o=np.array([c[i],c[k],c[i]-1.5*right[i],c[i]+1.5*right[i]]).reshape(-1,3).astype('f')
        dr=np.tile(d['xyz'],(4,1))-o
        dist=np.linalg.norm(dr,axis=1)
        assert np.max(abs(dist-d['distance'].ravel()))<.001
        r=np.ascontiguousarray(dr/dist[:,None],'f')
        fused=trace(np.hstack((i,k,i,i)),o,r).reshape(4,len(i),8)
        D=d['distance'][:2]
        def side(h,raw):
            y=h[2:,:,0]
            return [np.isfinite(raw).sum(),np.sum(abs(y/raw-1)<.10),np.sum(np.isfinite(raw)&np.isnan(y))]
        dist,idx=nearest(d['xyz'][:,[0,2]])
        delta=d['xyz'][:,1]-pavement[idx]
        near=(dist<=10)&(delta>=-.50)&(delta<=2.0)
        for mask,acc in [(np.ones(len(i),bool),totals),(near,low)]:
            stats=[numbers(row[:,mask],D[:,mask])+side(row[:,mask],d['raw'][2:,mask,0]) for row in [d['world'],fused]]
            acc.append(stats)
        print(j,np.asarray(low[-1]).tolist(),flush=True)
        np.savez(f'work/audit{j}.npz',hits=fused,near=near)
    print(np.sum(totals,axis=0))
    print("0–10 m, -0.5–2 m",np.sum(low,axis=0))
    Path("work/control-low.json").write_text(json.dumps(np.array(low).tolist()))
    Path('work/audit.json').write_text(json.dumps(np.array(totals).tolist()))
if __name__=='__main__':main()
