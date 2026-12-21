# SPDX-License-Identifier: AGPL-3.0-or-later
"""Pack a single persistent surface into Godot-compatible chunks."""
from source import *
from bridge import Parapets
from curtain import Walls
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import struct
index=[]
def pack(v,f,layer):
    if not len(f):return
    used,inv=np.unique(f,return_inverse=True)
    if len(used)>245000 or len(f)>420000:
        mid=len(f)//2
        pack(v,f[:mid],layer)
        pack(v,f[mid:],layer)
        return
    a=v[used].astype('<f4')
    assert a.shape[1]==7 and np.all(np.isfinite(a))
    i=len(index)
    with open(f'parts/part{i}.bin','wb') as o:
        o.write(struct.pack('<4sIII',b'V2GF',len(a),len(f),0))
        for cols in [a[:,:3],a[:,3:5],a[:,5:]]:cols.tofile(o)
        inv.astype('<u4').tofile(o)
    index.append(dict(kind=layer,n=len(a),m=len(f)))
def colored(x,rgb):
    return np.c_[x,rgb[:,:2]/255,np.full(len(x),-128.),rgb[:,2]/255].astype('f')
def side(j,tree,ground,bridge,walls):
    file=np.load(f'work/ext{j}.npz')
    x,f,mat,col,dy=[file[k] for k in ('v','g','kind','color','dy')]
    x=np.load(f'work/warped{j}.npy')
    # Cull detached scraps only where they cannot be tied to the ground.
    pairs=f[:,[1,2,0]]
    matx=coo_matrix((np.ones(f.size,'u1'),(f.ravel(),pairs.ravel())),shape=(len(x),len(x)))
    nc,lab=connected_components(matx,directed=False)
    area=np.bincount(lab)
    lower=np.full(nc,99.)
    np.minimum.at(lower,lab,dy)
    keep=(area>=18)&((lower<.76)|((area>188)&(lower<1.6)))
    # Vegetation without a near-ground attachment is intentionally omitted.
    veg=np.isin(mat,[8,9])
    keep&=~((np.bincount(lab,weights=veg)>.65*area)&(lower>.84))
    f=f[keep[lab[f[:,0]]]&(bridge.retain(x)&walls.retain(x,mat,j))[f].all(1)]
    # Ground contact below open lower boundaries. Only short local supports are inferred.
    edges=np.sort(np.vstack([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1)
    code=edges[:,0].astype('int64')*len(x)+edges[:,1]
    _,first,num=np.unique(code,return_index=True,return_counts=True)
    boundary=edges[first[num==1]]
    dist,ix=tree.query(x[:,[0,2]],k=4,workers=2)
    foot=np.median(ground[ix,1],axis=1)
    gap=x[:,1]-foot
    # Prefer the lower contour; leave windows and openings above it open.
    low=cKDTree(x[:,[0,2]])
    bottom=np.full(len(x),np.inf)
    _,near=low.query(x[:,[0,2]],k=16,workers=2)
    bottom=x[near,1].min(1)
    rim=(x[:,1]-bottom<.095)&(gap>.006)&(gap<.83)&(dy<.95)
    border=boundary[rim[boundary].all(1)]
    a,b=border.T
    add,idx=np.unique(border,return_inverse=True)
    u,w=(idx.reshape(-1,2)+len(x)).T
    below=x[add].copy()
    below[:,1]=foot[add]-.045
    v=np.vstack((x,below))
    rgb=np.vstack((col,col[add]*.87))
    # Keep measured variation, soften harsh baked-in shadows.
    palette=np.array([[101,99,97],[152,143,130],[182,166,142],[147,140,130],[135,129,117],[120,120,110],[120,120,110],[120,120,110],[95,119,63],[112,127,80],[126,125,108]])
    hue=palette[np.r_[mat,mat[add]]]
    tone=np.clip(.76*rgb+.33*hue,0,255)
    tris=np.vstack([f,np.c_[a,b,u],np.c_[u,b,w]]).astype('i')
    pack(colored(v,tone),tris,'edge')
    used=np.unique(f)
    return dict(observed=len(f),skirts=2*len(a),points=len(used),classes=np.bincount(mat[used],minlength=11).tolist())
def main():
    g=np.load('work/new.npz')
    mesh=np.load('work/refined.npz')
    v=g['v'];f=mesh['f'];rgb=g['tone']
    land=g['flags'][:,1]
    colour=land[f].any(1)
    exterior=np.vstack((mesh['far'],f[~colour]))

    # One connected road. Only the material changes where evidence ends.
    inner=f[colour]
    bridge=Parapets()
    walls=Walls(bridge)
    walls.attach(v,rgb,np.unique(inner))
    bridge.attach(v,rgb,np.unique(inner))
    from weld import sew,contacts
    sew(v,f,False)
    contacts(v,f)
    pack(v,exterior,'terrain')
    world=colored(v[:,:3],rgb)
    mid=world[inner[:,0]][:,[0,2]]
    _,i=nearest(mid)
    order=np.argsort(i)
    pack(world,inner[order],'surface')
    # Use the measured ground edge as a reference for the short wall-foot joins.
    ground=v[np.unique(inner),:3]
    tree=cKDTree(ground[:,[0,2]])
    blocks=[];facets=[];n=0
    for x,col,g in walls.items:
        blocks.append(colored(x,col.clip(0,255)));facets.append(g+n);n+=len(x)
    pack(np.vstack(blocks),np.vstack(facets),"parapet")
    for x,col,g,_,_ in bridge.items:
        pack(colored(x,col.clip(0,255)),g,'parapet')
    segments=[]
    for j in range(20):
        segments.append(side(j,tree,ground,bridge,walls))
        print(j,segments[-1],flush=True)
    # Distant hills and water come from the original Godot terrain.
    parts=[];faces=[];n=0
    for p in Path("work").glob("h*positions.bin"):
        base=p.stem[:-9]
        m=np.c_[read(base+'positions',3),read(base+'slopes',2),read(base+'surface',2)]
        parts.append(m);faces.append(read(base+'indices',3,'i')+n);n+=len(m)
    pack(np.vstack(parts),np.vstack(faces),'horizon')
    assert 0<len(index)<=64
    meta=dict(project=manifest['project'],start=29,end=329,parts=len(index))
    Path('parts/manifest.json').write_text(json.dumps(meta))
    Path('work/bake.json').write_text(json.dumps(dict(layers=index,segments=segments),indent=2))
    print(len(index),sum(p['n'] for p in index),sum(p['m'] for p in index))
if __name__=='__main__':main()
