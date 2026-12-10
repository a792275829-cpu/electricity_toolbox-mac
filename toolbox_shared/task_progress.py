"""Report completed business units over the desktop worker's stdout."""
from __future__ import annotations

import os

PROGRESS_PREFIX = "TOOLBOX_PROGRESS="


def report_progress(completed: int, total: int) -> None:
    if os.environ.get("TOOLBOX_TASK_PROGRESS") == "1" and 0 <= completed <= total and total > 0:
        print(f"{PROGRESS_PREFIX}{completed / total}", flush=True)
