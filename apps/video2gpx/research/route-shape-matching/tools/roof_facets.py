# SPDX-License-Identifier: AGPL-3.0-or-later
"""Segment roof returns in plan, preserving the footprint, courts and changes of level."""
from collections import defaultdict
from dataclasses import dataclass

import numpy as np
import shapely as sh
from shapely.ops import split


def axes(g):
    corners = sh.get_coordinates(g.minimum_rotated_rectangle)
    a, b = np.diff(corners, axis=0)[:2]
    if np.linalg.norm(a) < np.linalg.norm(b):
        a, b = b, a
    return corners[:4].mean(0), np.stack((a, b))


@dataclass
class Face:
    polygon: object
    gradient: np.ndarray
    intercept: float
    error: np.ndarray

    def height(self, xy):
        return xy @ self.gradient + self.intercept


class Faces(list):
    def predict(self, xy):
        # Split lines are between samples. Include boundary ties deterministically.
        result = np.full(len(xy), np.nan)
        for f in self:
            mask = sh.intersects_xy(f.polygon, *xy.T)
            result[mask] = f.height(xy[mask])
        if not np.all(np.isfinite(result)):
            raise ValueError('Roof partition leaves unassigned samples')
        return result


def plane(poly, xy, y):
    centre = xy.mean(0)
    design = np.column_stack((xy-centre, np.ones(len(y))))
    weights = np.ones(len(y))
    for _ in range(4):
        coeff = np.linalg.lstsq(design*weights[:,None], y*weights, rcond=None)[0]
        error = abs(design @ coeff-y)
        weights = np.sqrt(.4/np.maximum(.4,error))
    # Do not extrapolate a pitch from centimetre-scale variation.
    if np.linalg.norm(coeff[:2]) < .08:
        coeff = np.array([0.,0.,np.median(y)])
        error = abs(y-coeff[2])
    return Face(poly, coeff[:2], coeff[2]-centre@coeff[:2], error)


def cuts(poly, xy, y):
    # Rank possible cuts by capped vertical scatter, independent of validation data.
    centre, frame = axes(poly)
    for axis in frame:
        u = axis/np.linalg.norm(axis)
        x = (xy-centre)@u
        order = x.argsort()
        locations = x[order]
        # Observations closer than half a metre do not define a reliable break.
        bounds = np.flatnonzero(np.diff(locations) >= .5)+1
        bounds = np.union1d(bounds, np.linspace(14,len(y)-14,17).astype(int))
        candidates = []
        for i in bounds:
            if min(i,len(y)-i)<14 or locations[i]-locations[i-1]<1e-6:
                continue
            cut = (locations[i]+locations[i-1])/2
            if min(cut-locations[0],locations[-1]-cut)<4:
                continue
            sides = (order[:i],order[i:])
            loss = sum(np.minimum(abs(y[group]-np.median(y[group])),3).sum() for group in sides)
            # A ridge between equal-sized wings can have identical medians on both sides.
            residual = 0.
            for group in sides:
                design = np.column_stack((xy[group]-centre,np.ones(len(group))))
                coef = np.linalg.lstsq(design,y[group],rcond=None)[0]
                residual += np.minimum(abs(design@coef-y[group]),3).sum()
            candidates.append((loss,cut,sides,residual))
        best = sorted(candidates,key=lambda row:row[0])[:5]+sorted(candidates,key=lambda row:row[3])[:5]
        for _,cut,sides,_ in {row[1]:row for row in best}.values():
            yield centre+u*cut, u, sides


def partition(poly, xy, y, depth=0):
    root = plane(poly,xy,y)
    loss = np.minimum(root.error,3).mean()
    if depth==2 or len(y)<28 or loss<.32:
        return [root]
    best, choice = loss*.68, None
    for anchor,u,sides in cuts(poly,xy,y):
        fitted = [plane(None,xy[group],y[group]) for group in sides]
        error = sum(np.minimum(f.error,3).sum() for f in fitted)/len(y)
        if error>=best or loss-error<.23:
            continue
        if any(np.linalg.svd(xy[g]-xy[g].mean(0),compute_uv=False)[1]/np.sqrt(len(g))<1.15 for g in sides):
            continue
        # A break needs a step or a substantial change of pitch.
        if (abs(fitted[0].height(anchor)-fitted[1].height(anchor))<.8 and
                np.linalg.norm(fitted[0].gradient-fitted[1].gradient)<.27):
            continue
        normal = np.array([-u[1],u[0]])*poly.length
        regions = split(poly,sh.LineString([anchor-normal,anchor+normal])).geoms
        if len(regions)!=2:
            continue
        ordered = sorted(regions,key=lambda g: np.array(g.centroid.coords[0])@u)
        if any(g.area<65 or len(group)*3.75/g.area<.16 for g,group in zip(ordered,sides)):
            continue
        best, choice = error, list(zip(ordered,sides))
    if not choice:
        return [root]
    return [f for g,group in choice for f in partition(g,xy[group],y[group],depth+1)]


