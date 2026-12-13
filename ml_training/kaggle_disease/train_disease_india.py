"""Train the crop disease model for Indian crops on a Kaggle GPU.

Runs as a Kaggle script kernel (see run_kaggle.py, which pushes it, waits and
downloads the results). The datasets it reads are attached to the kernel:

  harisri2005/plant-disease-processed   Master Plant Disease Dataset (MIT): Paddy Doctor
                                        rice (Tamil Nadu), Multi-Crop Tamil Nadu (chilli,
                                        groundnut, banana, radish, cauliflower),
                                        Sugarcane Maharashtra, Blackgram, PlantDoc,
                                        PlantSeg and PlantVillage, de-duplicated
  kushagra3204/wheat-plant-diseases     Wheat field photos, 15 classes (CC0)
  sabuktagin/dataset-for-cotton-leaf-disease-detection   SAR-CLD-2024 cotton, originals only
  seroshkarim/cotton-leaf-disease-dataset                cotton, 4 classes
  kamal01/top-agriculture-crop-disease  rice, wheat and sugarcane classes only (CC0)
  nirmalsankalana/sugarcane-leaf-disease-dataset  full Maharashtra sugarcane set (CC0),
                                        used instead of the master dataset's partial copy

Exact duplicate files (same bytes) are removed, so no test image is also a
training image.

Labels from all sources are mapped to one (crop, disease) list. The app asks
the farmer for the crop first, so accuracy is reported "within the crop" (the
model only chooses among that crop's classes) as well as over all classes.

Outputs in /kaggle/working:
  disease_india_model.pth     EfficientNet-B2 weights (fp16 state_dict)
  disease_india_classes.json  [{"crop", "disease"}...] in model output order, + image settings
  disease_india_metrics.json  test accuracy per crop, per source, per class
  manifest_counts.csv         images per class and split

Kaggle's output file host is not reachable from every network, so the small
JSON results and the model (base64) are also written to the log between
markers; run_kaggle.py rebuilds the files from the log when needed.
"""
import base64
import hashlib
import csv
import json
import os
import random
import re
import time
from collections import Counter, defaultdict
from multiprocessing import Pool

MANIFEST_ONLY = False     # run_kaggle.py --manifest sets this to True (CPU dry run)
SEED = 42
IMG = 260                 # training / inference crop
RESIZE = 288              # eval: resize short side, then centre-crop IMG
CACHE_SIDE = 320          # images are pre-shrunk once to this short side
MIN_IMAGES = 40           # drop classes with fewer images than this (all splits)
EPOCHS = 12
BATCH = 48
LR = 4e-4
EPOCH_SAMPLES = 40000     # images drawn per epoch (class-balanced sampling)

IN = "/kaggle/input"
OUT = "/kaggle/working"
CACHE = "/tmp/cache"
IMG_EXT = (".jpg", ".jpeg", ".png", ".bmp", ".webp")

# Crops kept (others in the sources are mostly temperate fruit / vegetables)
CROP_NAMES = {
    "paddy": "rice", "rice": "rice", "wheat": "wheat", "corn": "maize", "maize": "maize",
    "cotton": "cotton", "sugarcane": "sugarcane", "potato": "potato", "tomato": "tomato",
    "chilli": "chilli", "groundnut": "groundnut", "soybean": "soybean", "blackgram": "blackgram",
    "banana": "banana", "cauliflower": "cauliflower", "cabbage": "cabbage", "radish": "radish",
    "eggplant": "brinjal", "bell pepper": "capsicum", "grape": "grape", "grapevine": "grape",
    "apple": "apple", "citrus": "citrus", "orange": "citrus", "garlic": "garlic", "ginger": "ginger",
    "cucumber": "cucumber", "coffee": "coffee", "bean": "bean",
}

