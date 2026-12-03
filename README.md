# Bay Area Music Venues — Faceted Browser

A static, scrolling faceted browser with BM25 search and a map over 283 Bay Area venues. The page is one filter state shown four ways:

1. **Hero** with statistics computed from the data.
2. **Venue-type cards**, with the residual categories (Other, Unlabeled) shown separately as dashed boxes.
3. **Map** (Leaflet, bundled in `vendor/`): each venue at its geocoded address (solid) or near its city centre if none was found (hollow), clustered when they overlap, with a region/city list beside it.
4. **Sidebar facets + search + results**, with a detail view per venue.

Clicking anything filters everything; a sticky dock shows the active filters from anywhere on the page. Map tiles (CARTO) and fonts (Google Fonts) need internet; everything else works offline.

## Run

```bash
python3 -m http.server 8000
```
Open http://localhost:8000. (Opening `index.html` directly won't work: browsers block `fetch` on `file://`.)

## Publish with GitHub Pages

Repository → Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`. The site appears at `https://<user>.github.io/<repo>/` with full map tiles.

## Data pipeline

```bash
pip install pandas openpyxl
python3 geocode.py                                      # addresses + coordinates (OSM Nominatim, ~15 min, cached/resumable)
python3 merge_sf_list.py                                # SF show list + collection -> data/raw/venues_all.xlsx
python3 classify_unlabeled.py                           # HW3 classifier -> data/predicted_types.csv (+ summary json)
python3 build_data.py                                   # -> data/items.json + data/bay_area_venues_enriched.xlsx
                                                        # (reads data/raw/venues_with_text.csv for search text if present)
```

| file | contents |
|---|---|
| `data/raw/bay_area_venues_combined.xlsx` | the hand-collected collection (name, city, sell cap, type, URL) |
| `data/raw/venues_with_text.csv` | crawler output from the BM25 notebook (status + page text per venue); drives search and the Searchable text facet |
| `data/raw/geocode_review.csv` | hand decisions on geocoder near-matches (accept / reject) |
| `data/raw/venue_status.csv` | **Still open?** per venue: `status`, `status_source`, `status_note`, `checked_on`. Edit this by hand, then rebuild. |
| `data/geocode.csv` | geocoder output per venue: address, lat/lon, OSM feature, and `geo_match` (`name` = OSM name matched, `fuzzy` = nearby result with a different name, check it; `none` = not found) |
| `data/bay_area_venues_enriched.xlsx` | the original spreadsheet plus Address, Latitude, Longitude, Location precision, Still open?, Status source |
| `data/items.json` | what the browser loads |

`build_data.py` drops exact-duplicate rows, treats a Sell Cap of 0 as unknown, maps each city to a region (`REGION` dict), and merges the geocode and status files. A venue with no status row is "Not yet checked"; one whose OSM feature carries a lifecycle tag (`disused:*`, `was:*`, `end_date`) is marked Closed with that source.

### How "Still open?" was checked (Dec 2026)

Every venue that is a business (clubs, bars, small rooms, theaters, event spaces, galleries, shops) was checked against news coverage, the venue's own website text (from the crawl) and ticketing/listing sites. Each finding, its evidence and a source URL are in `data/raw/status_research.csv`; `data/raw/venue_status.csv` holds the resulting status per venue:

| status | meaning |
|---|---|
| No closure reports | current shows/listings and no closure news; not a guarantee it is open |
| Closing or at risk | announced closure, demolition/sale threat, or reopening after a closure |
| Closed | news or the venue reports it closed (some rest only on listing sites; see the evidence) |
| Renamed / now another venue | the same room operates under another name |
| Open (assumed) | universities, campus venues, fraternity houses, civic theaters and public landmarks (parks, plazas, museums, stadiums, convention centers): reviewed and marked open by the project author, not searched |
| Unclear | conflicting or no coverage |

## Files

