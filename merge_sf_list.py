"""Fold the SF show list (one row per show, data/raw/venues_classification_sf_1.csv) into the venue collection.

- collapses shows to one row per venue (leading &/# markers and "[Closed]" stripped from names)
- Sell Cap = median of the non-zero caps listed for that venue's shows
- matches venues already in the collection (normalized name, plus the hand-checked MATCH table below)
- writes data/raw/venues_all.xlsx = original collection + new venues, with "List source" and "Shows listed"
  and data/raw/sf_list_matches.csv so every merge decision can be reviewed
"""
import re, pandas as pd

ORIG, SF = "data/raw/bay_area_venues_combined.xlsx", "data/raw/venues_classification_sf_1.csv"
# SF-list name -> existing collection name (checked by hand; events/rooms folded into their venue)
MATCH = {
    "Cal Academy of Sciences": "California Academy of Sciences",
    "California Academy of Sciences - Nightlife Live": "California Academy of Sciences",
    "Danzhaus Warehouse": "Danzhaus", "Gingerbread Haus (Danzhaus)": "Danzhaus",
    "Fort Mason - Festival Pavilion": "Fort Mason Festival Pavillion",
    "Fort Mason Center/Landmark Bldg": "Fort Mason Center",
    "Gold Gate Park": "Golden Gate Park", "Golden Gate Park/Sharon Meadow": "Golden Gate Park",
    "Gray Area Art & Technology Theater": "Gray Area Art & Technology",
    "Popscene at Rickshaw Stop": "Rickshaw Stop", "&Popscene SF": "Rickshaw Stop",
    "Arcade temple": "Temple Nightclub", "Mighty's Block": "Mighty",
    "Galleria Design Center": "San Francisco Design Center",
    "Monument Series - Budweiser Made in America Crissy Field": "Crissy Field",
    "San Francisco Symphony": "Davies Symphony Hall", "Popscene": "Rickshaw Stop",
    "AT&T Park": "Oracle Park", "Yerba Buena Center for the Arts": "YBCA Forum and Galleries",
    "Nourse Auditorium": "Nourse Theater", "Utah Saloon LLC.": "Hotel Utah", "Galleria": "San Francisco Design Center",
}
# new venues listed under several names -> one canonical name (stages/tents folded into their festival)
SAME = {
    "1192 Folsom": "F8 / 1192 Folsom", "Hardly Strictly Bluegrass Festival": "Hardly Strictly Bluegrass",
    "Annex 1 - San Francisco State University": "San Francisco State University - Annex",
    "The Village 969": "The Village", "The Sub": "SUB-Mission", "The New Blk": "NWBLK", "60 6ix": "60 6th Street", "60 6th STREET": "60 6th Street",
    "Sea Of Dreams NYE": "Sea Of Dreams Festival", "Levi's Private In-Store Party": "Levi's Store SF",
    **{k: "Outside Lands Music & Arts Festival" for k in [
        "GastroMagic Stage @ Outside Lands", "Google Chromecast tent @ Outside Lands", "Chromecast Castland Tent (OSL)",
        "SPIN Media Tent @ Outside Lands", "SPIN Stage at the Toyota Tent at Outside Lands", "Soundwave Tent at Outside Lands",
        "StubHub #NoMoFOMO Lounge at Outside Lands Festival", "StubHub's #NoMoFoMo Tent at Outside Lands", "Panhandle Stage"]},
}
# one-off events (a single launch, party, pop-up, reunion or race), not venues: left out of the collection
ONE_OFF = {"BOO! San Francisco", "Brooklyn Circus Stage at Fillmore Street Jazz Festival", "Deadly Disco", "Dreamforce Plaza",
    "Google Glass Basecamp", "Heineken Dome", "Lick-Wilmerding High School Reunion", "NOTCH Private Party", "No Barriers Summit",
    "Real Future of Sound @ Innovation Hanger", "Rock 'N' Roll San Francisco 1/2 Marathon", "SFAI Concentrate",
    "Streets of San Francisco New Years Eve", "Super Bowl City", "Uber x Spotify Launch - SF", 'Yahoo! "On The Road"'}
def clean(v): return re.sub(r"\s+", " ", re.sub(r"\[.*?\]", "", re.sub(r"^[&#]+", "", v))).strip()
def norm(s):
    s = clean(s).lower()
    s = re.sub(r"\b(the|sf|san francisco|nightclub|club|music hall|bar|lounge)\b", "", s)
    return re.sub(r"[^a-z0-9]", "", s)

orig = pd.read_excel(ORIG, dtype={"Venue": str})
orig.columns = [c.strip() for c in orig.columns]
by_key = {}
for v in orig.Venue.astype(str).str.strip():
    by_key.setdefault(norm(v), v)

sf = pd.read_csv(SF, dtype={"Venue": str})
sf["raw"] = sf.Venue.astype(str).str.strip()
sf["target"] = [MATCH.get(r) or MATCH.get(clean(r)) or by_key.get(norm(r)) for r in sf.raw]
sf["vname"] = sf.raw.map(clean).map(lambda n: SAME.get(n, n))
sf["closed"] = sf.raw.str.contains(r"\[closed\]", case=False)

rows, matches = [], []
for key, g in sf.groupby(sf.target.fillna("") + "|" + sf.vname.map(norm)):
    target = g.target.iloc[0] if isinstance(g.target.iloc[0], str) else ""
    caps = g["Sell Cap"][g["Sell Cap"] > 0]
    name = target or g.vname.value_counts().index[0]
    matches.append({"SF list name(s)": " ; ".join(sorted(set(g.raw))), "Shows": len(g),
                    "Matched to": target or "", "Action": "merged into existing" if target else "added"})
    if not target and name in ONE_OFF:
        matches[-1]["Action"] = "removed (one-off event)"
        continue
    if not target:
        rows.append({"Venue": name, "Venue City": "San Francisco", "Sell Cap": float(caps.median().round()) if len(caps) else None,
                     "Venue Type": None, "Webpage URL": None, "List source": "SF show list",
                     "Shows listed": len(g), "Marked closed": bool(g.closed.any())})

shows = sf.groupby(sf.target.fillna(sf.vname)).size()
orig["List source"] = ["Original collection + SF show list" if v in shows.index else "Original collection" for v in orig.Venue.astype(str).str.strip()]
orig["Shows listed"] = [int(shows.get(v.strip(), 0)) for v in orig.Venue.astype(str)]
orig["Marked closed"] = False
new = pd.DataFrame(rows).sort_values("Venue")
out = pd.concat([orig, new], ignore_index=True)
out.to_excel("data/raw/venues_all.xlsx", index=False)
pd.DataFrame(matches).sort_values(["Action", "Matched to", "SF list name(s)"]).to_csv("data/raw/sf_list_matches.csv", index=False)
m = pd.DataFrame(matches)
print(f"SF list: {len(sf)} show rows, {sf.vname.nunique()} names -> {len(m)} venues; "
      f"{(m.Action == "merged into existing").sum()} merged into existing, {(m.Action.str.startswith("removed")).sum()} one-off events removed ({m['Matched to'].replace('', None).nunique()} existing venues), {len(new)} new")
print(f"wrote data/raw/venues_all.xlsx ({len(out)} rows)")
