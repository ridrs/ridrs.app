# SPDX-License-Identifier: AGPL-3.0-or-later
"""Measure occlusion and coverage in actual camera rays. Never use held-out pixels to construct a mesh."""
from source import *
import sys,os,ctypes as ct,cv2
from scipy.spatial.transform import Rotation
lib=ct.CDLL(str(A/'work/render.dylib'));lib.draw.restype=None
cv2.setNumThreads(1)
def render(x,f,p):
    xyz=np.ascontiguousarray((x-p['c']).astype('f')@p['r'].T.astype('f'))
    xyz[:,:2]*=np.array([378.095232,381.171462],'f')/np.maximum(xyz[:,2:],.01)
    xyz[:,:2]+=[320,180]
    z=np.full((360,640),np.inf,'f')
    assert f.dtype==np.int32 and f.flags.c_contiguous
    lib.draw(len(f),ct.c_void_p(f.ctypes.data),ct.c_void_p(xyz.ctypes.data),ct.c_void_p(z.ctypes.data))
    return z
def part(file,new):
    a=np.fromfile(file,'<u4',4)
    n,m=map(int,a[1:3])
    return np.fromfile(file,'<f4',3*n,offset=16).reshape(-1,3),np.fromfile(file,'<i4',3*m,offset=16+n*(28 if new else 16)).reshape(-1,3)
def filter_mesh(x,f):
    # The control rays end at 25 m depth. Include a safety margin for the image corners.
    class Mesh:
        def __init__(self):
            self.tree=cKDTree(x[f].mean(1)[:,[0,2]])
        def draw(self,p):
            rows=self.tree.query_ball_point(p['c'][[0,2]],46)
            g=f[rows]
            used,ix=np.unique(g,return_inverse=True)
            return render(x[used],ix.reshape(-1,3).astype('i'),p)
    return Mesh()
def measure():
    vv=[];ff=[];n=0
    for i,k in enumerate(json.load(open('work/bake.json'))['layers']):
        if k['kind']=='horizon':continue
        v,f=part(Path(f'parts/part{i}.bin'),True)
        ff.append(f+n);vv.append(v);n+=len(v)
    merged=filter_mesh(np.vstack(vv),np.vstack(ff))
    del ff,vv
    old=filter_mesh(read('v',3),read('f',3,'i'))
    poses=np.array(manifest['track']['frames'])
    results=[]
    for j in range(20):
        x,f=part(A/f'run/part{j}.bin',False)
        cache={}
        for q in json.load(open(A/f'work/shots{j}.json')):
            u=q['t']
            if not q['hold'] or not 29+15*j<=u<44+15*j:continue
            k=round((u-29)*4)
            ts,file,sub=frames[k]
            assert abs(u-ts)<.0006
            if file not in cache:cache[file]=np.load(file)['masks']
            mask=cv2.resize(cache[file][sub],(640,360),interpolation=cv2.INTER_NEAREST)
            d=np.load(A/f'work/moge/f{k+1:04d}.npz')
            depth=(d['points'][:,:,2] if 'points' in d else d['z']).astype('f')*q['scale']
            valid=d['mask']&np.isfinite(depth)&(depth>=2)&(depth<=25)&(cv2.dilate((mask>=10).astype('u1'),np.ones((5,5),'u1'))==0)
            pose=poses[np.argmin(abs(poses[:,0]-u))]
            p=dict(c=pose[2:5],r=Rotation.from_quat(pose[5:9]).as_matrix())
            row=dict(time=u)
            for name,pred in [('base',old.draw(p)),('tsdf',render(x,f,p)),('joined',merged.draw(p))]:
                stats={}
                for kind,subset in [('road',mask==0),('edge',np.isin(mask,[1,2,3,4,9])),('wall',mask==3)]:
                    m=valid&subset;target=depth[m];y=pred[m]
                    stats[kind]=[len(y),int(np.isfinite(y).sum()),int(np.sum(abs(y-target)<.1*target)),int(np.sum(y<target-np.maximum(.5,.10*target)))]
                row[name]=stats
            results.append(row)
        print(j,len(results),flush=True)
    assert len(results)==171
    Path('work/metrics.json').write_text(json.dumps(results))
    for k in ['road','edge','wall']:
        for name in ['base','tsdf','joined']:
            v=np.sum([r[name][k] for r in results],axis=0)
            print(k,name,v,np.round(100*v[1:]/v[0],2))
if __name__=='__main__':measure()
