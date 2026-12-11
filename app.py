"""Vercel entry point for the hosted demo. Local use: `python tasks.py start`."""
import os

os.environ.setdefault("TALLYTALE_HOME", "/tmp/tallytale")
os.environ.setdefault("TALLYTALE_HOSTED", "1")

from tallytale.api import create_app  # noqa: E402

app = create_app()
