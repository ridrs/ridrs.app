# SPDX-License-Identifier: AGPL-3.0-or-later
"""Common coordinates and reference observations for the complete ride."""
from pathlib import Path
import json,numpy as np
from scipy.spatial import cKDTree
A=Path('../hybrid-f5')
manifest=json.load(open(A/'run/manifest.json'))
O=Path.home()/'Library/Application Support/org.video2gpx.app/projects'/manifest['project']/'out/world'
path=np.array(json.load(open('work/path.json')),float)
t=path[:,0]
c=path[:,1:4]
pavement=path[:,4]
along=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c[:,[0,2]],axis=0),axis=1))]
# Exact film clock for ownership. Overlap is useful for depths but never stack side meshes.
frames=json.load(open(A/'work/frames.json'))
def nearest(xz,j=None):
    if j is None:lo,hi=0,len(c)
    else:lo,hi=np.searchsorted(t,[29+15*j-9,44+15*j+9])
    ref=np.arange(lo,hi,3)
    d,idx=cKDTree(c[ref][:,[0,2]]).query(xz,workers=2)
    return d,ref[idx]
def read(name,n,dt='f'):
    return np.fromfile('work/'+name+'.bin',dt).reshape(-1,n)
