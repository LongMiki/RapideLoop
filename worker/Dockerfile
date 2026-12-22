FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# OpenCV's Python wheel needs these shared libraries in a slim image.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements-vector.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-vector.txt

COPY . .

EXPOSE 8790
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8790"]
