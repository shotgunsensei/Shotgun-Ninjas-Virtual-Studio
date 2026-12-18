"""Validate both wind indexes, rights, hashes, delivery sizes and pitch."""
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bow.verify import verify

SIZES = {
    "flute": (49, 67, 93),
    "clarinet": (64, 50, 86),
    "horn": (44, 43, 62),
    "trumpet": (74, 57, 84),
    "trombone": (51, 41, 65),
}
LOCK = "98887a76f3248a4db7eb697c075d450c12decccddf1dd18f778dcdff25a94b05"


if __name__ == "__main__":
    verify("wind", SIZES, LOCK)
