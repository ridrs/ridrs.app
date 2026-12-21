# SPDX-License-Identifier: AGPL-3.0-or-later
"""Cross-section test of the actual packed side geometry in both revisions."""
from audit import *
from curtain import axis,s,station
def check(folder,line,subset=None):
    vv=[];ff=[];n=0
    for i,k in enumerate(json.load(open(folder/'work/bake.json'))['layers']):
        if k['kind'] not in ('edge','parapet'):continue
        v,f=part(folder/'parts'/f'part{i}.bin',True)
        if subset is not None and i in subset:f=f[subset[i]]
        ff.append(f+n);vv.append(v);n+=len(v)
    v,f=np.vstack(vv),np.vstack(ff)
    tree=cKDTree(v[f].mean(1))
    # Start on the ridden line. Look outwards normal to the road at three heights.
    o=np.column_stack([line[:,0],line[:,4],line[:,1]])
    r=np.column_stack([line[:,2],np.zeros(len(line)),line[:,3]])
    o-=line[:,7,None]*r
    ii=cKDTree(axis).query(o[:,[0,2]])[1]
    result=np.empty((len(line),3,8),'f')
    for b in np.unique(ii//130):
        pos=np.flatnonzero(ii//130==b)
        p=o[pos].mean(0)
        rows=tree.query_ball_point(p,20+np.linalg.norm(o[pos]-p,axis=1).max())
        ids,idx=np.unique(f[rows],return_inverse=True)
        origin=np.repeat(o[pos],3,axis=0)
        height=np.minimum(.62,line[pos,5]-line[pos,4]-.11)
        origin[:,1]+=np.c_[np.full(len(pos),.08),np.full(len(pos),.31),height].ravel()
        result[pos]=cast(v[ids],idx.reshape(-1,3).astype('i'),origin.astype('f'),np.repeat(r[pos],3,axis=0).astype('f')).reshape(-1,3,8)
    diff=result-line[:,7,None,None]
    inside=abs(diff)<np.maximum(1.65,line[:,6,None,None])
    near=np.where(inside,result,np.inf).min(2)
    last=np.where(inside,result,-np.inf).max(2)
    count=np.isfinite(near)
    spread=(last-near>.65)
    mult=(spread[:,1]&spread[:,2])
    gap=(count[:,1]&~count[:,0])
    print(folder,len(line),'covered',count.sum(0),'spread',spread.sum(0),'both',mult.sum(),'foot gaps',gap.sum())
    print('near curve',np.sum(mult&(abs(station(t)[ii]-165)<3)))
    return np.c_[station(t)[ii],line[:,:2],count,spread,gap]
if __name__=='__main__':
    line=np.load('work/walls.npy')
    old=check(Path('../fusion-f5'),line)
    new=check(Path('.'),line)
    np.savetxt('export/querschnitte.csv',np.c_[old,new[:,3:]],delimiter=',',fmt='%.4f',comments='',header='t,x,z,'+','.join(key+'_'+m for key in ['before','after'] for m in ['base','mid','high','split_base','split_mid','split_high','foot_gap']))
