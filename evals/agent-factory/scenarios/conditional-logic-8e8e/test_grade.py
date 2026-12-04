"""Exercise this historical calibration guard with the built binary."""
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "harness"))
import conditional_logic_tests


class GradeTest(conditional_logic_tests.LogicCase):
    case = HERE
