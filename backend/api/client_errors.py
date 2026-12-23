"""Client-side error reporting endpoint (structured Cloud Logging telemetry)."""

from domain.requests import ClientErrorReport
from fastapi import APIRouter, HTTPException, Request, status
from pydantic import ValidationError
from security.client_errors import (
    MAX_CLIENT_ERROR_BODY_BYTES,
    MAX_MESSAGE_LENGTH,
    MAX_STACK_LENGTH,
    check_client_error_rate_limit,
    normalize_client_route,
    redact_client_error_text,
    sanitize_app_version,
)
from security.passcode import client_address
from telemetry import emit_telemetry

router = APIRouter(prefix="/api", tags=["Telemetry"])


@router.post("/client-errors", status_code=status.HTTP_202_ACCEPTED)
async def report_client_error(request: Request) -> dict[str, str]:
    """Accept a bounded, redacted frontend error report and emit `client_error` telemetry."""
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_CLIENT_ERROR_BODY_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Client error payload too large.",
                )
        except ValueError:
            pass

    # Read in chunks: a chunked upload names no length, and must not be buffered whole first.
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_CLIENT_ERROR_BODY_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Client error payload too large.",
            )
    raw_body = bytes(body)

    check_client_error_rate_limit(client_address(request))

    try:
        report = ClientErrorReport.model_validate_json(raw_body)
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=exc.errors(include_input=False, include_url=False, include_context=False),
        ) from None

    route = normalize_client_route(report.route)
    app_version = sanitize_app_version(report.app_version)
    redacted_message = redact_client_error_text(
        report.message,
        max_length=MAX_MESSAGE_LENGTH,
        single_line=True,
    )
    if not redacted_message:
        redacted_message = "Client error"
    redacted_stack = redact_client_error_text(
        report.component_stack,
        max_length=MAX_STACK_LENGTH,
        single_line=False,
    )

    emit_telemetry(
        "ERROR",
        "client_error",
        f"Client error ({report.source}) on {route}: {redacted_message}",
        source=report.source,
        route=route,
        app_version=app_version,
        error_message=redacted_message,
        component_stack=redacted_stack,
    )
    return {"status": "accepted"}
