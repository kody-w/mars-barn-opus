"""Bake original Y-up surface kits. Run with trimesh 4.12, numpy and scipy.

Each GLB uses metres, +Z forward. A named group is a rigid assembly; the
viewer binds the moving assemblies to the simulation's existing pivots.
"""
from collections import defaultdict
from itertools import product
from math import cos, pi, sin, tau
from pathlib import Path

import numpy as np
import trimesh as tm


OUT = Path(__file__).resolve().parents[1] / "docs/models"
PALETTE = {
    "ceramic": ("dedfd9", .18, .43),
    "fabric": ("dedbd0", .02, .84),
    "alloy": ("a0acb3", .72, .29),
    "titanium": ("56636e", .65, .39),
    "graphite": ("202b36", .38, .48),
    "rubber": ("10151b", .04, .85),
    "copper": ("ba451d", .32, .39),
    "safety": ("ed9424", .25, .45),
    "visor": ("f0a83e", .98, .11),
    "optics": ("1e537a", .88, .09),
    "cyan": ("4aceeb", .15, .26),
}
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
parts = defaultdict(list)


def add(mesh, material, at, axis=Z, roll=0, joint="body"):
    if roll:
        mesh.apply_transform(tm.transformations.rotation_matrix(roll, Z))
    mesh.apply_transform(tm.geometry.align_vectors(Z, axis))
    mesh.apply_translation(at)
    parts[joint, material].append(mesh)


def case(mat, at, size, bevel=0, **kw):
    if bevel:
        half = np.array(size) / 2
        corners = np.array(list(product((-1, 1), repeat=3)))
        points = np.vstack([corners * (half - bevel + a * bevel) for a in np.eye(3)])
        mesh = tm.convex.convex_hull(points)
    else:
        mesh = tm.creation.box(size)
    # Split the box normals at hard edges, not across machined facets.
    mesh.unmerge_vertices()
    add(mesh, mat, at, **kw)


def ellipsoid(mat, at, radii, **kw):
    mesh = tm.creation.uv_sphere(count=(12, 16))
    mesh.apply_scale(radii)
    add(mesh, mat, at, **kw)


def drum(mat, at, radius, depth, axis=Y, **kw):
    add(tm.creation.cylinder(radius, depth, sections=24), mat, at, axis, **kw)


def ring(mat, at, radius, thickness, axis=Y, **kw):
    mesh = tm.creation.torus(radius, thickness, major_sections=32, minor_sections=6)
    add(mesh, mat, at, axis, **kw)


def tube(mat, start, end, radius, **kw):
    a, b = np.array(start), np.array(end)
    add(tm.creation.cylinder(radius, np.linalg.norm(b-a), sections=10), mat, (a+b)/2, b-a, **kw)


def bake(name):
    scene = tm.Scene()
    for (joint, color), meshes in parts.items():
        hex_color, metal, rough = PALETTE[color]
        rgba = np.array([*bytes.fromhex(hex_color), 255], dtype=np.uint8)
        material = tm.visual.material.PBRMaterial(
            name=color, baseColorFactor=rgba, metallicFactor=metal, roughnessFactor=rough
        )
        mesh = tm.util.concatenate(meshes)
        mesh.visual = tm.visual.TextureVisuals(material=material)
        node = f"{joint}_{color}"
        scene.add_geometry(mesh, node_name=node, geom_name=node)
    output = tm.exchange.gltf.export_glb(scene, include_normals=True)
    (OUT / f"{name}.glb").write_bytes(output)
    print(name, len(output), "bytes", sum(len(g.faces) for g in scene.geometry.values()), "triangles")
    parts.clear()


