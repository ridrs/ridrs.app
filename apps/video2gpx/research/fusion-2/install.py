# SPDX-License-Identifier: AGPL-3.0-or-later
"""Publish a verified, complete new comparison, preserving all other world files."""
import hashlib, os, shutil, struct, subprocess, tempfile
from source import O, manifest, Path, json, np

def digest(p):
    with p.open('rb') as f:
        return hashlib.sha256(f.read()).digest()

def verify(root):
    m=json.loads((root/'manifest.json').read_text())
    if not (m['project']==manifest['project'] and m['start']==29 and m['end']==329 and 1<=m['parts']<=64):
        raise ValueError('Falsches Projekt oder Zeitfenster')
    size=0
    files=[root/'manifest.json']
    for i in range(m['parts']):
        p=root/f'part{i}.bin'
        size+=p.stat().st_size
        if p.stat().st_size>24*1024**2 or size>320*1024**2:
            raise ValueError(p)
        buf=p.read_bytes()
        sig,n,mfaces,_=struct.unpack_from('<4sIII',buf)
        if sig!=b'V2GF' or not (3<=n<=245000 and 1<=mfaces<=420000 and len(buf)==16+28*n+12*mfaces):
            raise ValueError(p)
        if not np.isfinite(np.frombuffer(buf,'<f4',7*n,16)).all() or np.frombuffer(buf,'<u4',offset=16+28*n).max()>=n:
            raise ValueError(p)
        files.append(p)
    print(len(files)-1,'Teile, Bytes',size)
    return files

if __name__=='__main__':
    dest=O/'fusion-2'
    files=verify(Path('parts'))
    if dest.exists() or dest.is_symlink():
        raise FileExistsError(dest)
    tmp=Path(tempfile.mkdtemp(dir=O,prefix='.fusion2-'))
    for src in files:
        p=tmp/src.name
        if subprocess.run(['cp','-c',src,p]).returncode:
            shutil.copyfile(src,p)
        if digest(src)!=digest(p):
            raise IOError(p)
    os.rename(tmp,dest)
    print(dest)
