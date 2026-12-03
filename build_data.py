"""Build data/items.json for the browser from the venue spreadsheet.

    python3 build_data.py                       # spreadsheet only (search = venue names)
    python3 build_data.py --text venues_with_text.csv   # + crawled page text from the BM25 notebook

The crawled-text CSV is matched to the spreadsheet by venue name.
Cleaning is limited to: dropping exact duplicate rows, treating Sell Cap 0 as unknown,
and trimming whitespace. Everything else (labels, cities) is passed through as-is.
"""
import argparse, json, math, urllib.parse
from pathlib import Path
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--xlsx", default="data/raw/venues_all.xlsx", help="output of merge_sf_list.py (original collection + SF show list)")
ap.add_argument("--text", default="data/raw/venues_with_text.csv", help="CSV from the crawler with Venue, status, text columns")
ap.add_argument("--out", default="data/items.json")
ap.add_argument("--geo", default="data/geocode.csv", help="output of geocode.py (optional)")
ap.add_argument("--status", default="data/raw/venue_status.csv", help="open/closed status sheet (optional)")
ap.add_argument("--xlsx-out", default="data/bay_area_venues_enriched.xlsx")
a = ap.parse_args()

df = pd.read_excel(a.xlsx, dtype={"Venue": str})
df.columns = [c.strip() for c in df.columns]
for c in ["Venue", "Venue City", "Venue Type", "Webpage URL"]:
    df[c] = df[c].astype("string").str.strip()
n0 = len(df)
df = df.drop_duplicates().reset_index(drop=True)
# festivals, fairs, party series and one-off events are not venues: drop them (index kept, so venue ids stay stable)
if Path("data/raw/excluded_events.csv").exists():
    _ex = set(pd.read_csv("data/raw/excluded_events.csv", dtype=str).Venue.str.strip().str.lower())
    _drop = df.Venue.str.lower().isin(_ex)
    print(f"excluded {int(_drop.sum())} festivals / events")
    df = df[~_drop]
print(f"{n0} rows -> {len(df)} after dropping exact duplicates")
dups = df[df.Venue.str.lower().duplicated(keep=False)]
if len(dups):
    print("Same name, different fields (kept both; check these):\n", dups.to_string())

text, crawl = {}, {}
if a.text and Path(a.text).exists():
    t = pd.read_csv(a.text, dtype=str).fillna("")
    crawl = dict(zip(t.Venue.str.strip().str.lower(), t.status))
    t = t[t.status == "ok"]
    text = dict(zip(t.Venue.str.strip().str.lower(), t.text))
    print(f"crawled text attached to {sum(v.lower() in text for v in df.Venue)} venues")

def crawl_label(status):
    if status == "ok": return "Website text indexed"
    if status in ("no url", "error: MissingSchema", ""): return "No website to crawl"
    if status == "too little text": return "Website had too little text"
    if status in ("skipped domain", "blocked by robots.txt") or status.startswith("http 4"): return "Website refused the crawler"
    return "Crawl failed (timeout/other)"

# City -> region, so the City facet can be browsed hierarchically (Region/City).
REGION = {"San Francisco": "San Francisco", "Oakland": "East Bay", "Berkeley": "East Bay",
          "San Jose": "South Bay & Peninsula", "Santa Clara": "South Bay & Peninsula",
          "Mountain View": "South Bay & Peninsula", "Palo Alto": "South Bay & Peninsula",
          "Santa Cruz": "Santa Cruz", "Petaluma": "North Bay"}
def place(city):
    if city is None or pd.isna(city): return None
    reg = REGION.get(city)
    if reg is None: print("no region for city:", city); return city
    return reg if reg == city else f"{reg}/{city}"

geo = {}
if Path(a.geo).exists():
    g = pd.read_csv(a.geo, dtype={"osm_tags": str})
    rv = Path("data/raw/geocode_review.csv")
    if rv.exists():  # hand review of near-matches: accept -> exact, reject -> city only
        rev = pd.read_csv(rv, dtype=str).fillna("")
        dec = dict(zip(rev.Venue.str.strip().str.lower(), rev.decision.str.strip().str.lower()))
        d = g.Venue.str.lower().map(dec)
        g.loc[(d == "accept") & g.geo_match.isin(["fuzzy", "name"]), "geo_match"] = "reviewed"
        g.loc[d == "reject", "geo_match"] = "none"
    print(f"geocode: {g.geo_match.value_counts().to_dict()}")
    geo = {(r.Venue.lower(), r["Venue City"]): r for _, r in g.iterrows()}
status = {}
if Path(a.status).exists():
    st = pd.read_csv(a.status, dtype=str).fillna("")
    status = {r.Venue.strip().lower(): r for _, r in st.iterrows()}

researched = {}
if Path("data/address_geocode.csv").exists():   # output of geocode_addresses.py
    researched = {r["Venue"].strip().lower(): r for r in pd.read_csv("data/address_geocode.csv", dtype=str).fillna("").to_dict("records")}

