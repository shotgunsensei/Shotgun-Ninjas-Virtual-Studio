"""Prepare the excerpts from a Studio STUDIO_HAND_REPORT capture."""
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bow.previews import prepare

if __name__ == "__main__":
    prepare("hand", ["hand"])
