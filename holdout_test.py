"""Hold out 100 hand-labeled venues, train the HW3 classifier (venue name only, binary unigrams min_df=2,
logistic regression C=1.0) on the rest, and compare its guesses with the hand labels.
Stratified split with a fixed seed so the run is repeatable. Writes data/holdout_test.csv and data/holdout_test_summary.json."""
import json
from collections import Counter
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.pipeline import Pipeline

df = pd.read_excel("data/raw/venues_all.xlsx", dtype={"Venue": str}).drop_duplicates()
df["Venue"] = df["Venue"].astype(str).str.strip()
ex = set(pd.read_csv("data/raw/excluded_events.csv", dtype=str).Venue.str.strip().str.lower())
df = df[~df.Venue.str.lower().isin(ex) & df["Venue Type"].notna()].drop_duplicates("Venue").reset_index(drop=True)
df["label"] = df["Venue Type"].str.strip()
small = [k for k, n in Counter(df.label).items() if n < 2]          # stratifying needs 2+ per class
train, test = train_test_split(df, test_size=100, random_state=0, stratify=df.label.where(~df.label.isin(small), "rare"))
model = Pipeline([("vec", CountVectorizer(lowercase=True, binary=True, min_df=2, token_pattern=r"[A-Za-z0-9']+")),
                  ("clf", LogisticRegression(C=1.0, solver="lbfgs", max_iter=10000))]).fit(train.Venue, train.label)
P = model.predict_proba(test.Venue); cls = model.classes_
test = test.assign(predicted=cls[P.argmax(1)], confidence=P.max(1).round(3))
test["correct"] = test.predicted == test.label
test[["Venue", "Venue City", "label", "predicted", "confidence", "correct"]].sort_values(["correct", "confidence"], ascending=[True, False]) \
    .rename(columns={"label": "hand_label"}).to_csv("data/holdout_test.csv", index=False)
maj = train.label.value_counts().idxmax()
labs = sorted(df.label.unique())
summ = {"trained_on": len(train), "tested_on": len(test), "accuracy": round(float(test.correct.mean()), 3),
        "baseline": {"label": maj, "accuracy": round(float((test.label == maj).mean()), 3)},
        "report": classification_report(test.label, test.predicted, labels=labs, output_dict=True, zero_division=0),
        "confusion": {"labels": labs, "rows": confusion_matrix(test.label, test.predicted, labels=labs).tolist()}}
json.dump(summ, open("data/holdout_test_summary.json", "w"), indent=1)
print(f"trained on {len(train)}, tested on {len(test)}: accuracy {summ['accuracy']}  (always '{maj}': {summ['baseline']['accuracy']})")
for l in labs:
    r = summ["report"][l]; print(f"  {l:22} n={int(r['support']):3}  precision {r['precision']:.2f}  recall {r['recall']:.2f}")
print("predicted counts:", dict(Counter(test.predicted)))
print("most common mix-ups:", Counter(zip(test.label[~test.correct], test.predicted[~test.correct])).most_common(6))
