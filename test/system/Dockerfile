FROM python:3.12-slim
WORKDIR /workspace
COPY test/system/requirements.txt /workspace/requirements.txt
RUN pip install --no-cache-dir -r /workspace/requirements.txt
COPY --from=reports ScamRadar.Reports.Api/Protos/ /workspace/protos/Protos/
COPY test/system/ /workspace/test/system/
ENV PYTHONPATH=/workspace/test/system:/tmp/generated
ENTRYPOINT ["/bin/sh", "/workspace/test/system/run.sh"]
