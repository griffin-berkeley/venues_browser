"""Rerun the HW3 classifier exactly as in the notebook (same file, settings and folds) and list, for each true
label, the venues the cross-validated model predicted as "club". Writes data/hw3_club_confusions.json.
Needs scikit-learn."""
import csv, json
from collections import Counter
import numpy as np, pandas as pd
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline

df = pd.read_csv("data/raw/hw3_own_text_name_only.tsv", sep="\t", names=["label", "text"], usecols=[0, 1],
                 quoting=csv.QUOTE_NONE, dtype=str).dropna().reset_index(drop=True)
df = pd.concat([g.sample(min(len(g), 500), random_state=0) for _, g in df.groupby("label")]).reset_index(drop=True)
model = Pipeline([("vec", CountVectorizer(lowercase=True, binary=True, ngram_range=(1, 1), min_df=2, token_pattern=r"[A-Za-z0-9']+")),
                  ("clf", LogisticRegression(C=1.0, solver="lbfgs", max_iter=10000))])
X, y = df.text.to_list(), np.array(df.label.to_list())
classes = np.unique(y)
cv = StratifiedKFold(n_splits=min(5, Counter(y).most_common()[-1][1]), shuffle=True, random_state=0)
probs = cross_val_predict(model, X, y, cv=cv, method="predict_proba")
df["pred"] = classes[probs.argmax(axis=1)]
df["p_club"] = probs[:, list(classes).index("club")]
print("accuracy", round(float((df.pred == df.label).mean()), 3))
out = {}
for lab, g in df.groupby("label"):
    hit = g[g.pred == "club"].sort_values("p_club", ascending=False)
    out[lab] = {"n": len(g), "names": hit.text.to_list()}
    print(f"{lab:20} {len(hit):3}/{len(g):3} = {len(hit)/len(g):.2f}")
json.dump(out, open("data/hw3_club_confusions.json", "w"), indent=1)