def join_ridge(faces,xy,y):
    # A single shared line constrains both slopes and prevents a spurious narrow riser.
    a,b = faces
    joint = a.polygon.boundary.intersection(b.polygon.boundary)
    if joint.length<1:
        return
    coords = sh.get_coordinates(joint)
    if np.max(abs(a.height(coords)-b.height(coords)))>.5:
        return
    centre = coords.mean(0)
    tangent = coords[0]-centre
    if np.linalg.norm(tangent)<1e-6:
        return
    tangent /= np.linalg.norm(tangent)
    normal = np.array([-tangent[1],tangent[0]])
    left = sh.intersects_xy(a.polygon,*xy.T)
    along = (xy-centre)@tangent
    across = (xy-centre)@normal
    design = np.column_stack((np.ones(len(xy)),along,across*left,across*~left))
    weights = np.ones(len(y))
    for _ in range(4):
        coeff = np.linalg.lstsq(design*weights[:,None],y*weights,rcond=None)[0]
        error = abs(design@coeff-y)
        weights = np.sqrt(.4/np.maximum(.4,error))
    for f,group,grade in zip(faces,[left,~left],coeff[2:]):
        f.gradient = tangent*coeff[1]+normal*grade
        f.intercept = coeff[0]-centre@f.gradient
        f.error = error[group]


def decompose(poly,xy,y):
    if len(y)<28:
        return Faces()
    faces = Faces(partition(poly,xy,y))
    if len(faces)<2:
        return Faces()
    if len(faces)==2:
        join_ridge(faces,xy,y)
    for f in faces:
        if np.linalg.norm(f.gradient)>.9 or np.percentile(f.error,75)>1.05:
            return Faces()
        # Prevent large unsupported overhangs from amplifying the fitted grade.
        vertices = f.height(sh.get_coordinates(f.polygon))
        if vertices.min()<y.min()-2 or vertices.max()>y.max()+2:
            return Faces()
    return faces


def mesh(poly, faces, level):
    """Node all face boundaries first so a T junction also splits the longer edge."""
    def point(p,f):
        return [round(float(p[0]),3),round(float(p[1]),3),round(float(f.height(np.array(p))-level),3)]
    def corner(p):
        return [round(float(p[0]),3),round(float(p[1]),3),0.]
    rings = [[corner(p) for p in list(r.coords)[:-1]] for r in [poly.exterior,*poly.interiors]]
    boundaries = sh.node(sh.MultiLineString([r for f in faces for r in
                                            [f.polygon.exterior,*f.polygon.interiors]]))
    vertices = sh.get_coordinates(boundaries)
    edges = defaultdict(list)
    roof, indices, walls, steps, sections = [], [], [], [], []
    for i,f in enumerate(faces):
        def noded(ring):
            chain = []
            for a,b in zip(ring.coords,list(ring.coords)[1:]):
                segment = sh.LineString([a,b])
                points = vertices[sh.dwithin(segment,sh.points(vertices),1e-7)]
                order = np.argsort((points-a)@(np.subtract(b,a)))
                for p in points[order]:
                    k = tuple(np.round(p,7))
                    if k!=tuple(np.round(b,7)) and (not chain or k!=chain[-1]):
                        chain.append(k)
            for a,b in zip(chain,chain[1:]+chain[:1]):
                edges[tuple(sorted((a,b)))].append((a,b,i))
            return chain
        face = sh.orient_polygons(f.polygon)
        g = sh.Polygon(noded(face.exterior),[noded(r) for r in face.interiors])
        start = len(indices)
        for triangle in sh.get_parts(sh.constrained_delaunay_triangles(g)):
            for p in list(triangle.exterior.coords)[:3]:
                indices.append(len(roof))
                roof.append(point(p,f))
        sections.append(dict(start=start,count=len(indices)-start,train=len(f.error),
                             pitch=round(float(np.degrees(np.arctan(np.linalg.norm(f.gradient)))),1)))
    for sharing in edges.values():
        a,b,i = sharing[0]
        left = faces[i]
        if len(sharing)==1:
            walls.append([point(a,left),point(b,left)])
            continue
        right = faces[sharing[1][2]]
        a,b = np.array(a),np.array(b)
        start,end = [left.height(p)-right.height(p) for p in (a,b)]
        if max(abs(start),abs(end))<.001:
            continue
        chain = [a,b]
        if start*end<0:
            chain.insert(1,a+(b-a)*start/(start-end))
        for p,q in zip(chain,chain[1:]):
            steps.append([point(p,left),point(q,left),point(q,right),point(p,right)])
    return dict(rings=rings,roof=roof,triangles=indices,walls=walls,steps=steps,sections=sections)
