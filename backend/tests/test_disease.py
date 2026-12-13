"""/api/detect_disease and /api/disease/crops with a tiny stand-in model (no weights needed)."""
import io

import pytest
import torch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from torchvision import transforms

from routes import disease

CLASSES = [{"crop": "rice", "disease": "blast"}, {"crop": "rice", "disease": "healthy"},
           {"crop": "wheat", "disease": "yellow rust"}, {"crop": "wheat", "disease": "healthy"}]


class FixedModel(torch.nn.Module):
    """Always returns the same logits: wheat yellow rust is the overall favourite."""
    def forward(self, x):
        return torch.tensor([[1.0, 0.0, 3.0, 0.5]]).repeat(len(x), 1)


@pytest.fixture
def client(monkeypatch):
    meta = {
        "classes": CLASSES, "crops": ["rice", "wheat"],
        "metrics": {"accuracy_within_crop": 93.1, "top3_within_crop": 99.0, "test_images": 100,
                    "per_crop": {"rice": {"n": 50, "within_crop": 90.0}}},
        "masks": {c: torch.tensor([k["crop"] == c for k in CLASSES]) for c in ("rice", "wheat")},
        "transform": transforms.Compose([transforms.Resize(32), transforms.CenterCrop(32), transforms.ToTensor()]),
    }
    monkeypatch.setattr(disease, "_state", {"model": FixedModel(), "meta": meta})
    app = FastAPI()
    app.include_router(disease.router, prefix="/api")
    return TestClient(app)


def jpeg():
    b = io.BytesIO()
    Image.new("RGB", (64, 48), (40, 140, 60)).save(b, "JPEG")
    return b.getvalue()


def post(client, crop=None, data=None, ctype="image/jpeg"):
    form = {"crop": crop} if crop is not None else {}
    return client.post("/api/detect_disease", files={"file": ("leaf.jpg", data or jpeg(), ctype)}, data=form)


def test_without_crop_picks_the_best_class_overall(client):
    r = post(client).json()
    assert (r["crop"], r["disease"], r["crop_given"], r["crop_match"]) == ("wheat", "yellow rust", False, None)
    assert len(r["top_3"]) == 3 and r["is_healthy"] is False


def test_with_crop_only_that_crops_classes_compete(client):
    r = post(client, crop="Rice").json()
    assert (r["crop"], r["disease"], r["crop_given"]) == ("rice", "blast", True)
    assert [p["crop"] for p in r["top_3"]] == ["rice", "rice"]          # only rice classes
    assert r["confidence"] == pytest.approx(torch.softmax(torch.tensor([1.0, 0.0]), 0)[0].item(), abs=1e-3)
    # the photo looks far more like wheat, so the rice match is low
    assert r["crop_match"] < disease.CROP_MATCH_WARN


def test_unknown_crop_and_bad_files_are_rejected(client):
    assert post(client, crop="mango").status_code == 400
    assert post(client, data=b"not an image").status_code == 400
    assert post(client, ctype="text/plain").status_code == 400


def test_crops_lists_classes_and_accuracy(client):
    r = client.get("/api/disease/crops").json()
    assert r["crops"][0] == {"crop": "rice", "diseases": ["blast", "healthy"], "accuracy": 90.0}
    assert r["crops"][1]["accuracy"] is None
    assert r["accuracy_within_crop"] == 93.1