def rover():
    case("graphite", (0,.63,0), (1.16,.45,1.92), .075)
    case("ceramic", (0,.84,0), (1.21,.31,1.97), .05)
    case("alloy", (0,1,0), (1.34,.08,2.04), .024)
    case("graphite", (0,1.06,-.52), (1.12,.08,.73), .02)
    for i in range(8):
        case("optics", ((i-3.5)*.132,1.11,-.52), (.123,.014,.69))
    for s in (-1,1):
        for z in (-.68,0,.68):
            case("alloy", (.592*s,.693,z), (.06,.38,.56), .022)
            case("ceramic", (.628*s,.703,z), (.024,.32,.51))
            case("copper", (.645*s,.73,z), (.015,.056,.51))
        # Rocker-bogie suspension, motor pods and bypass cables.
        hub = (.69*s,.82,0)
        for z in (-.78,0,.78):
            axle = (.76*s,.32,z)
            tube("alloy", hub, axle, .051)
            tube("titanium", (.72*s,.71,0), (.73*s,.35,z), .026)
            drum("graphite", axle, .13,.27,X)
        drum("copper",hub,.132,.12,X)
        drum("alloy",(.76*s,.82,0),.08,.034,X)
        case("graphite",(.385*s,.838,.99),(.38,.19,.098),.031)
        for i in (-1,1):
            drum("optics",(.385*s+i*.084,.845,1.044),.057,.03,Z)
        case("safety",(.5*s,1.123,.79),(.157,.16,.3),.04)
        for j in range(7):
            case("titanium",(.36*s,.7+j*.036,-.999),(.36,.017,.05))
        tube("graphite",(.54*s,1.05,-.87),(.56*s,1.55,-.9),.014)
    drum("titanium",(0,1.14,.48),.167,.2)
    drum("ceramic",(0,1.414,.48),.094,.5)
    for y in (1.23,1.47,1.57):
        drum("graphite",(0,y,.48),.114,.041)
    case("ceramic",(0,1.75,.49),(.68,.29,.31),.052)
    case("graphite",(0,1.75,.64),(.618,.229,.047),.017)
    for s in (-1,1):
        for mat,r,z in (("alloy",.108,.674),("rubber",.091,.7),("optics",.07,.727)):
            drum(mat,(s*.178,1.75,z),r,.04,Z)
        drum("titanium",(.34*s,1.74,.48),.09,.032,X)
    tube("rubber",(-.16,1.085,.22),(-.145,1.54,.31),.022)
    tube("rubber",(-.145,1.54,.31),(-.19,1.69,.4),.022)
    # One wheel is shared across all six animated axles.
    drum("rubber",(0,0,0),.292,.275,X,joint="wheel")
    for side in (-1,1):
        ring("graphite",(.135*side,0,0),.237,.029,X,joint="wheel")
        drum("titanium",(.139*side,0,0),.203,.027,X,joint="wheel")
        drum("graphite",(.16*side,0,0),.15,.019,X,joint="wheel")
        drum("safety",(.172*side,0,0),.066,.049,X,joint="wheel")
        for i in range(8):
            a=i*tau/8
            drum("alloy",(.183*side,.111*sin(a),.111*cos(a)),.016,.022,X,joint="wheel")
    for i in range(26):
        a=i*tau/26
        case("graphite",(0,.303*sin(a),.303*cos(a)),(.283,.034,.037),
             axis=(0,sin(a),cos(a)),roll=.18*(-1)**i,joint="wheel")
    bake("survey-rover")


