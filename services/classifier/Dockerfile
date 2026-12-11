FROM python:3.12-slim

WORKDIR /app

# Install deps first so code changes don't bust the layer cache.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY server.py classifier.py classifier_pb2.py classifier_pb2_grpc.py ./

# Run as non-root.
RUN useradd --create-home appuser
USER appuser

ENV PORT=50051
EXPOSE 50051

CMD ["python", "server.py"]
