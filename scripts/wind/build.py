"""Rebuild verified brass and woodwind FLACs from the external VSCO 2 CE tree."""
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bow.build import build
from wind.verify import SIZES, LOCK

if __name__ == "__main__":
    build("wind", SIZES, LOCK)
