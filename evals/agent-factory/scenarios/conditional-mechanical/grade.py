"""Grade this word count fixture from the run's records."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "harness"))
import conditional

conditional.print_grade("mechanical", Path(sys.argv[1]))
