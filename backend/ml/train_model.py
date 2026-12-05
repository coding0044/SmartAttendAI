"""
Starter training script for attendance-risk classification.
Expected CSV columns:
classes_conducted, classes_attended, classes_missed, attendance_percentage, risk_label

Collect sufficient authorized historical data before training.
"""
import pandas as pd
from pathlib import Path
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.tree import DecisionTreeClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report
import joblib

DATA=Path("dataset/attendance_training.csv")
OUT=Path("saved_models")
FEATURES=["classes_conducted","classes_attended","classes_missed","attendance_percentage"]
TARGET="risk_label"

def main():
    if not DATA.exists():
        raise SystemExit(f"Dataset not found: {DATA}")
    df=pd.read_csv(DATA)
    missing=set(FEATURES+[TARGET])-set(df.columns)
    if missing: raise ValueError(f"Missing columns: {sorted(missing)}")
    X=df[FEATURES]; y=df[TARGET]
    if y.nunique()<2: raise ValueError("Need at least two target classes")
    X_train,X_test,y_train,y_test=train_test_split(
        X,y,test_size=0.2,random_state=42,stratify=y
    )
    models={
        "logistic_regression":make_pipeline(SimpleImputer(),StandardScaler(),LogisticRegression(max_iter=1000)),
        "decision_tree":make_pipeline(SimpleImputer(),DecisionTreeClassifier(random_state=42)),
        "random_forest":make_pipeline(SimpleImputer(),RandomForestClassifier(n_estimators=200,random_state=42,class_weight="balanced"))
    }
    OUT.mkdir(exist_ok=True)
    for name,model in models.items():
        model.fit(X_train,y_train)
        print(f"\\n{name}\\n",classification_report(y_test,model.predict(X_test)))
        joblib.dump({"model":model,"features":FEATURES},OUT/f"{name}.joblib")

if __name__=="__main__": main()