| file | role |
|---|---|
| `config.json` | site text, type cards (`typeCards.questions` can give each type a one-line prompt), map settings, facets, search fields, sort options, detail fields |
| `app.js` | facet engine and UI |
| `wave.js` | hero soundwave: bars react to cursor position and speed, click/tap sends a pulse; pauses off-screen, static under reduced motion |
| `stagedive.js` | fixed bottom banner: a line-drawn band plays while fans climb up from the pit and stage-dive, one per third of the page; plus squiggles under section labels |
| `bm25.js` | BM25 search, identical to the course notebook (tokenizer `[a-z0-9]+(?:'[a-z]+)?`, `idf = log(N/df)`, k1=1.2, b=0.75; document = venue name + crawled text) |
| `data/raw/excluded_events.csv` | festivals, fairs, party series and one-off events dropped from the collection (used by `classify_unlabeled.py` and `build_data.py`) |
| `hw3_confusions.py` | reruns the HW3 notebook setup on `data/raw/hw3_own_text_name_only.tsv` and lists the venues predicted "club" per true label → `data/hw3_club_confusions.json` |
| `holdout_test.py` | holds out 100 hand-labeled venues, trains the HW3 classifier on the rest and compares → `data/holdout_test.csv`, `data/holdout_test_summary.json` |
| `classify_unlabeled.py` | HW3 classifier (venue name, binary unigrams, logistic regression) trained on labeled venues; predicts a type for each unlabeled one. Needs `pip install scikit-learn` |
| `build_data.py` | spreadsheet + geocodes + status (+ crawled text) → `data/items.json` |
| `geocode.py` | Nominatim lookup, 1 request/s, cached in `data/geocode_cache.json` |
| `vendor/` | Leaflet 1.9.4 and Leaflet.markercluster 1.5.3 |
| `data/bay_counties.json` | county outlines (US Census, via us-atlas 3.0.1) drawn under the tiles, so the map still reads offline |

## Facet options (`config.json` → `facets[]`)

| key | meaning |
|---|---|
| `field`, `label`, `description` | column, display name, the principle shown under the heading |
| `multi`, `delimiter` | item may take several values (list, or a delimited string) |
| `hierarchy` | path separator, e.g. `"East Bay/Oakland"` with `"/"`; picking a child replaces its parent |
| `bins` | numeric ranges `[{"label","min","max"}]` (min inclusive, max exclusive) |
| `missingLabel` | residual bucket for items with no value, always listed last |
| `order` | `"count"` (default), `"alpha"`, or an explicit list for ordinal facets |
| `limit`, `collapsed`, `hideZero` | display options |

## Interaction model

- Values within a facet are OR'd; facets are AND'd.
- Counts are disjunctive (each facet's counts ignore its own selection); zero-count values stay visible, greyed out.
- Search and facets compose: the query sets the candidate pool, facets narrow it, counts follow the query.
- The full state (filters, query, sort, page) lives in the URL hash, so any view is a shareable link.
- Clicking a value in a venue's detail view browses by that value.

## Search vs. the BM25 notebook

The browser uses the notebook's exact BM25 formula, but it indexes all 283 venues (those without crawled text by name only), whereas the notebook indexed only the venues with crawled text. Collection statistics (N, document frequencies, average length) therefore differ, and so do some rankings: on the 10 evaluation queries, 6–10 of each top 10 are the same. Very short name-only documents get a length-normalization boost when a query word is in the name. The relevance judgments and precision@10 in the notebook refer to the notebook's index.

## Ideas saved for later

- **Text-message interludes between sections.** iMessage-style bubbles that play when scrolled into view
  (my message, "Delivered", typing dots, then the reply). The code is still in `app.js` (`renderChats`) and
  `style.css` (text-message interludes). The first conversation is stored in `config.json` under
  `chats_saved_for_later`; rename that key back to `chats` to switch it on.
- **Stage-dive banner.** Commented out in `index.html`; uncomment the banner block and the `stagedive.js` script tag.
