from fastapi import APIRouter, UploadFile, File, HTTPException
from pydantic import BaseModel
import torch
import torch.nn as nn
from torchvision import transforms, models
from PIL import Image, UnidentifiedImageError
import io
import os
import json

router = APIRouter()

MODEL_DIR    = os.path.join(os.path.dirname(__file__), "..", "..", "ml_models")
MODEL_PATH   = os.path.join(MODEL_DIR, "disease_model.pth")
CLASSES_PATH = os.path.join(MODEL_DIR, "disease_classes.json")

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

_model = None
_classes = None

TRANSFORM = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])


def get_model():
    global _model, _classes
    if _model is None:
        if not os.path.exists(MODEL_PATH):
            raise HTTPException(status_code=503,
                detail="disease_model.pth not found in ml_models/. Train it with ml_training/train_disease_model.py.")
        if not os.path.exists(CLASSES_PATH):
            raise HTTPException(status_code=503,
                detail="disease_classes.json not found in ml_models/.")
        with open(CLASSES_PATH) as f:
            classes = json.load(f)

        # ResNet18 — lightweight and accurate enough for PlantVillage
        model = models.resnet18(weights=None)
        model.fc = nn.Linear(model.fc.in_features, len(classes))
        model.load_state_dict(torch.load(MODEL_PATH, map_location=DEVICE, weights_only=True))
        model.to(DEVICE).eval()
        _model, _classes = model, classes
    return _model, _classes


class DiseaseOutput(BaseModel):
    disease: str
    confidence: float
    top_3: list[dict]
    is_healthy: bool


@router.post("/detect_disease", response_model=DiseaseOutput)
async def detect_disease(file: UploadFile = File(...)):
    if not (file.content_type or "").startswith("image/"):
        raise HTTPException(status_code=400, detail="File must be an image.")

    contents = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(contents) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image too large (max 10 MB).")

    try:
        image = Image.open(io.BytesIO(contents)).convert("RGB")
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="Could not read the image. Upload a JPG or PNG.")

    model, classes = get_model()
    tensor = TRANSFORM(image).unsqueeze(0).to(DEVICE)

    with torch.no_grad():
        probabilities = torch.softmax(model(tensor), dim=1)[0]

    top = torch.topk(probabilities, 3)
    top_3 = [
        {"disease": classes[i], "probability": round(float(p), 4)}
        for p, i in zip(top.values.tolist(), top.indices.tolist())
    ]
    predicted_class = top_3[0]["disease"]

    return DiseaseOutput(
        disease=predicted_class,
        confidence=top_3[0]["probability"],
        top_3=top_3,
        is_healthy="healthy" in predicted_class.lower(),
    )
