"""Typed errors that the HTTP layer turns into clean JSON failure responses."""

from __future__ import annotations

from typing import Any


class WorkerError(Exception):
    """A known, user-explainable failure (never an internal crash)."""

    http_status = 422
    failure_type = "recognition_failed"

    def __init__(
        self,
        code: str,
        message: str,
        *,
        details: dict[str, Any] | None = None,
        failure_type: str | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}
        if failure_type:
            self.failure_type = failure_type


class UnsupportedInputError(WorkerError):
    """Unknown content or a missing optional dependency."""

    http_status = 415
    failure_type = "unsupported"


class ParseInputError(WorkerError):
    """The content looked supported but could not be parsed/decoded."""

    http_status = 422
    failure_type = "recognition_failed"
