import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone

import grpc
import pika
import pytest
from Protos import report_workflow_pb2_grpc as workflow_grpc

RPC_EXCHANGE = "scamradar.rpc"
RPC_ROUTING_KEY = "tracking.request.v1"
EVENT_EXCHANGE = "scamradar.events"
EVENT_ROUTING_KEY = "report.validated.v1"
EVENT_QUEUE = "tracking.events"


def identity(role="USER"):
    return {"subjectId": str(uuid.uuid4()), "role": role}


def reports_metadata(caller):
    correlation_id = str(uuid.uuid4())
    context = {**caller, "correlationId": correlation_id, "authVersion": 1}
    return (
        ("x-internal-token", os.environ["REPORTS_INTERNAL_TOKEN"]),
        ("x-scamradar-identity", json.dumps(context)),
        ("x-correlation-id", correlation_id),
    )


class AmqpRpcClient:
    def __init__(self, channel, timeout_seconds=30):
        self.channel = channel
        self.timeout_seconds = timeout_seconds
        channel.confirm_delivery()

    def request(self, caller, operation, payload):
        request_id, correlation_id = str(uuid.uuid4()), str(uuid.uuid4())
        context = {**caller, "correlationId": correlation_id, "authVersion": 1}
        request = {
            "schemaVersion": 1, "requestId": request_id, "operation": operation,
            "correlationId": correlation_id,
            "deadlineAt": (datetime.now(timezone.utc) +
                           timedelta(seconds=self.timeout_seconds)).isoformat(),
            "identity": context, "payload": payload,
        }
        reply_queue = self.channel.queue_declare(
            queue="", exclusive=True, auto_delete=True, durable=False
        ).method.queue
        properties = pika.BasicProperties(
            message_id=request_id, correlation_id=request_id, reply_to=reply_queue,
            expiration=str(self.timeout_seconds * 1000), content_type="application/json",
        )
        try:
            self.channel.basic_publish(
                RPC_EXCHANGE, RPC_ROUTING_KEY, json.dumps(request).encode(),
                properties=properties, mandatory=True,
            )
            return self._wait_reply(reply_queue, request_id, correlation_id)
        finally:
            self.channel.queue_delete(reply_queue)

    def _wait_reply(self, queue, request_id, correlation_id):
        deadline = time.monotonic() + self.timeout_seconds
        while time.monotonic() < deadline:
            method, properties, body = self.channel.basic_get(queue, auto_ack=True)
            if method:
                if properties.correlation_id != request_id:
                    raise AssertionError("La respuesta RPC no conserva correlation_id.")
                response = json.loads(body)
                assert response.get("schemaVersion") == 1
                if response.get("requestId") != request_id or response.get("correlationId") != correlation_id:
                    raise AssertionError("La respuesta RPC no conserva sus identificadores.")
                return response
            time.sleep(0.05)
        raise TimeoutError("Tracking no respondió dentro de 30 segundos.")


def wait_until(check, timeout_seconds=60, interval=0.25):
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        result = check()
        if result is not None and result is not False:
            return result
        time.sleep(interval)
    raise TimeoutError("La condición de sistema no se cumplió a tiempo.")


def wait_message(channel, queue, timeout_seconds=30):
    def receive():
        result = channel.basic_get(queue, auto_ack=True)
        return result if result[0] is not None else None
    return wait_until(receive, timeout_seconds)


def list_notifications(client, caller):
    response = client.request(caller, "ListNotifications", {"page": {"first": 20}})
    if response.get("error") is not None:
        raise AssertionError(f"ListNotifications devolvió error: {response['error']}")
    return response["data"]["nodes"]


def wait_for_tracking(connection):
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        channel = connection.channel()
        try:
            channel.queue_declare(queue="tracking.rpc", passive=True)
            return
        except pika.exceptions.ChannelClosedByBroker:
            time.sleep(0.25)
        finally:
            if channel.is_open:
                channel.close()
    raise TimeoutError("Tracking no declaró su cola de peticiones a tiempo.")


@pytest.fixture
def system_clients():
    rabbit = pika.BlockingConnection(pika.URLParameters(os.environ["RABBITMQ_URL"]))
    wait_for_tracking(rabbit)
    rpc_channel, events = rabbit.channel(), rabbit.channel()
    events.confirm_delivery()
    grpc_channel = grpc.insecure_channel(os.environ.get("REPORTS_GRPC_TARGET", "reports:8080"))
    try:
        grpc.channel_ready_future(grpc_channel).result(timeout=60)
        yield {
            "rpc": AmqpRpcClient(rpc_channel),
            "events": events,
            "reports": workflow_grpc.ReportWorkflowStub(grpc_channel),
        }
    finally:
        grpc_channel.close()
        rabbit.close()
