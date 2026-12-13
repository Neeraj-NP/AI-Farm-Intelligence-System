"""Run train_disease_india.py on a Kaggle GPU and fetch the trained model.

Needs the Kaggle CLI (pip install kaggle) and an API token in
~/.kaggle/kaggle.json, on an account that is phone-verified (GPU + internet).

  python ml_training/kaggle_disease/run_kaggle.py             # train (T4 GPU, ~1 h)
  python ml_training/kaggle_disease/run_kaggle.py --manifest  # CPU dry run: class counts only
  python ml_training/kaggle_disease/run_kaggle.py --fetch     # only download the last run's results
  python ml_training/kaggle_disease/run_kaggle.py --dataset <user>/krishi-buddy-disease-model

Results are saved to ml_models/ (model, classes, metrics) and the run log to
ml_training/kaggle_disease/last_run.log.

The run's output files are served from www.kaggleusercontent.com, which some
networks cannot reach. The script therefore also writes them into the log as
base64, but the API returns only the last ~1.7 MB of a log, which fits the
classes, metrics and counts but not the 16 MB model. If the model does not
arrive: on the notebook's Output tab choose "New Dataset", then fetch it with
--dataset (dataset downloads come from storage.googleapis.com).
"""
import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
SCRIPT = os.path.join(HERE, "train_disease_india.py")
DATASETS = [
    "harisri2005/plant-disease-processed",
    "kushagra3204/wheat-plant-diseases",
    "sabuktagin/dataset-for-cotton-leaf-disease-detection",
    "seroshkarim/cotton-leaf-disease-dataset",
    "kamal01/top-agriculture-crop-disease",
    "nirmalsankalana/sugarcane-leaf-disease-dataset",
]
RESULTS = ["disease_india_model.pth", "disease_india_classes.json", "disease_india_metrics.json",
           "manifest_counts.csv"]


def kaggle(*args, capture=True):
    exe = shutil.which("kaggle") or os.path.join(os.path.dirname(sys.executable), "kaggle")
    r = subprocess.run([exe, *args], capture_output=capture, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"kaggle {' '.join(args)} failed:\n{r.stdout}{r.stderr}")
    return r.stdout


def username():
    with open(os.path.join(os.path.expanduser("~"), ".kaggle", "kaggle.json")) as f:
        return json.load(f)["username"]


def kernel_id(manifest):
    return f"{username()}/krishi-buddy-disease{'-manifest' if manifest else ''}"


def push(manifest):
    work = tempfile.mkdtemp()
    code = open(SCRIPT, encoding="utf-8").read()
    if manifest:
        code = code.replace("MANIFEST_ONLY = False", "MANIFEST_ONLY = True", 1)
    with open(os.path.join(work, "train.py"), "w", encoding="utf-8") as f:
        f.write(code)
    meta = {
        "id": kernel_id(manifest), "title": kernel_id(manifest).split("/")[1], "code_file": "train.py",
        "language": "python", "kernel_type": "script", "is_private": True,
        "enable_gpu": not manifest, "enable_internet": not manifest,     # internet: ImageNet weights
        "dataset_sources": DATASETS, "competition_sources": [], "kernel_sources": [],
    }
    if not manifest:
        meta["machine_shape"] = "NvidiaTeslaT4"
    with open(os.path.join(work, "kernel-metadata.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(kaggle("kernels", "push", "-p", work).strip())


def wait(kid):
    t0 = time.time()
    while True:
        exe = shutil.which("kaggle") or os.path.join(os.path.dirname(sys.executable), "kaggle")
        r = subprocess.run([exe, "kernels", "status", kid], capture_output=True, text=True,
                           encoding="utf-8", errors="replace")
        if r.returncode:                  # network hiccup: try again next minute
            time.sleep(60)
            continue
        s = r.stdout.strip()
        if any(w in s.lower() for w in ("complete", "error", "cancel")):
            print(f"{s}  ({(time.time() - t0) / 60:.0f} min)")
            return "complete" in s.lower()
        time.sleep(60)


def get_log(kid):
    """The run log, via the Kaggle API (works even where the output file host is blocked)."""
    from kaggle.api.kaggle_api_extended import ApiListKernelSessionOutputRequest, KaggleApi
    api = KaggleApi()
    api.authenticate()
    owner, slug = kid.split("/")
    with api.build_kaggle_client() as k:
        req = ApiListKernelSessionOutputRequest()
        req.user_name, req.kernel_slug = owner, slug
        text = k.kernels.kernels_api_client.list_kernel_session_output(req).log or ""
    try:
        text = "".join(e.get("data", "") for e in json.loads(text))
    except ValueError:
        pass
    return text


def files_from_log(text):
    """Rebuild files the script wrote into the log between @@FILE / @@END markers."""
    files, name, buf = {}, None, []
    for line in text.splitlines():
        if line.startswith("@@FILE "):
            name, buf = line.split()[1], []
        elif line.startswith("@@END ") and name:
            files[name] = base64.b64decode("".join(buf))
            name = None
        elif name:
            buf.append(line.strip())
    return files


def fetch(kid, manifest):
    text = get_log(kid)
    files = files_from_log(text)
    with open(os.path.join(HERE, "last_run.log"), "w", encoding="utf-8") as f:
        f.write("\n".join(l for l in text.splitlines() if not (len(l) > 200 and " " not in l)))
    print("Log: ml_training/kaggle_disease/last_run.log")
    dest = HERE if manifest else os.path.join(REPO, "ml_models")
    for name in RESULTS:
        if name in files:
            with open(os.path.join(HERE if name == "manifest_counts.csv" else dest, name), "wb") as f:
                f.write(files[name])
            print(f"Saved {name} ({len(files[name]) / 1e6:.1f} MB)")


def fetch_dataset(ref):
    work = tempfile.mkdtemp()
    kaggle("datasets", "download", ref, "-p", work, "--unzip")
    for name in RESULTS:
        src = os.path.join(work, name)
        if os.path.exists(src):
            dest = HERE if name == "manifest_counts.csv" else os.path.join(REPO, "ml_models")
            shutil.copy(src, os.path.join(dest, name))
            print(f"Saved {name} ({os.path.getsize(src) / 1e6:.1f} MB)")
    shutil.rmtree(work, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", action="store_true", help="CPU dry run: build the image list, print class counts")
    ap.add_argument("--fetch", action="store_true", help="only download the results of the last run")
    ap.add_argument("--dataset", help="download the results from a Kaggle dataset made from the run's output")
    a = ap.parse_args()
    if a.dataset:
        fetch_dataset(a.dataset)
        return
    kid = kernel_id(a.manifest)
    if not a.fetch:
        push(a.manifest)
        time.sleep(30)
        if not wait(kid):
            fetch(kid, a.manifest)
            sys.exit("Kaggle run failed: see ml_training/kaggle_disease/last_run.log")
    fetch(kid, a.manifest)


if __name__ == "__main__":
    main()
