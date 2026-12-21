# SPDX-License-Identifier: AGPL-3.0-or-later
"""Non-control correspondences with actual baseline. No held-out features."""
from source import *
from scipy.spatial.transform import Rotation
import os
P=Path(os.environ['FUSION_FRAMES'])
K=np.array(json.load(open(P/'index.json'))['K'])
tree=cKDTree(t[:,None])
def train():
    rows=[]
    for base in [P,A/'work/camera-tail']:
        for name in sorted(base.glob('*.npz')):
            d=np.load(name)
            a,b=d['t0'],d['t1']
            sta=(a>=29)&(b<=329)&(~d['control'])&(a>=(300 if base!=P else 29))
            pts=d['xyz'];q=[]
            for clock,key in [(a,'uv0'),(b,'uv1')]:
                gap,i=tree.query(clock[:,None])
                sta&=gap<.0005
                dr=pts-c[i]
                q.append(dr)
                R=Rotation.from_quat(np.array(manifest['track']['frames'])[i,5:9]).as_matrix()
                cam=np.einsum('ijk,ik->ij',R,dr)
                p=cam@K.T
                err=np.linalg.norm(p[:,:2]/np.maximum(p[:,2:],.001)-d[key],axis=1)
                sta&=(err<1.6)&(cam[:,2]>1.8)&(cam[:,2]<30)
            sine=np.linalg.norm(np.cross(*q),axis=1)/np.maximum(.001,np.linalg.norm(q[0],axis=1)*np.linalg.norm(q[1],axis=1))
            sta&=(sine>.032)
            rows.append(np.c_[pts,a,b,sine][sta])
    return np.vstack(rows)
def video():
    rows=[]
    for j in range(20):
        d=np.load(A/f'work/depth{j}.npz')
        r=np.load(A/f'work/tracks{j}.npy')
        r=r[(r[:,7]>.055)&(r[:,8]>=4)]
        _,first=np.unique(r[:,0],return_index=True)
        last=len(r)-1-np.unique(r[::-1,0],return_index=True)[1]
        ts=d['t'][r[:,1].astype(int)]
        a=ts[first]
        b=ts[last]
        rows.append(np.c_[r[first,4:7],a,b,r[first,7]][(a>=29+j*15)&(a<44+j*15)])
    return np.vstack(rows)
if __name__=='__main__':
    for name,p in [('train',train()),('tracks',video())]:
        d,i=nearest(p[:,[0,2]])
        dy=p[:,1]-pavement[i]
        p=p[(d<15)&(dy>-.8)&(dy<6)]
        print(name,len(p),np.percentile(p[:,4]-p[:,3],[0,10,50,100]))
        np.save('work/'+name+'.npy',p)
