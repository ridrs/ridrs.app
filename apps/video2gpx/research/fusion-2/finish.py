# SPDX-License-Identifier: AGPL-3.0-or-later
"""One shared corrective field for local depth contradictions after assembly."""
from fit import *
from curtain import local,axis
class Correct:
    def __init__(self):
        x,l,d,w,y,h,e,s=observations(True)
        near=(e>.035)&(e<.32)&(d>1.3)&(h<4.2)&(h>-.46)&(s>.033)
        w=np.clip(w,-.07,.52)
        y=np.clip(y,-.20,.04)
        self.scale=np.array([1,1.3,1])
        self.tree=cKDTree(x[near]*self.scale)
        self.adj=np.c_[w,y,l,e,s][near]
    def change(self,pos,kind):
        side=kind in ['edge','parapet']
        for start in range(0,len(pos),40000):
            x=pos[start:start+40000]
            k,w,h=local(x)
            good=(abs(w)>1.30)&(abs(w)<14)&(abs(h)<5)
            if not np.any(good):continue
            u=x[good];lateral=abs(w[good])
            dist,i=self.tree.query(u*self.scale,k=12,distance_upper_bound=1.40,workers=2)
            v=self.adj[np.minimum(i,len(self.adj)-1)]
            weights=clamp(1-(dist/1.4)**2)**3*smooth((v[:,:,3]-.032)/.089)*smooth((v[:,:,4]-.028)/.055)
            if side:weights*=np.where(v[:,:,2]>=2,1.,.36)
            else:weights*=np.where(v[:,:,2]>=2,.55,1.)
            target=(weights[:,:,None]*v[:,:,:2]).sum(1)/(.85+weights.sum(1)[:,None])
            fade=smooth((lateral-1.30)/.54)
            if side:
                n=(u[:,[0,2]]-axis[k[good]])/lateral[:,None]
                u[:,[0,2]]+=n*(target[:,0]*fade*.74)[:,None]
            u[:,1]+=target[:,1]*fade*(.68 if kind=='parapet' else 1.15)
            x[good]=u
def bake():
    change=Correct()
    for i,layer in enumerate(json.load(open('work/bake.json'))['layers']):
        if layer['kind'] in ['horizon','parapet']: continue
        p=Path('parts')/f'part{i}.bin'
        data=bytearray(p.read_bytes())
        pos=np.frombuffer(data,'<f4',3*layer['n'],offset=16).reshape(-1,3)
        change.change(pos,layer['kind'])
        p.write_bytes(data)
if __name__=='__main__':bake()
