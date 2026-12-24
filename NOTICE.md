# Third-party data and content licences

The source code is licensed under the [MIT licence](LICENSE). The following files keep their own
licences:

* data/reference/bmk_provinces.geojson
  Province boundaries from geoBoundaries (gbOpen, MAR ADM2), derived from
  OpenStreetMap / Wambacher. Licensed under the Open Database License (ODbL) 1.0:
  https://opendatacommons.org/licenses/odbl/1-0/
  © OpenStreetMap contributors.

* data/reference/bmk_terrain.json
  Built by src/region/build_terrain.py from two sources:
  - Relief: Terrain Tiles on AWS (Mapzen), combining SRTM and other public
    elevation data: https://registry.opendata.aws/terrain-tiles/
  - River courses and reservoir outlines: © OpenStreetMap contributors, Open
    Database License (ODbL) 1.0.

* data/reference/bmk_knowledge_base.json and docs/REPORT.md
  Compilation and bilingual summaries by Taha EL HOR, licensed under Creative
  Commons Attribution 4.0 International (CC BY 4.0):
  https://creativecommons.org/licenses/by/4.0/
  Each entry cites its original source (press, institutional and academic
  publications); those sources remain the property of their respective owners.

* Data retrieved at run time from Open-Meteo (Copernicus GloFAS v4, ECMWF,
  ERA5) is provided under CC BY 4.0 by Open-Meteo (https://open-meteo.com/) and
  the respective Copernicus / ECMWF terms. It is not redistributed in this
  repository; attribution is shown in the application.
