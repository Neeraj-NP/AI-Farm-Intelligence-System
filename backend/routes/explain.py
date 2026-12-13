from fastapi import APIRouter, HTTPException
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ValidationError
from typing import Literal
import joblib
import numpy as np
import warnings
import os

from . import crop as crop_route
from . import yield_pred as yield_route

router = APIRouter()

MODEL_DIR       = os.path.join(os.path.dirname(__file__), "..", "..", "ml_models")
CROP_RF_PATH    = os.path.join(MODEL_DIR, "crop_rf_model.pkl")
YIELD_RF_PATH   = os.path.join(MODEL_DIR, "yield_rf_model.pkl")

_cache = {}


def _load(key, path):
    if key not in _cache:
        if not os.path.exists(path):
            raise HTTPException(status_code=503, detail=f"Model file not found: {os.path.basename(path)}")
        _cache[key] = joblib.load(path)
    return _cache[key]


def _explainer(key, model):
    """TreeExplainer construction is slow for big forests — build once per model."""
    import shap
    ek = f"{key}_explainer"
    if ek not in _cache:
        _cache[ek] = shap.TreeExplainer(model)
    return _cache[ek]


class ExplainInput(BaseModel):
    model_type: Literal["crop", "yield"]
    features:   dict


class FeatureContribution(BaseModel):
    feature:    str
    value:      float
    shap_value: float
    direction:  str


class ExplainOutput(BaseModel):
    model_type:    str
    prediction:    str
    base_value:    float
    contributions: list[FeatureContribution]
    summary:       str


def _validate(schema, features: dict):
    """Validate the free-form features dict against the matching endpoint's schema."""
    try:
        return schema(**features)
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=jsonable_encoder(e.errors(include_url=False)))


def _extract_shap(explainer, shap_values, class_idx=None):
    """Handles every shap output format across versions."""
    sv = shap_values
    ev = explainer.expected_value

    if class_idx is not None:
        if isinstance(sv, list):
            shap_row = np.array(sv[class_idx])[0]
            base     = float(np.array(ev).flat[class_idx])
        else:
            arr = np.array(sv)
            if arr.ndim == 3:
                shap_row = arr[0, :, class_idx]
            elif arr.ndim == 2:
                shap_row = arr[:, class_idx]
            else:
                shap_row = arr[0]
            ev_arr = np.array(ev).flatten()
            base   = float(ev_arr[class_idx]) if len(ev_arr) > class_idx else float(ev_arr[0])
    else:
        arr      = np.array(sv)
        shap_row = arr[0] if arr.ndim == 2 else arr.flatten()
        base     = float(np.array(ev).flat[0])

    return shap_row.flatten(), base


@router.post("/explain_prediction", response_model=ExplainOutput)
def explain_prediction(data: ExplainInput):
    try:
        import shap  # noqa: F401
    except ImportError:
        raise HTTPException(status_code=500, detail="shap not installed.")

    if data.model_type == "crop":
        f = _validate(crop_route.CropInput, data.features)
        model = _load("crop_rf", CROP_RF_PATH)
        X = crop_route.build_features(f.nitrogen, f.phosphorus, f.potassium,
                                      f.temperature, f.humidity, f.ph, f.rainfall)
        prediction = model.predict(X)[0]
        class_idx  = model.classes_.tolist().index(prediction)
        pred_label = str(prediction)
    else:
        f = _validate(yield_route.YieldInput, data.features)
        model = _load("yield_rf", YIELD_RF_PATH)
        _, encoder, _ = yield_route.get_model()
        crop_match = yield_route.match_crop(encoder, f.crop)
        X = yield_route.build_features(float(encoder.transform([crop_match])[0]), f.year,
                                       f.rainfall, f.pesticide_use, f.temperature)
        pred_label = str(round(float(model.predict(X)[0]), 2))
        class_idx  = None

    explainer = _explainer(data.model_type, model)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        shap_values = explainer.shap_values(X)
    shap_vals, base_val = _extract_shap(explainer, shap_values, class_idx=class_idx)

    contributions = [
        FeatureContribution(
            feature=fname,
            value=round(float(X.iloc[0][fname]), 4),
            shap_value=round(float(shap_vals[i]), 4),
            direction="positive" if shap_vals[i] >= 0 else "negative",
        )
        for i, fname in enumerate(X.columns)
    ]
    contributions.sort(key=lambda c: abs(c.shap_value), reverse=True)

    top  = contributions[0]
    sign = "+" if top.shap_value >= 0 else ""
    summary = (f"The most influential factor was '{top.feature}' "
               f"({sign}{top.shap_value:.3f} impact on the prediction).")

    return ExplainOutput(
        model_type=data.model_type,
        prediction=pred_label,
        base_value=round(base_val, 4),
        contributions=contributions,
        summary=summary,
    )
