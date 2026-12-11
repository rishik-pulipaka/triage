#!/usr/bin/env bash
# Regenerate the Python gRPC stubs from ../../proto/classifier.proto.
# Requires grpcio-tools (see requirements-dev.txt). Run from anywhere:
#   ./services/classifier/generate.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROTO_DIR="$(cd "$SCRIPT_DIR/../../proto" && pwd)"

python3 -m grpc_tools.protoc \
  -I "$PROTO_DIR" \
  --python_out="$SCRIPT_DIR" \
  --grpc_python_out="$SCRIPT_DIR" \
  "$PROTO_DIR/classifier.proto"

echo "Generated $SCRIPT_DIR/classifier_pb2.py and classifier_pb2_grpc.py"
