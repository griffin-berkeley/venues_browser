"""Geocode the hand-researched addresses in data/raw/address_research.csv with OSM Nominatim.

    python3 geocode_addresses.py      # -> data/address_geocode.csv  (cached in data/geocode_cache.json)

Each address is looked up as "<address>, <city>, CA" (1 request/second, cached). Results more than
25 km from the venue's city are rejected. Venues whose address can't be geocoded are reported.
"""
import csv, json, math, time, urllib.parse, urllib.request
from pathlib import Path
UA = "info202-venue-browser/0.1 (class project)"
CACHE = Path("data/geocode_cache.json"); cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
CITY = {"San Francisco": (37.7749, -122.4194), "Oakland": (37.8044, -122.2712), "Berkeley": (37.8715, -122.2730),
        "San Jose": (37.3382, -121.8863), "Santa Clara": (37.3541, -121.9552), "Mountain View": (37.3861, -122.0839),
        "Palo Alto": (37.4419, -122.1430), "Stanford": (37.4275, -122.1697), "Santa Cruz": (36.9741, -122.0308)}
def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    return 6371 * 2 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))
last = [0.0]
def search(q):
    if q in cache: return cache[q]
    time.sleep(max(0, 1.1 - (time.time() - last[0])))
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": q, "format": "jsonv2", "limit": 3, "addressdetails": 1})
    res = json.load(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30))
    last[0] = time.time(); cache[q] = res; CACHE.write_text(json.dumps(cache)); return res
out, miss = [], []
for r in csv.DictReader(open("data/raw/address_research.csv")):
    city = r["city_for_geocode"]; centre = CITY.get(city)
    queries = [f"{r['address']}, {city}, CA"]
    if "&" in r["address"]: queries.append(r["address"].replace("&", "and") + f", {city}, CA")
    hit = None
    for q in queries:
        for c in search(q):
            pt = (float(c["lat"]), float(c["lon"]))
            if centre and km(pt, centre) > 25: continue
            hit = c; break
        if hit: break
    if hit:
        out.append({"Venue": r["Venue"], "lat": round(float(hit["lat"]), 6), "lon": round(float(hit["lon"]), 6),
                    "address": f"{r['address']}, {city}", "osm_match": hit.get("addresstype", hit.get("type", "")),
                    "source_url": r["source_url"], "note": r["note"]})
    else: miss.append(r["Venue"] + " — " + r["address"])
    print(("ok   " if hit else "MISS ") + r["Venue"][:45], "|", r["address"], "|", hit.get("display_name", "")[:60] if hit else "")
csv.DictWriter(open("data/address_geocode.csv", "w", newline=""), fieldnames=["Venue", "lat", "lon", "address", "osm_match", "source_url", "note"]).__class__
w = csv.DictWriter(open("data/address_geocode.csv", "w", newline=""), fieldnames=["Venue", "lat", "lon", "address", "osm_match", "source_url", "note"]); w.writeheader(); w.writerows(out)
print(f"\n{len(out)} geocoded, {len(miss)} missed:", *miss, sep="\n  ")
