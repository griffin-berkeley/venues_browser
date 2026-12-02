"""Predict a venue type for every unlabeled venue, using the HW3 classifier setup unchanged:
venue name only as the text, binary bag of words (unigrams, min_df=2, token pattern [A-Za-z0-9']+),
logistic regression (C=1.0, lbfgs). Trained on every venue that has a hand-assigned type.

Also reports 5-fold cross-validated accuracy on the labeled venues (same folds setup as HW3),
so the predictions come with a sense of how often this model is right.

Writes data/predicted_types.csv: Venue, Venue City, predicted_type, confidence, runner_up, runner_up_p
and data/predicted_types_summary.json (accuracy, majority baseline, counts per predicted type).
Run after merge_sf_list.py, before build_data.py.
"""
import json
from collections import Counter

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline

NGRAM_RANGE, MIN_DF, C, N_FOLDS, RANDOM_STATE = (1, 1), 2, 1.0, 5, 0

def make_model():
    return Pipeline([
        ("vec", CountVectorizer(lowercase=True, binary=True, ngram_range=NGRAM_RANGE, min_df=MIN_DF,
                                token_pattern=r"[A-Za-z0-9']+")),
        ("clf", LogisticRegression(C=C, solver="lbfgs", max_iter=10000)),
    ])

df = pd.read_excel("data/raw/venues_all.xlsx", dtype={"Venue": str}).drop_duplicates()
df["Venue"] = df["Venue"].astype(str).str.strip()
# festivals and one-off events are not venues (same exclusion list as build_data.py)
ex = set(pd.read_csv("data/raw/excluded_events.csv", dtype=str).Venue.str.strip().str.lower())
df = df[~df.Venue.str.lower().isin(ex)]
lab = df[df["Venue Type"].notna()].reset_index(drop=True)
unl = df[df["Venue Type"].isna()].reset_index(drop=True)

X, y = lab.Venue.to_list(), np.array(lab["Venue Type"].str.strip().to_list())
classes = np.unique(y)
n_splits = min(N_FOLDS, Counter(y).most_common()[-1][1])
cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=RANDOM_STATE)
cv_pred = classes[cross_val_predict(make_model(), X, y, cv=cv, method="predict_proba").argmax(axis=1)]
acc = float((cv_pred == y).mean())
majority_label, majority_n = Counter(y).most_common(1)[0]

model = make_model().fit(X, y)
P = model.predict_proba(unl.Venue.to_list())
order = np.argsort(-P, axis=1)
out = pd.DataFrame({
    "Venue": unl.Venue, "Venue City": unl["Venue City"],
    "predicted_type": model.classes_[order[:, 0]], "confidence": P[np.arange(len(P)), order[:, 0]].round(3),
    "runner_up": model.classes_[order[:, 1]], "runner_up_p": P[np.arange(len(P)), order[:, 1]].round(3),
}).sort_values("confidence", ascending=False)
out.to_csv("data/predicted_types.csv", index=False)

summary = {
    "model": "HW3 setup: venue name only, binary unigrams (min_df=2), logistic regression C=1.0",
    "trained_on": len(lab), "predicted": len(unl),
    "cv_accuracy": round(acc, 3), "cv_folds": n_splits,
    "majority_baseline": {"label": majority_label, "accuracy": round(majority_n / len(y), 3)},
    "predicted_counts": out.predicted_type.value_counts().to_dict(),
    "mean_confidence": round(float(out.confidence.mean()), 3),
}
json.dump(summary, open("data/predicted_types_summary.json", "w"), indent=1)
print(json.dumps(summary, indent=1))
