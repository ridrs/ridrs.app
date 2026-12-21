# SPDX-License-Identifier: AGPL-3.0-or-later
"""Load the immutable first Fusion for the independent training pass."""
from source import *
from validate import part
def read_world():
    vv=[];ff=[];n=0
    for i,k in enumerate(json.load(open('../fusion-f5/work/bake.json'))['layers']):
        if k['kind']=='horizon': continue
        v,f=part(O/'fusion'/f'part{i}.bin',True)
        ff.append(f+n);vv.append(v);n+=len(v)
    return np.vstack(vv),np.vstack(ff)