# Disease name clean-up, per crop: raw (after generic clean-up) -> name used
SYNONYMS = {
    "*": {"healthy leaf": "healthy", "fresh leaf": "healthy", "downey mildew": "downy mildew",
          "leafcurl": "leaf curl", "leafspot": "leaf spot", "blackrot": "black rot", "insectpest": "insect pest"},
    "rice": {"bacterial leaf blight": "bacterial blight", "leaf blast": "blast", "rice blast": "blast",
             "brownspot": "brown spot", "rice sheath blight": "sheath blight"},
    "wheat": {"brown rust": "leaf rust", "black rust": "stem rust", "stripe rust": "yellow rust",
              "mildew": "powdery mildew", "septoria blotch": "septoria", "fusarium head blight": "head scab",
              "loose smut": "smut", "bacterial leaf streak": "black chaff",
              "bacterial leaf streak black chaff": "black chaff", "septoria blotch blotch": "septoria",
              "septoria blotchseptoria": "septoria"},
    "cotton": {"fussarium wilt": "fusarium wilt", "curl virus": "leaf curl virus",
               "leaf hopper jassids": "jassids", "leaf redding": "leaf reddening"},
    "maize": {"rust": "common rust", "common rust": "common rust", "leaf blight": "northern leaf blight",
              "cercospora leaf spot gray leaf spot": "gray leaf spot"},
    "tomato": {"bacterial leaf spot": "bacterial spot", "spider mites two spotted spider mite": "spider mites"},
    "sugarcane": {"yellow": "yellow leaf", "redrot": "red rot"},
    "apple": {"apple rust": "rust", "cedar apple rust": "rust", "apple scab": "scab"},
    "capsicum": {"bacterial spot": "bacterial spot"},
    "groundnut": {"early rust": "rust"},
    "banana": {"black leaf streak banana black sigatoka": "black leaf streak", "panama disease": "panama",
               "cordana leaf spot": "cordana"},
    "chilli": {"yellowish": "yellowing"},
}

SEARCH_WORDS = re.compile(r"\b(bing|google|baidu)\b")