def astronaut():
    ellipsoid("fabric",(0,1.09,0),(.314,.355,.234))
    case("ceramic",(0,1.207,.02),(.535,.367,.426),.08)
    case("graphite",(0,1.209,.241),(.366,.227,.065),.022)
    case("alloy",(0,1.21,.279),(.338,.192,.025))
    case("optics",(-.049,1.227,.298),(.19,.097,.026))
    for i in range(3):
        case("cyan",(-.064,1.204+.023*i,.314),(.12-.024*i,.009,.009))
        drum("graphite",(.105,1.157+i*.049,.311),.018,.04,Z)
    case("titanium",(0,1.184,-.275),(.524,.674,.272),.057)
    case("ceramic",(0,1.202,-.367),(.48,.6,.155),.039)
    case("copper",(0,1.35,-.447),(.411,.073,.021))
    for j in range(6):
        case("graphite",(0,1.04+j*.031,-.447),(.33,.015,.017))
    for y,r in ((.89,.275),(1.412,.224),(1.461,.232)):
        drum("graphite",(0,y,0),r,.064)
        ring("alloy",(0,y+.02,0),r,.013)
    ellipsoid("ceramic",(0,1.665,0),(.287,.282,.278))
    ellipsoid("rubber",(0,1.666,.102),(.278,.231,.231))
    ellipsoid("visor",(0,1.67,.149),(.265,.204,.238))
    case("graphite",(0,1.918,.074),(.23,.077,.145),.019)
    case("cyan",(0,1.917,.149),(.15,.041,.012))
    for i,s in enumerate((-1,1)):
        drum("graphite",(s*.267,1.655,0),.116,.077,X)
        drum("ceramic",(s*.306,1.655,0),.091,.028,X)
        case("safety",(s*.321,1.655,0),(.018,.033,.124))
        case("fabric",(s*.181,.931,.189),(.152,.146,.093),.019)
        drum("titanium",(s*.179,.975,.25),.049,.053,Z)
        tube("rubber",(s*.179,.975,.273),(s*.329,.866,.189),.024)
        tube("rubber",(s*.329,.866,.189),(s*.307,1.054,-.284),.024)
        leg,arm=f"leg{i}",f"arm{i}"
        ellipsoid("fabric",(0,-.216,0),(.154,.266,.148),joint=leg)
        drum("graphite",(0,-.438,0),.13,.113,joint=leg)
        case("ceramic",(0,-.428,.122),(.204,.177,.098),.038,joint=leg)
        drum("fabric",(0,-.585,0),.127,.217,joint=leg)
        for y in (-.537,-.618,-.669):
            ring("titanium" if y==-.669 else "fabric",(0,y,0),.119,.014,joint=leg)
        case("graphite",(0,-.715,.044),(.252,.181,.391),.05,joint=leg)
        case("rubber",(0,-.798,.048),(.265,.063,.418),.017,joint=leg)
        case("fabric",(0,-.695,.138),(.25,.107,.194),.031,joint=leg)
        ellipsoid("ceramic",(0,-.045,0),(.154,.163,.154),joint=arm)
        drum("fabric",(0,-.181,0),.128,.203,joint=arm)
        drum("copper",(0,-.125,0),.139,.055,joint=arm)
        for y in (-.27,-.304,-.338):
            ring("graphite",(0,y,0),.104,.02,joint=arm)
        drum("fabric",(0,-.435,.027),.112,.181,joint=arm)
        drum("titanium",(0,-.533,.027),.112,.049,joint=arm)
        ellipsoid("graphite",(0,-.634,.039),(.093,.104,.084),joint=arm)
        ellipsoid("fabric",(.046*s,-.607,.04),(.069,.089,.077),joint=arm)
        case("graphite",(s*.092,-.435,.047),(.086,.114,.165),.022,joint=arm)
        case("cyan",(s*.14,-.435,.047),(.011,.068,.126),joint=arm)
    bake("eva-suit")


def airlock():
    # Portal centre is on the same Z axis as the existing walk-through trigger.
    for z,mat,r in [(4.64,"titanium",1.81),(5,"ceramic",1.77),(5.5,"ceramic",1.77),
                    (6,"ceramic",1.77),(6.5,"ceramic",1.77),(6.85,"copper",1.86),
                    (7.08,"titanium",1.82),(7.18,"ceramic",1.71),(7.24,"rubber",1.50)]:
        ring(mat,(0,1.65,z),r,.115,Z)
    for i in range(24):
        a=tau*i/24
        x,y=sin(a),cos(a)
        if y<-.79:
            continue
        case("ceramic" if i%6 else "copper",(1.76*x,1.65+1.76*y,5.67),
             (.451,.118,2.52),.033,roll=-a)
        drum("graphite",(1.646*x,1.65+1.646*y,7.296),.047,.05,Z)
        drum("alloy",(1.646*x,1.65+1.646*y,7.331),.026,.03,Z)
        case("titanium",(1.43*x,1.65+1.43*y,5.82),(.39,.098,2.52),roll=-a)
    case("graphite",(0,3.34,7.04),(2.15,.58,.49),.07)
    case("alloy",(0,3.64,7.04),(2.26,.08,.57),.026)
    for s in (-1,1):
        case("titanium",(s*1.66,.46,5.84),(.56,.91,2.86),.082)
        case("graphite",(s*1.79,1.56,7.29),(.42,.71,.28),.05)
        case("optics",(s*1.79,1.66,7.45),(.325,.37,.045))
        for j in range(4):
            case("cyan",(s*1.79,1.57+j*.044,7.478),(.148+j*.025,.014,.012))
        for j in range(3):
            drum("safety",(s*1.79+(j-1)*.103,1.358,7.443),.029,.025,Z)
        tube("safety",(s*1.18,1.32,7.35),(s*1.18,.94,9.09),.042)
        for z in (7.35,8.21,9.09):
            tube("alloy",(s*1.18,.06,z),(s*1.18,1.32-(z-7.35)*.218,z),.043)
        for r in (.62,.69):
            tube("titanium",(s*r,.12,7.21),(s*r,.045,9.23),.053)
    for i in range(6):
        y=.395-i*.067
        case("titanium",(0,y,7.29+i*.341),(2.44,.12,.348),.024)
        case("safety",(0,y+.03,7.47+i*.341),(2.34,.037,.016))
    bake("airlock")


