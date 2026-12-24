"""Rebuild the static basemap and simulator routes from extracted TIGER/Line files.
Usage: python tools/map.py <directory containing the three extracted layers>
Requires pyshp 3.2.0. No network calls.
"""
import json
import math
import sys
from pathlib import Path
import shapefile

source = Path(sys.argv[1])
Path("public").mkdir(exist_ok=True)


def xy(point):
    lon, lat = point[:2]
    return (round((lon + 122.52) * 88000), round((37.82 - lat) * 111000))


def features(layer):
    reader = shapefile.Reader(str(next(source.glob(f"*_{layer}.shp"))))
    for item in reader.iterShapeRecords():
        shape = item.shape
        l, b, r, t = shape.bbox
        if l > -122.355 or b > 37.82 or r < -122.52 or t < 37.7:
            continue
        indices = list(shape.parts) + [len(shape.points)]
        yield item.record, [[xy(p) for p in shape.points[a:z]] for a,z in zip(indices, indices[1:])]


def path(parts, close=False):
    return "".join("M" + " ".join(f"{x},{y}" for x,y in line) + ("Z" if close else "") for line in parts)


svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14520 13320">',
       '<rect width="14520" height="13320" fill="#ebeae5"/>',
       '<path fill="#c4e1c4" d="M3130 1900L3310 1230 5320 1710 6150 2390 6060 3030 3720 2860Z M720 3940L950 3300 2070 3150 2090 3710Z M4410 7600L4900 6900 5380 7400 4870 8250Z"/>']
for rec, parts in features("arealm"):
    if rec.MTFCC in ("K2180", "K2564", "K2561", "K2182"):
        svg.append(f'<path d="{path(parts,True)}" fill="#bfe1c2" fill-rule="evenodd"/>')
for rec, parts in features("areawater"):
    svg.append(f'<path d="{path(parts,True)}" fill="#a8d8f3" fill-rule="evenodd"/>')
roads = [[], [], []]
lines = []
for rec, parts in features("roads"):
    name = rec.FULLNAME
    major = name in ("Van Ness Ave", "Market St", "Mission St", "Fulton St", "19th Ave",
                     "Geary Blvd", "California St", "Sunset Blvd", "Lombard St", "3rd St",
                     "Divisadero St", "The Embarcadero", "King St", "Potrero Ave", "16th St")
    roads[2 if rec.MTFCC == "S1100" else 1 if major or rec.MTFCC == "S1200" else 0].extend(parts)
    for line in parts:
        length = sum(math.dist(a,b) for a,b in zip(line,line[1:]))
        if (not name or length < 900 or rec.MTFCC not in ("S1400","S1200")
                or not all(900<x<12400 and 900<y<10500 for x,y in line)):
            continue
        lines.append((round(length),name,line))

for layer,width,color in [(0,16,"#ffffff"),(1,41,"#dbd9ce"),(1,31,"#fffefa"),(2,58,"#e8d4a4"),(2,41,"#ffedbf")]:
    svg.append(f'<path d="{path(roads[layer])}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"/>')

labels = [(4600,2270,"Presidio"),(2200,4210,"Richmond District"),(2990,5680,"Golden Gate Park"),
          (2770,7010,"Sunset District"),(6250,4770,"Western Addition"),(7600,2900,"Pacific Heights"),
          (8780,1870,"Russian Hill"),(9800,3070,"Chinatown"),(9940,5100,"SoMa"),
          (5530,6200,"Haight-Ashbury"),(7190,7280,"Castro"),(9030,7300,"Mission District"),
          (11210,6280,"Mission Bay"),(10820,7990,"Potrero Hill"),(7750,8900,"Noe Valley"),
          (9350,10040,"Bernal Heights"),(5090,9470,"West Portal"),(2750,10320,"Lakeshore"),
          (12000,10700,"Bayview"),(6330,1400,"Marina District"),(8400,11800,"Excelsior")]
for x,y,text in labels:
    park = "Park" in text or text=="Presidio"
    color = "#508366" if park else "#757c85"
    svg.append(f'<text x="{x}" y="{y}" font-family="Arial,sans-serif" font-weight="600" text-anchor="middle" font-size="140" letter-spacing="8" fill="{color}" stroke="#ffffff" stroke-opacity=".74" stroke-width="28" paint-order="stroke">{text.upper()}</text>')
svg.append('<text x="8480" y="4290" font-family="Arial,sans-serif" font-size="315" font-weight="bold" fill="#424c5a" text-anchor="middle" stroke="#fff" stroke-width="55" paint-order="stroke">San Francisco</text>')
svg.append('<text x="12400" y="3620" font-family="Georgia,serif" font-size="225" font-style="italic" fill="#528fb7" text-anchor="middle" transform="rotate(25 12400 3620)">San Francisco Bay</text></svg>')
Path("public/sf.svg").write_text("\n".join(svg),encoding="utf8")
routes = [{"street": name, "line": line} for _,name,line in sorted(lines, reverse=True)]
assert len(routes)>=200
Path("server/routes.json").write_text(json.dumps(routes, separators=(",",":")),encoding="utf8")
print(len(routes), "routes", [r["street"] for r in routes[:15]])

