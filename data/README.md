# Streets of Tehran

`city.json` is made from [OpenStreetMap](https://www.openstreetmap.org/copyright) data, © OpenStreetMap contributors, and is available under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). It covers longitude 51.330–51.490 and latitude 35.655–35.822: streets of every size, parks, water and names of quarters.

The raw export is 35 MB and not in the repository. To build `city.json` again, save the answers of these [Overpass](https://overpass-api.de/) queries in `data/raw/` and run `node tools/build-city.ts`.

Main streets, `streets.json`:

```
[out:json][timeout:90];
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](35.655,51.330,35.822,51.490);
out body geom;
```

Side streets, `alleys-1.json` and so on. The server answers faster when the area is cut into four parts:

```
[out:json][timeout:90];
way["highway"~"^(residential|unclassified|living_street)$"](35.655,51.330,35.822,51.490);
out tags geom;
```

Parks, water and names, `places.json`:

```
[out:json][timeout:90];
(way["leisure"="park"](35.655,51.330,35.822,51.490);relation["leisure"="park"](35.655,51.330,35.822,51.490);way["natural"="water"](35.655,51.330,35.822,51.490);node["place"~"^(suburb|neighbourhood|quarter)$"](35.655,51.330,35.822,51.490););
out body geom;
```

The large roads around the area, only for drawing, `outskirts.json`:

```
[out:json][timeout:90];
way["highway"~"^(motorway|trunk|primary|secondary)$"](35.560,51.080,35.900,51.720);
out tags geom;
```

## English names

`names-en.json` gives the English name for each Persian one and is available under the same license. The street names come from the `name:en` tags of OpenStreetMap, collected with this query:

```
[out:csv("name:fa","name","name:en","highway";false;"|")][timeout:90];
way["highway"]["name:en"](35.655,51.330,35.822,51.490);
out;
```

They were then tidied: one spelling for words such as Street, Alley, and Expressway, correct ordinal numbers, and no diacritics. Names that did not match the Persian were left out, and streets that have only a number were named from that number. A street without an English name has no label on the English map. The names of the quarters were checked and shortened by hand.