def osm_closed(tags, url):
    """OSM 'disused:' tags mark a business that stopped operating at that spot. ('was:' tags only record
    a former use, e.g. a theatre that used to be a cinema, so they are ignored.) Skip it when the disused
    business clearly is a different one: its website differs from the venue's."""
    try: t = json.loads(tags) if isinstance(tags, str) else {}
    except ValueError: return False
    if not any(k.startswith(("disused:", "abandoned:")) and k.split(":")[1] in ("amenity", "shop", "leisure") for k in t):
        return False
    dom = lambda u: urllib.parse.urlparse(u).netloc.replace("www.", "") if u else ""
    old_site = t.get("disused:website") or t.get("abandoned:website")
    return not (old_site and url and dom(old_site) != dom(url)) and not (old_site and not url)

pred = {}
if Path("data/predicted_types.csv").exists():   # output of classify_unlabeled.py
    pred = {r["Venue"].strip().lower(): r for r in pd.read_csv("data/predicted_types.csv", dtype=str).fillna("").to_dict("records")}

items = []
for i, r in df.iterrows():
    cap = r["Sell Cap"]
    it = {
        "id": f"v{i:03d}",
        "venue": r["Venue"],
        "city": r["Venue City"] if pd.notna(r["Venue City"]) else None,
        "place": place(r["Venue City"]),
        "venue_type": r["Venue Type"] if pd.notna(r["Venue Type"]) else None,
        "capacity": None if (cap is None or (isinstance(cap, float) and math.isnan(cap)) or cap == 0) else int(cap),
        "url": r["Webpage URL"] if pd.notna(r["Webpage URL"]) else None,
    }
    it["website"] = "Has website" if it["url"] else "No website found"
    if "List source" in df.columns and pd.notna(r["List source"]):
        it["list_source"] = r["List source"]
        if pd.notna(r["Shows listed"]) and int(r["Shows listed"]): it["shows_listed"] = int(r["Shows listed"])
    gr = geo.get((r["Venue"].lower(), r["Venue City"]))
    if gr is not None and gr.geo_match in ("name", "reviewed", "fuzzy"):
        it.update(lat=round(float(gr.lat), 6), lon=round(float(gr.lon), 6),
                  address=gr.address if isinstance(gr.address, str) else None)
    it["location_precision"] = {"name": "Address (OSM name match)", "reviewed": "Address (hand-checked match)", "fuzzy": "Address (unchecked match)"}.get(
        getattr(gr, "geo_match", None), "City only")
    ar = researched.get(r["Venue"].lower())
    if ar and "lat" not in it:   # address found by searching the web, then geocoded
        it.update(lat=float(ar["lat"]), lon=float(ar["lon"]), address=ar["address"], location_precision="Address (researched online)")
        if ar.get("source_url"): it["address_source"] = ar["source_url"]
        if ar.get("note"): it["address_note"] = ar["note"]
    sr = status.get(r["Venue"].lower())
    if sr is not None and sr.status:
        it["status"] = sr.status
        if sr.status_note: it["status_note"] = sr.status_note
        if sr.status_source: it["status_source"] = sr.status_source
    elif "Marked closed" in df.columns and pd.notna(r["Marked closed"]) and bool(r["Marked closed"]):
        it["status"], it["status_source"] = "Closed", "Marked [Closed] in the SF show list"
    elif gr is not None and osm_closed(gr.osm_tags, it["url"]):
        it["status"], it["status_source"] = "Closed", "OpenStreetMap lifecycle tag - verify"
    else:
        it["status"] = "Not yet checked"
    pr = pred.get(r["Venue"].lower())
    if pr and it["venue_type"] is None:
        it["predicted_type"] = pr["predicted_type"]
        it["prediction_confidence"] = round(float(pr["confidence"]), 3)
        it["type_combined"] = pr["predicted_type"]
        it["machine_labeled"] = True
        it["prediction_note"] = f'{float(pr["confidence"]):.0%} confident; runner-up {pr["runner_up"]} ({float(pr["runner_up_p"]):.0%})'
    it.setdefault("type_combined", it["venue_type"])
    # two outcomes only: open (incl. no closure reports, assumed-open campus/civic sites) or closed
    # (incl. renamed and no-current-record venues); the evidence note keeps the detail
    it["status"] = {"No closure reports": "Open", "Open (assumed)": "Open", "Closed (assumed)": "Closed",
                    "Renamed / now another venue": "Closed"}.get(it["status"], it["status"])
    if text.get(r["Venue"].lower()):
        it["text"] = text[r["Venue"].lower()]
    if crawl:
        it["searchable"] = crawl_label(crawl.get(r["Venue"].lower(), ""))
    items.append({k: v for k, v in it.items() if v is not None})

json.dump(items, open(a.out, "w"), ensure_ascii=False, indent=1)

# Enriched copy of the original spreadsheet with the new columns appended
enr = df.copy()
for col, key in [("Address", "address"), ("Address source", "address_source"), ("Latitude", "lat"), ("Longitude", "lon"),
                 ("Location precision", "location_precision"), ("Still open?", "status"), ("Status evidence", "status_note"), ("Status source", "status_source")]:
    enr[col] = [it.get(key) for it in items]
enr.to_excel(a.xlsx_out, index=False)
print(f"wrote {a.xlsx_out}")
print(f"wrote {len(items)} venues to {a.out}")
