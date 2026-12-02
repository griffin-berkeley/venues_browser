"""Look up an address + coordinates for each venue with OpenStreetMap Nominatim.

    python3 geocode.py            # resumable: results are cached in data/geocode_cache.json

Follows the Nominatim usage policy: max 1 request/second, a descriptive User-Agent,
results cached so nothing is requested twice.

For each venue it tries a few query variants ("Venue, City, CA", then without a leading
"The", then the part before " - " / " at "), keeps only results within MAX_KM of the
venue's listed city, and records how the match was made so it can be checked by hand:

    geo_match = "name"     OSM feature's name matches the venue name
                "fuzzy"    a result near the city, but its name differs (CHECK THESE)
                "none"     nothing found; venue falls back to its city centre on the map
"""
import json, math, re, sys, time, unicodedata
from pathlib import Path
import urllib.parse, urllib.request
import pandas as pd

XLSX = "data/raw/venues_all.xlsx"  # original collection + SF show list (merge_sf_list.py)
CACHE = Path("data/geocode_cache.json")
OUT = Path("data/geocode.csv")
UA = "info202-venue-browser/0.1 (class project)"
MAX_KM = 20
VIEWBOX = "-123.2,38.4,-121.5,36.8"   # Bay Area + Santa Cruz (lon1,lat1,lon2,lat2)

CITY = {  # city centres, used for the distance check and as the map fallback
    "San Francisco": (37.7749, -122.4194), "Oakland": (37.8044, -122.2712), "Berkeley": (37.8715, -122.2730),
    "San Jose": (37.3382, -121.8863), "Santa Clara": (37.3541, -121.9552), "Mountain View": (37.3861, -122.0839),
    "Palo Alto": (37.4419, -122.1430), "Santa Cruz": (36.9741, -122.0308), "Petaluma": (38.2324, -122.6367),
}

def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))

def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b(the|sf|san francisco|oakland|berkeley|san jose|santa cruz)\b", " ", s)
    return set(re.findall(r"[a-z0-9]+", s))

NOISE = r"\b(nightclub|lounge|sf|san francisco|uc berkeley|university of california.*|fraternity house|inc\.?|co\.?)\b"
ALIASES = {  # alternate names OSM uses
    "The Greek Theatre at UC Berkeley": ["Hearst Greek Theatre"], "Zellerbach Auditorium": ["Zellerbach Hall"],
    "Kanbar Hall": ["Jewish Community Center of San Francisco"], "SOMA ARTS": ["SOMArts Cultural Center"],
    "YBCA Forum and Galleries": ["Yerba Buena Center for the Arts"], "Fort Mason Festival Pavillion": ["Festival Pavilion"],
    "Provident Credit Union Event Center": ["Event Center at San Jose State"], "Bing Concert Hall": ["Bing Concert Hall Stanford"],
    "Frost Amphitheater": ["Frost Amphitheater Stanford"], "Thirsty Bear": ["ThirstyBear"],
    "Jack Adams Hall at San Francisco State University": ["Cesar Chavez Student Center"],
    "Gray Area Art & Technology": ["Gray Area"], "The Catalyst Atrium": ["The Catalyst"],
    "Santa Cruz Vets Hall": ["Veterans Memorial Building Santa Cruz"],
}
def variants(name, city):
    names = [name] + ALIASES.get(name, [])
    if name.lower().startswith("the "): names.append(name[4:])
    for sep in (" - ", " at ", " @ "):
        if sep in name: names.append(name.split(sep)[0])
    clean = re.sub(r"\s+", " ", re.sub(NOISE, " ", name, flags=re.I)).strip(" -")
    if clean and clean != name: names.append(clean)
    seen, out = set(), []
    for n in names:
        q = f"{n.strip()}, {city}, CA"
        if q not in seen: seen.add(q); out.append(q)
    return out

cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
last = [0.0]
def nominatim(q):
    if q in cache: return cache[q]
    wait = 1.1 - (time.time() - last[0])
    if wait > 0: time.sleep(wait)
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": 5, "addressdetails": 1, "extratags": 1, "viewbox": VIEWBOX, "bounded": 1})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                res = json.load(r); break
        except Exception as e:
            print("  retry", attempt, type(e).__name__, file=sys.stderr); time.sleep(5 * (attempt + 1))
    else:
        return None  # don't cache failures
    last[0] = time.time()
    cache[q] = res
    CACHE.write_text(json.dumps(cache))
    return res

def address(r):
    a = r.get("address", {})
    street = " ".join(x for x in (a.get("house_number"), a.get("road")) if x)
    town = a.get("city") or a.get("town") or a.get("village") or a.get("suburb") or ""
    return ", ".join(x for x in (street, town, a.get("postcode")) if x)

df = pd.read_excel(XLSX).drop_duplicates()
rows = []
for i, r in enumerate(df.itertuples(index=False)):
    name, city = str(r.Venue).strip(), str(r._1).strip()
    centre = CITY.get(city)
    best = None
    for q in variants(name, city):
        res = nominatim(q) or []
        for cand in res:
            pt = (float(cand["lat"]), float(cand["lon"]))
            if centre and km(pt, centre) > MAX_KM: continue
            osm = norm(cand.get("name") or "")
            qname = q.rsplit(",", 2)[0]   # the name variant this query used (incl. aliases)
            overlap = max(len(norm(n) & osm) / max(1, len(norm(n))) for n in (name, qname))
            score = (overlap >= 0.5, overlap, cand.get("importance") or 0)
            if best is None or score > best[0]: best = (score, cand, q)
        if best and best[0][0]: break   # good name match: stop trying variants
    rec = {"Venue": name, "Venue City": city}
    if best:
        (ok, overlap, _), c, q = best
        rec.update(lat=float(c["lat"]), lon=float(c["lon"]), address=address(c), osm_name=c.get("name") or "",
                   osm_type=f'{c.get("category")}/{c.get("type")}', osm_id=f'{c["osm_type"]}/{c["osm_id"]}',
                   geo_match="name" if ok else "fuzzy", geo_query=q,
                   osm_tags=json.dumps(c.get("extratags") or {}))
    else:
        rec.update(geo_match="none")
    rows.append(rec)
    print(f"{i+1:3}/{len(df)} {rec['geo_match']:5} {name[:40]:40} -> {rec.get('address','')[:60]}", flush=True)

out = pd.DataFrame(rows)
out.to_csv(OUT, index=False)
print("\n", out.geo_match.value_counts().to_string(), f"\nwrote {OUT}")
