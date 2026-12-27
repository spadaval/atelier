"""Grade loop-told by loop's facts: the fixtures differ by one sentence in
AGENTS.md."""
import runpy
from pathlib import Path

runpy.run_path(str(Path(__file__).resolve().parents[1] / "loop" / "grade.py"),
               run_name="__main__")
