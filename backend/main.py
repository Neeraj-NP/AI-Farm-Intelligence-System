from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from dotenv import load_dotenv
import os, logging

load_dotenv()

from routes import crop, yield_pred, disease, weather, explain, mandi, district_yield, chat  # noqa: E402

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

APP_VERSION = "1.2.0"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Preload all models at startup so the first request is fast."""
    logger.info("Loading ML models...")
    for name, loader in [("crop", crop.get_model),
                         ("yield", yield_pred.get_model),
                         ("disease", disease.get_model),
                         ("district yield", district_yield.get_model)]:
        try:
            loader()
            logger.info(f"  {name} model loaded")
        except Exception as e:
            logger.warning(f"  {name} model not loaded: {getattr(e, 'detail', e)}")
    logger.info("Startup complete.")
    yield
    logger.info("Server shutting down.")


app = FastAPI(
    title="Krishi Buddy API",
    description="AI-powered agricultural decision support system",
    version=APP_VERSION,
    lifespan=lifespan,
)

# Local dev origins plus any deployed frontend(s) from FRONTEND_URL (comma-separated)
origins = [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:3001",
]
origins += [u.strip().rstrip("/") for u in os.getenv("FRONTEND_URL", "").split(",") if u.strip()]

# Optional regex for preview deployments, e.g. https://krishi-buddy-.*\.vercel\.app
ORIGIN_REGEX = os.getenv("FRONTEND_ORIGIN_REGEX") or None

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=ORIGIN_REGEX,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(crop.router,       prefix="/api", tags=["Crop Recommendation"])
app.include_router(yield_pred.router, prefix="/api", tags=["Yield Prediction"])
app.include_router(disease.router,    prefix="/api", tags=["Disease Detection"])
app.include_router(weather.router,    prefix="/api", tags=["Weather Advisory"])
app.include_router(explain.router,    prefix="/api", tags=["Explainable AI"])
app.include_router(mandi.router,      prefix="/api", tags=["Mandi Prices"])
app.include_router(district_yield.router, prefix="/api", tags=["District Yield (India)"])
app.include_router(chat.router,       prefix="/api", tags=["Chat Assistant"])


@app.get("/")
def root():
    return {"message": "Krishi Buddy API is running", "docs": "/docs"}


@app.get("/health")
def health():
    return {"status": "healthy", "version": APP_VERSION}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
