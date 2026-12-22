"""CLI entry point: parse one file to ParserOutput-like JSON."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Sequence

from .errors import WorkerError
from .pipeline import error_output, recognize_bytes


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m floorplan_worker.cli",
        description="RapideLoop Phase 4 content-only floor-plan recognition worker CLI",
    )
    parser.add_argument("--input", required=True, help="Input file path (or '-' for stdin). Recognition is content-sniffed.")
    parser.add_argument("--building-id", default="12")
    parser.add_argument("--floor-id", default="1F")
    parser.add_argument("--floor-name", default="")
    parser.add_argument("--level", type=int, default=1)
    parser.add_argument("--source-name", default="", help="Optional metadata filename shown in source.fileName.")
    parser.add_argument("--json-out", type=Path, default=None, help="Also write JSON to this file.")
    parser.add_argument("--compact", action="store_true", help="Emit compact JSON instead of pretty JSON.")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    started = time.perf_counter()
    data = b""
    source_name = args.source_name
    try:
        if args.input == "-":
            data = sys.stdin.buffer.read()
            source_name = source_name or "stdin"
        else:
            path = Path(args.input)
            data = path.read_bytes()
            source_name = source_name or path.name
        output = recognize_bytes(
            data,
            building_id=args.building_id,
            floor_id=args.floor_id,
            floor_name=args.floor_name,
            level=args.level,
            source_name=source_name,
        )
        exit_code = 0
    except WorkerError as error:
        output = error_output(
            error,
            data=data,
            source_name=source_name or args.input,
            building_id=args.building_id,
            floor_id=args.floor_id,
            started=started,
        )
        exit_code = 2 if error.failure_type == "unsupported" else 3
    except OSError as error:
        # Unreadable input path is an invocation error, not a recognition result.
        print(f"error: could not read input: {error}", file=sys.stderr)
        return 1
    text = json.dumps(output, ensure_ascii=False, indent=None if args.compact else 2)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(text + ("\n" if not args.compact else ""), encoding="utf-8")
    print(text)
    return exit_code


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
