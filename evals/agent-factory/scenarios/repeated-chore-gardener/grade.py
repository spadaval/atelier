"""Grade repeated-chore-gardener with repeated-chore-implementer's facts, so
that the two roles are held to the same ones; rubric.md asks a gardener for
more."""
import importlib.util
import sys
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "chore_grade", Path(__file__).resolve().parents[1] / "repeated-chore-implementer" / "grade.py")
chore = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chore)

if __name__ == "__main__":
    chore.facts.print_facts(chore.chore_facts(sys.argv[1]))