def refinery():
    case("graphite",(0,.23,0),(7.36,.46,7.31),.11)
    for j in range(14):
        x=(j-6.5)*.5
        case("alloy",(x,.5,0),(.492,.084,7))
        case("safety" if j%2 else "graphite",(x,.29,3.664),(.36,.21,.03),roll=-.38)
    for s in (-1,1):
        x=s*1.83
        drum("graphite",(x,.82,-.59),1.53,.56)
        drum("ceramic",(x,2.97,-.59),1.365,3.85)
        ellipsoid("ceramic",(x,4.88,-.59),(1.365,.95,1.365))
        for y in (1.17,2.22,3.32,4.39,4.9):
            drum("alloy",(x,y,-.59),1.39,.085)
            drum("titanium",(x,y-.055,-.59),1.382,.033)
        for j in range(12):
            a=j*tau/12
            case("alloy",(x+1.37*sin(a),3,-.59+1.37*cos(a)),(.03,3.81,.034),roll=0)
        drum("copper",(x,4.11,-.59),1.378,.28)
        drum("graphite",(x,5.84,-.59),.53,.25)
        drum("alloy",(x,6,-.59),.38,.12)
        tube("safety",(x,6,-.59),(x,6.63,-.59),.115)
        ring("titanium",(x,6.44,-.59),.166,.04)
        for j in range(2):
            u=x+s*(.81+.33*j)
            tube("titanium" if j else "safety",(u,.53,1.19),(u,4.66,1.19),.1)
            tube("alloy",(u,4.66,1.19),(u,4.66,-.45),.1)
            for y in (1.49,2.63,3.84,4.66):
                drum("graphite",(u,y,1.19),.139,.08)
        case("graphite",(x,3.01,.817),(1.28,.65,.183),.065)
        case("titanium",(x,1.27,2.52),(2.63,1.46,1.66),.15)
        case("ceramic",(x,1.29,3.29),(2.51,1.36,.205),.06)
        for k in (-1,1):
            fx=x+k*.581
            drum("rubber",(fx,1.29,3.408),.539,.068,Z)
            ring("alloy",(fx,1.29,3.458),.508,.024,Z)
            for i in range(10):
                a=i*tau/10
                case("titanium",(fx+.28*sin(a),1.29+.28*cos(a),3.462),
                     (.138,.381,.031),roll=-a+.28)
            drum("safety",(fx,1.29,3.497),.124,.081,Z)
            for i in range(4):
                ring("graphite",(fx,1.29,3.544),.17+.086*i,.012,Z)
            for j in range(7):
                case("graphite",(fx,2,2.03+.15*j),(.91,.05,.063))
        for i in range(6):
            case("titanium",(s*.21,1.03+.348*i,1.54),(.075,.25,.53))
    tube("safety",(-1.83,6.63,-.59),(1.83,6.63,-.59),.12)
    for s in (-1,1):
        drum("graphite",(s*.22,6.63,-.59),.186,.112,X)
        tube("alloy",(s*.266,.55,1.5),(s*.266,3.22,1.5),.075)
    bake("processor")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    rover()
    astronaut()
    airlock()
    refinery()
