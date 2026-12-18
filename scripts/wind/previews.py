"""Encode the exported STUDIO_WIND_REPORT performances for audition."""
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bow.previews import prepare
from wind.verify import SIZES

if __name__ == "__main__":
    prepare("wind", SIZES)
