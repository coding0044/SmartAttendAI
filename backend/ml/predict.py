from pathlib import Path
import joblib

MODEL=Path("saved_models/random_forest.joblib")

def predict_risk(features:dict):
    if not MODEL.exists():
        raise FileNotFoundError("Train the model first; saved model not found")
    bundle=joblib.load(MODEL)
    row=[[features[name] for name in bundle["features"]]]
    model=bundle["model"]
    prediction=model.predict(row)[0]
    probabilities=model.predict_proba(row)[0].tolist() if hasattr(model,"predict_proba") else None
    return {"risk_label":str(prediction),"probabilities":probabilities}
