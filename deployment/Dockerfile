# Build from the repo root:  docker build -f deployment/Dockerfile -t krishi-buddy-api .
FROM python:3.11-slim

WORKDIR /app

# CPU-only PyTorch keeps the image far smaller than the default CUDA build
COPY backend/requirements.txt .
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt

COPY backend/ ./backend/
COPY ml_models/ ./ml_models/

WORKDIR /app/backend
ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
