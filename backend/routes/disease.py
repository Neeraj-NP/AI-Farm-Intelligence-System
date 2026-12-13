"""Crop disease detection from a leaf photo.

Model: EfficientNet-B2 trained on Indian and public leaf-disease datasets
(ml_training/kaggle_disease/train_disease_india.py), 24 crops / 134 classes.
The farmer picks the crop, and the model then only chooses among that crop's
classes, which is far more accurate than guessing the crop too. If no crop is
given, all classes are used and the crop is guessed.
"""
import io
import json
import os
from typing import Optional

import torch
import torch.nn as nn
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel
from torchvision import models, transforms

router = APIRouter()

MODEL_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "ml_models")
MODEL_PATH = os.path.join(MODEL_DIR, "disease_india_model.pth")
CLASSES_PATH = os.path.join(MODEL_DIR, "disease_india_classes.json")
METRICS_PATH = os.path.join(MODEL_DIR, "disease_india_metrics.json")

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
CROP_MATCH_WARN = 0.35               # below this the photo hardly looks like the chosen crop

# Crops in the order the app offers them: India's main field crops first
CROP_ORDER = ["rice", "wheat", "cotton", "sugarcane", "maize", "soybean", "groundnut", "blackgram",
              "chilli", "tomato", "potato", "brinjal", "cauliflower", "cabbage", "radish", "capsicum",
              "garlic", "cucumber", "bean", "banana", "grape", "citrus", "apple", "coffee"]

_state = {}


def get_model():
    """(model, meta) where meta has classes, crops and the transform. Loaded once."""
    if "model" not in _state:
        if not (os.path.exists(MODEL_PATH) and os.path.exists(CLASSES_PATH)):
            raise HTTPException(status_code=503, detail="Disease model not found in ml_models/. "
                                "Train it with ml_training/kaggle_disease/run_kaggle.py.")
        with open(CLASSES_PATH) as f:
            meta = json.load(f)
        classes = meta["classes"]
        model = models.efficientnet_b2(weights=None)
        model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(classes))
        state = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
        model.load_state_dict({k: v.float() for k, v in state.items()})
        model.eval()
        crops = sorted({c["crop"] for c in classes}, key=lambda c: (CROP_ORDER.index(c) if c in CROP_ORDER else 99, c))
        metrics = {}
        if os.path.exists(METRICS_PATH):
            with open(METRICS_PATH) as f:
                metrics = json.load(f)
        _state.update(model=model, meta={
            "classes": classes, "crops": crops, "metrics": metrics,
            "masks": {c: torch.tensor([k["crop"] == c for k in classes]) for c in crops},
            "transform": transforms.Compose([
                transforms.Resize(meta.get("resize", 288)), transforms.CenterCrop(meta.get("img", 260)),
                transforms.ToTensor(), transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])]),
        })
    return _state["model"], _state["meta"]


class Prediction(BaseModel):
    crop: str
    disease: str
    probability: float


class DiseaseOutput(BaseModel):
    crop: str
    disease: str
    confidence: float
    is_healthy: bool
    crop_given: bool
    crop_match: Optional[float]      # how much the photo looks like the chosen crop (0-1)
    top_3: list[Prediction]


@router.get("/disease/crops")
def disease_crops():
    """Crops the model knows, their classes and test accuracy."""
    _, meta = get_model()
    m = meta["metrics"]
    per_crop = m.get("per_crop", {})
    return {
        "crops": [{"crop": c, "diseases": [k["disease"] for k in meta["classes"] if k["crop"] == c],
                   "accuracy": (per_crop.get(c) or {}).get("within_crop")} for c in meta["crops"]],
        "accuracy_within_crop": m.get("accuracy_within_crop"),
        "top3_within_crop": m.get("top3_within_crop"),
        "test_images": m.get("test_images"),
    }


@router.post("/detect_disease", response_model=DiseaseOutput)
async def detect_disease(file: UploadFile = File(...), crop: Optional[str] = Form(None)):
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image.")
    contents = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image too large (max 10 MB).")
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(contents))).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="Could not read the image. Upload a JPG or PNG.")

    model, meta = get_model()
    crop = (crop or "").strip().lower() or None
    if crop and crop not in meta["masks"]:
        raise HTTPException(status_code=400, detail=f"Unknown crop '{crop}'. Known: {', '.join(meta['crops'])}")

    with torch.no_grad():
        logits = model(meta["transform"](image).unsqueeze(0))[0]
    p_all = torch.softmax(logits, 0)
    crop_match = None
    if crop:
        mask = meta["masks"][crop]
        crop_match = round(float(p_all[mask].sum()), 4)
        probs = torch.softmax(logits.masked_fill(~mask, float("-inf")), 0)
    else:
        probs = p_all

    top = torch.topk(probs, min(3, int((probs > 0).sum())))
    classes = meta["classes"]
    top_3 = [Prediction(crop=classes[i]["crop"], disease=classes[i]["disease"], probability=round(float(p), 4))
             for p, i in zip(top.values.tolist(), top.indices.tolist())]
    best = top_3[0]
    return DiseaseOutput(crop=best.crop, disease=best.disease, confidence=best.probability,
                         is_healthy=best.disease == "healthy", crop_given=crop is not None,
                         crop_match=crop_match, top_3=top_3)