def clean_disease(crop: str, raw: str) -> str:
    s = raw.lower().replace("_", " ")
    s = SEARCH_WORDS.sub(" ", s)
    s = re.sub(r"\(.*?\)|\(\)", " ", s)              # "(black chaff)", "()"
    s = re.sub(r"black chaff$", " ", s) if "leaf streak" in s else s
    s = re.sub(r"[^a-z ]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    for w in (crop, "corn", "paddy", "bell pepper", "grapevine", "eggplant", "orange"):
        if s.startswith(w + " "):
            s = s[len(w) + 1:]
    s = re.sub(r"\s+(test|valid|test valid)$", "", s)
    s = SYNONYMS["*"].get(s, s)
    return SYNONYMS.get(crop, {}).get(s, s)


def crop_key(raw: str):
    return CROP_NAMES.get(re.sub(r"\s+", " ", raw.lower().replace("_", " ")).strip())


def find(*parts):
    """First existing path under /kaggle/input that ends with the given parts."""
    tail = os.path.join(*parts)
    for dp, dn, fn in os.walk(IN):
        if dp.endswith(tail):
            return dp
    return None


def folder_items(root, crop, source, split=None):
    """Images in class sub-folders of root."""
    items = []
    for cls in sorted(os.listdir(root)):
        d = os.path.join(root, cls)
        if not os.path.isdir(d):
            continue
        for f in sorted(os.listdir(d)):
            if f.lower().endswith(IMG_EXT):
                items.append({"path": os.path.join(d, f), "crop": crop,
                              "disease": clean_disease(crop, cls), "source": source, "split": split})
    return items


def build_manifest():
    rows = []
    # 1. Master dataset (has its own de-duplicated train/val/test split)
    meta = find("outputs", "outputs")
    img_root = find("master_images", "master_images")
    for split, name in (("train", "train_split.csv"), ("val", "val_split.csv"), ("test", "test_split.csv")):
        with open(os.path.join(meta, name), encoding="utf-8") as f:
            for r in csv.DictReader(f):
                crop_raw, _, dis = r["canonical_class"].partition(" - ")
                crop = crop_key(crop_raw)
                if not crop:
                    continue
                src = r["source_dataset"].split("/")[0]
                if src.startswith("Sugarcane"):
                    continue          # the full set is added below
                rows.append({"path": os.path.join(img_root, r["image_path"]), "crop": crop,
                             "disease": clean_disease(crop, dis), "source": src, "split": split})
    # 2. Wheat field photos (own train/valid/test folders)
    wheat = find("wheat-plant-diseases", "data")
    for split, sub in (("train", "train"), ("val", "valid"), ("test", "test")):
        rows += folder_items(os.path.join(wheat, sub), "wheat", "WheatPlantDiseases", split)
    # 3. Cotton: SAR-CLD originals (not the augmented copies) and the 4-class set
    rows += folder_items(find("Original Dataset", "Original Dataset"), "cotton", "SAR-CLD-2024")
    rows += folder_items(find("cotton-leaf-disease-dataset", "cotton"), "cotton", "CottonLeafDisease")
    # 4. Sugarcane, Maharashtra (full set)
    sug = find("sugarcane-leaf-disease-dataset")
    sub = [d for d in os.listdir(sug) if os.path.isdir(os.path.join(sug, d))]
    if len(sub) == 1 and not any(f.lower().endswith(IMG_EXT) for f in os.listdir(os.path.join(sug, sub[0]))):
        sug = os.path.join(sug, sub[0])            # data may sit one folder down
    rows += folder_items(sug, "sugarcane", "SugarcaneMaharashtra")
    # 5. Rice / wheat / sugarcane classes of "Top Agriculture Crop Disease India"
    top = find("top-agriculture-crop-disease", "Crop Diseases")
    for cls in sorted(os.listdir(top)):
        crop_raw, dis = re.split(r"_+", cls, maxsplit=1)      # "Rice___Brown_Spot", "Sugarcane_Red Rot"
        crop = crop_key(crop_raw)
        if crop not in ("rice", "wheat", "sugarcane"):
            continue
        d = os.path.join(top, cls)
        rows += [{"path": os.path.join(d, f), "crop": crop, "disease": clean_disease(crop, dis),
                  "source": "TopAgriIndia", "split": None}
                 for f in sorted(os.listdir(d)) if f.lower().endswith(IMG_EXT)]

    # Remove exact duplicate files (keep the first; sources with fixed splits come first)
    with Pool(os.cpu_count()) as p:
        digests = p.map(_md5, [r["path"] for r in rows], chunksize=64)
    seen, uniq = set(), []
    for r, h in zip(rows, digests):
        if h not in seen:
            seen.add(h)
            uniq.append(r)
    print(f"Removed {len(rows) - len(uniq)} duplicate files")
    rows = uniq

    # Random 70/15/15 split for sources without one
    rng = random.Random(SEED)
    for r in rows:
        if r["split"] is None:
            x = rng.random()
            r["split"] = "train" if x < 0.7 else "val" if x < 0.85 else "test"
    # Some sources ship a class in train only (e.g. 9 wheat classes): split those
    # ourselves, or they would never be validated or tested.
    groups = defaultdict(list)
    for r in rows:
        groups[(r["crop"], r["disease"], r["source"])].append(r)
    for g in groups.values():
        if not any(r["split"] != "train" for r in g):
            for r in g:
                x = rng.random()
                r["split"] = "train" if x < 0.7 else "val" if x < 0.85 else "test"

    # Drop small classes
    n = Counter((r["crop"], r["disease"]) for r in rows)
    keep = {k for k, v in n.items() if v >= MIN_IMAGES}
    dropped = sorted((k, v) for k, v in n.items() if k not in keep)
    rows = [r for r in rows if (r["crop"], r["disease"]) in keep]
    # Crops need at least two classes to be useful
    per_crop = defaultdict(set)
    for r in rows:
        per_crop[r["crop"]].add(r["disease"])
    rows = [r for r in rows if len(per_crop[r["crop"]]) >= 2]
    return rows, dropped


def write_counts(rows, dropped):
    c = Counter((r["crop"], r["disease"], r["split"]) for r in rows)
    src = defaultdict(Counter)
    for r in rows:
        src[(r["crop"], r["disease"])][r["source"]] += 1
    classes = sorted({(r["crop"], r["disease"]) for r in rows})
    with open(os.path.join(OUT, "manifest_counts.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["crop", "disease", "train", "val", "test", "sources"])
        for k in classes:
            w.writerow([*k, c[(*k, "train")], c[(*k, "val")], c[(*k, "test")],
                        "; ".join(f"{s}:{v}" for s, v in src[k].most_common())])
    print(f"{len(rows)} images, {len(classes)} classes, {len({k[0] for k in classes})} crops")
    for k in classes:
        print(f"  {k[0]:12s} {k[1]:32s} train {c[(*k, 'train')]:5d}  val {c[(*k, 'val')]:4d}  test {c[(*k, 'test')]:4d}"
              f"   {dict(src[k])}")
    print("Dropped (too few images):", dropped)
    return classes


def _md5(path):
    with open(path, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def emit(name, data: bytes):
    """Write a file into the log as base64 between markers (see run_kaggle.py)."""
    b = base64.b64encode(data).decode()
    print(f"@@FILE {name} {len(b)}", flush=True)
    for i in range(0, len(b), 8000):
        print(b[i:i + 8000], flush=True)
    print(f"@@END {name}", flush=True)


def _shrink(args):
    src, dst = args
    if os.path.exists(dst):
        return True
    from PIL import Image, ImageOps
    try:
        im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        w, h = im.size
        s = CACHE_SIDE / min(w, h)
        if s < 1:
            im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.BILINEAR)
        im.save(dst, "JPEG", quality=92)
        return True
    except Exception:
        return False


def main():
    t0 = time.time()
    rows, dropped = build_manifest()
    classes = write_counts(rows, dropped)
    if MANIFEST_ONLY:
        with open(os.path.join(OUT, "manifest_counts.csv"), "rb") as f:
            emit("manifest_counts.csv", f.read())
        return

    import numpy as np
    import torch
    import torch.nn as nn
    from PIL import Image
    from torch.utils.data import DataLoader, Dataset, WeightedRandomSampler
    from torchvision import models, transforms

    torch.manual_seed(SEED)
    os.makedirs(CACHE, exist_ok=True)
    for i, r in enumerate(rows):
        r["cache"] = os.path.join(CACHE, f"{i}.jpg")
    with Pool(os.cpu_count()) as p:
        ok = p.map(_shrink, [(r["path"], r["cache"]) for r in rows], chunksize=64)
    bad = sum(not x for x in ok)
    rows = [r for r, x in zip(rows, ok) if x]
    print(f"Cached images in {time.time() - t0:.0f}s ({bad} unreadable skipped)")

    idx = {k: i for i, k in enumerate(classes)}
    crop_of = [k[0] for k in classes]
    crops = sorted(set(crop_of))
    crop_mask = {c: torch.tensor([co == c for co in crop_of]) for c in crops}
    for r in rows:
        r["y"] = idx[(r["crop"], r["disease"])]

    norm = transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
    t_train = transforms.Compose([
        transforms.RandomResizedCrop(IMG, scale=(0.35, 1.0)),
        transforms.RandomHorizontalFlip(), transforms.RandomVerticalFlip(),
        transforms.RandomRotation(20),
        transforms.ColorJitter(0.3, 0.3, 0.3, 0.03),
        transforms.ToTensor(), norm])
    t_eval = transforms.Compose([transforms.Resize(RESIZE), transforms.CenterCrop(IMG),
                                 transforms.ToTensor(), norm])

    class DS(Dataset):
        def __init__(self, items, tf):
            self.items, self.tf = items, tf
        def __len__(self):
            return len(self.items)
        def __getitem__(self, i):
            r = self.items[i]
            return self.tf(Image.open(r["cache"]).convert("RGB")), r["y"]

    split = {s: [r for r in rows if r["split"] == s] for s in ("train", "val", "test")}
    n_cls = Counter(r["y"] for r in split["train"])
    weights = [n_cls[r["y"]] ** -0.5 for r in split["train"]]      # soften class imbalance
    sampler = WeightedRandomSampler(weights, num_samples=min(EPOCH_SAMPLES, len(weights)), replacement=True)
    workers = os.cpu_count()
    dl_train = DataLoader(DS(split["train"], t_train), batch_size=BATCH, sampler=sampler,
                          num_workers=workers, pin_memory=True, drop_last=True, persistent_workers=True)
    dl = {s: DataLoader(DS(split[s], t_eval), batch_size=96, num_workers=workers, pin_memory=True)
          for s in ("val", "test")}

    dev = torch.device("cuda")
    print("GPU:", torch.cuda.get_device_name(0))
    model = models.efficientnet_b2(weights=models.EfficientNet_B2_Weights.IMAGENET1K_V1)
    model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(classes))
    model.to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=LR, weight_decay=0.05)
    steps = EPOCHS * len(dl_train)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=LR, total_steps=steps, pct_start=0.08)
    loss_fn = nn.CrossEntropyLoss(label_smoothing=0.1)
    scaler = torch.amp.GradScaler()

    def predict(loader):
        model.eval()
        out, ys = [], []
        with torch.no_grad(), torch.autocast("cuda", dtype=torch.float16):
            for x, y in loader:
                out.append(model(x.to(dev, non_blocking=True)).float().cpu())
                ys.append(y)
        return torch.cat(out), torch.cat(ys)

    def masked(logits, items):
        """Logits restricted to each image's own crop (what the app does)."""
        m = torch.stack([crop_mask[r["crop"]] for r in items])
        return logits.masked_fill(~m, float("-inf"))

    best, best_state = -1, None
    for ep in range(EPOCHS):
        model.train()
        t1, tot, n = time.time(), 0.0, 0
        for x, y in dl_train:
            x, y = x.to(dev, non_blocking=True), y.to(dev, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            with torch.autocast("cuda", dtype=torch.float16):
                loss = loss_fn(model(x), y)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            sched.step()
            tot += loss.item() * len(y)
            n += len(y)
        lv, yv = predict(dl["val"])
        acc = (lv.argmax(1) == yv).float().mean().item()
        acc_crop = (masked(lv, split["val"]).argmax(1) == yv).float().mean().item()
        print(f"epoch {ep + 1}/{EPOCHS}  loss {tot / n:.3f}  val acc {acc * 100:.2f}%  "
              f"within crop {acc_crop * 100:.2f}%  ({time.time() - t1:.0f}s)", flush=True)
        if acc_crop > best:
            best, best_state = acc_crop, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

    model.load_state_dict(best_state)
    lt, yt = predict(dl["test"])
    pm = masked(lt, split["test"])
    p_all, p_crop = lt.argmax(1), pm.argmax(1)
    top3 = pm.topk(3, dim=1).indices
    yt_np = yt.numpy()

    def acc_of(sel, pred):
        sel = np.asarray(sel)
        return round(float((pred.numpy()[sel] == yt_np[sel]).mean() * 100), 2) if sel.any() else None

    test_items = split["test"]
    metrics = {
        "test_images": len(test_items), "classes": len(classes), "crops": len(crops),
        "accuracy_all_classes": acc_of([True] * len(test_items), p_all),
        "accuracy_within_crop": acc_of([True] * len(test_items), p_crop),
        "top3_within_crop": round(float((top3 == yt[:, None]).any(1).float().mean() * 100), 2),
        "per_crop": {}, "per_source": {}, "per_class": {},
    }
    for c in crops:
        sel = [r["crop"] == c for r in test_items]
        metrics["per_crop"][c] = {"n": int(sum(sel)), "within_crop": acc_of(sel, p_crop)}
    for s in sorted({r["source"] for r in test_items}):
        sel = [r["source"] == s for r in test_items]
        metrics["per_source"][s] = {"n": int(sum(sel)), "within_crop": acc_of(sel, p_crop)}
    conf = defaultdict(Counter)
    for r, p in zip(test_items, p_crop.tolist()):
        conf[r["y"]][p] += 1
    for k, i in idx.items():
        sel = [r["y"] == i for r in test_items]
        wrong = [(classes[j][1], v) for j, v in conf[i].most_common() if j != i][:2]
        metrics["per_class"][f"{k[0]} / {k[1]}"] = {"n": int(sum(sel)), "recall": acc_of(sel, p_crop),
                                                   "confused_with": wrong}
    print(json.dumps({k: v for k, v in metrics.items() if k != "per_class"}, indent=1))

    model.half()
    torch.save(model.state_dict(), os.path.join(OUT, "disease_india_model.pth"))
    with open(os.path.join(OUT, "disease_india_classes.json"), "w") as f:
        json.dump({"arch": "efficientnet_b2", "img": IMG, "resize": RESIZE,
                   "classes": [{"crop": c, "disease": d} for c, d in classes]}, f, indent=1)
    with open(os.path.join(OUT, "disease_india_metrics.json"), "w") as f:
        json.dump(metrics, f, indent=1)
    for name in ("disease_india_classes.json", "disease_india_metrics.json", "manifest_counts.csv",
                 "disease_india_model.pth"):
        with open(os.path.join(OUT, name), "rb") as f:
            emit(name, f.read())
    print(f"Done in {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
