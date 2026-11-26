#!/bin/sh
set -eu
mkdir -p /tmp/generated/Protos
touch /tmp/generated/Protos/__init__.py
python -m grpc_tools.protoc -I/workspace/protos \
  --python_out=/tmp/generated --grpc_python_out=/tmp/generated \
  /workspace/protos/Protos/reports.proto /workspace/protos/Protos/report_workflow.proto
pytest -q /workspace/test/system
