import json
import os
import time
import uuid

import psycopg
import pika
from Protos import report_workflow_pb2 as workflow_pb2
from Protos import reports_pb2

from helpers import (
    EVENT_EXCHANGE, EVENT_QUEUE, EVENT_ROUTING_KEY, identity,
    list_notifications, reports_metadata, wait_message, wait_until,
)


def test_report_validation_notifies_only_domain_followers_once(system_clients):
    rpc = system_clients["rpc"]
    events = system_clients["events"]
    reports = system_clients["reports"]
    observer = events.queue_declare(
        queue="", exclusive=True, auto_delete=True, durable=False
    ).method.queue
    events.exchange_declare(exchange=EVENT_EXCHANGE, exchange_type="topic", durable=True)
    events.queue_bind(observer, EVENT_EXCHANGE, EVENT_ROUTING_KEY)

    domain = f"sr-t011-{uuid.uuid4().hex}.example.test"
    first_user, second_user, other_user = identity(), identity(), identity()
    reporter, admin = identity(), identity("ADMIN")
    for caller in (first_user, second_user):
        response = rpc.request(caller, "FollowDomain", {"domain": domain.upper()})
        assert response["error"] is None
        assert response["data"]["domain"] == domain
    assert rpc.request(other_user, "FollowDomain", {"domain": "unrelated.example.test"})["error"] is None

    report = reports.CreateReport(
        workflow_pb2.CreateReportRequest(
            domain=domain,
            description="Reporte de integración entre servicios",
            declared_seller="Comercio de prueba",
        ),
        metadata=reports_metadata(reporter),
        timeout=30,
    )
    assert (report.status, report.version) == (reports_pb2.PENDING, 1)

    review = workflow_pb2.ReviewReportRequest(
        report_id=report.id,
        decision=reports_pb2.VALIDATED,
        reason="Verificación de sistema",
        expected_version=1,
    )
    admin_metadata = reports_metadata(admin)
    result = reports.ReviewReport(review, metadata=admin_metadata, timeout=30)
    _, properties, body = wait_message(events, observer)
    event = json.loads(body)
    assert result.version == 2
    assert event["eventType"] == "ReportValidated"
    assert event["schemaVersion"] == 1
    assert str(uuid.UUID(event["eventId"])) == event["eventId"]
    assert event["occurredAt"]
    assert event["payload"] == {"reportId": report.id, "domain": domain}
    assert properties.message_id == event["eventId"]
    assert properties.correlation_id == event["correlationId"]
    assert event["correlationId"] == json.loads(admin_metadata[1][1])["correlationId"]

    repeated = reports.ReviewReport(review, metadata=admin_metadata, timeout=30)
    assert repeated.version == result.version
    assert len(repeated.reviews) == 1
    assert repeated.reviews[0].reviewed_at == result.reviews[0].reviewed_at
    assert events.basic_get(observer, auto_ack=True)[0] is None

    events.queue_unbind(observer, EVENT_EXCHANGE, EVENT_ROUTING_KEY)
    events.basic_publish(
        EVENT_EXCHANGE, EVENT_ROUTING_KEY, body,
        pika.BasicProperties(
            message_id=event["eventId"], correlation_id=event["correlationId"],
            type=event["eventType"], content_type="application/json", delivery_mode=2,
        ),
        mandatory=True,
    )
    wait_until(
        lambda: events.queue_declare(queue=EVENT_QUEUE, passive=True).method.message_count == 0
        or None,
        timeout_seconds=30,
    )
    time.sleep(0.25)

    first_notifications = wait_until(lambda: list_notifications(rpc, first_user) or None)
    second_notifications = wait_until(lambda: list_notifications(rpc, second_user) or None)
    assert len(first_notifications) == len(second_notifications) == 1
    for item in (first_notifications[0], second_notifications[0]):
        assert item["type"] == "DOMAIN_REPORT_VALIDATED"
        assert item["domain"] == domain
        assert item["readAt"] is None
    assert list_notifications(rpc, other_user) == []

    notification_id = first_notifications[0]["id"]
    marked = rpc.request(first_user, "MarkNotificationRead", {"id": notification_id})
    marked_again = rpc.request(first_user, "MarkNotificationRead", {"id": notification_id})
    assert marked["error"] is marked_again["error"] is None
    assert marked["data"]["readAt"] == marked_again["data"]["readAt"]
    wrong_owner = rpc.request(second_user, "MarkNotificationRead", {"id": notification_id})
    assert wrong_owner["error"]["code"] == "NOT_FOUND"

    verify_storage(event, first_user, second_user, notification_id, marked["data"]["readAt"])


def verify_storage(event, first_user, second_user, notification_id, read_at):
    database = psycopg.connect(os.environ["TRACKING_DATABASE_URL"])
    try:
        event_id = uuid.UUID(event["eventId"])
        with database.cursor() as cursor:
            cursor.execute("SELECT count(*) FROM processed_events WHERE event_id = %s", (event_id,))
            assert cursor.fetchone()[0] == 1
            cursor.execute(
                "SELECT subject_id, count(*) FROM notifications WHERE event_id = %s GROUP BY subject_id",
                (event_id,),
            )
            assert dict(cursor.fetchall()) == {first_user["subjectId"]: 1, second_user["subjectId"]: 1}
            cursor.execute(
                "SELECT read_at FROM notifications WHERE id = %s AND subject_id = %s",
                (uuid.UUID(notification_id), first_user["subjectId"]),
            )
            assert cursor.fetchone()[0].isoformat(timespec="milliseconds").replace("+00:00", "Z") == read_at
    finally:
        database.close()
