# Map sources and reproduction

The street and water geometry comes from the U.S. Census Bureau, 2025 TIGER/Line Shapefiles. The map uses a custom palette, manually placed neighborhood labels and approximate additional green spaces. The Census Bureau does not endorse this project.

Download and extract all three public data layers into a single directory.

- [San Francisco County roads](https://www2.census.gov/geo/tiger/TIGER2025/ROADS/tl_2025_06075_roads.zip)
- [San Francisco County area water](https://www2.census.gov/geo/tiger/TIGER2025/AREAWATER/tl_2025_06075_areawater.zip)
- [California area landmarks](https://www2.census.gov/geo/tiger/TIGER2025/AREALM/tl_2025_06_arealm.zip)

```sh
python -m pip install pyshp==3.2.0
python tools/map.py /path/to/extracted/layers
```

The script rebuilds `public/sf.svg` and `server/routes.json`. Coordinates are a local approximation in meters with the northwest corner at longitude −122.52 and latitude 37.82. X increases east and Y increases south. Longitude is scaled by 88,000 and latitude by 111,000. This is appropriate for a simulation. It is unsuitable for navigation, surveying or compliance decisions.

The route generator takes named primary and local road polylines at least 900 m long within the demo bounds. The simulator selects routes by a deterministic stride, interpolates along consecutive vertices and reverses at the ends. It does not infer intersections, turns or legal directions.

The UI bundles [Inter](../public/inter-license.txt) under the SIL Open Font License and uses [Lucide](https://lucide.dev/license) icons. The map is local and does not transmit coordinates to a map service.
