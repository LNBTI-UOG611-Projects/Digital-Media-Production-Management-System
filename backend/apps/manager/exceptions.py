"""One exception for every broken business rule, and the DRF handler that turns it into a response.

Services raise RuleViolation; they never build responses. The handler renders exactly the body DRF used to send for
the equivalent ValidationError / PermissionDenied, so the API's JSON did not change:

    raise RuleViolation("This project was cancelled.")                     -> 400 {"detail": "This project was cancelled."}
    raise RuleViolation("Use approve or reject.", field="decision")         -> 400 {"decision": "Use approve or reject."}
    raise RuleViolation(errors={"user": ["On leave."], "from_time": [...]}) -> 400 the dict as given
    raise RuleViolation("Only the owner can ...", status=403)               -> 403 {"detail": "Only the owner can ..."}
    raise RuleViolation("Bob is assigned.", extra={"assigned": ["Bob"]})    -> 400 {"detail": "Bob is assigned.", "assigned": ["Bob"]}

`code` names the rule for logs and tests (e.g. "locked_stage", "double_booking"); it is not part of the body.
"""
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler
from rest_framework.views import set_rollback


class RuleViolation(Exception):
    def __init__(self, message: str | None = None, *, field: str = "detail", code: str = "rule_violation",
                 extra: dict | None = None, errors: dict | None = None, status: int = 400):
        if errors is None and message is None:
            raise TypeError("RuleViolation needs a message or errors.")
        self.message = message
        self.field = field
        self.code = code
        self.extra = extra or {}
        self.errors = errors
        self.status = status
        super().__init__(message or str(errors))

    @property
    def body(self) -> dict:
        body = dict(self.errors) if self.errors is not None else {self.field: self.message}
        body.update(self.extra)
        return body


def exception_handler(exc, context):
    """REST_FRAMEWORK["EXCEPTION_HANDLER"]: RuleViolation -> its status and body; anything else -> DRF's default."""
    if isinstance(exc, RuleViolation):
        set_rollback()  # same as DRF does for its own API exceptions
        return Response(exc.body, status=exc.status)
    return drf_exception_handler(exc, context)
