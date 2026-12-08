"""Install a prebuilt Grantlite database instead of processing the IRS files yourself.

  1. Download grantlite-db.sqlite.gz from the repository's Releases page on GitHub.
  2. Run: npm run data:prebuilt -- <path to grantlite-db.sqlite.gz>
     (or: python3 pipeline/use_prebuilt.py <path>)

This unpacks it to db/grantlite.db, then loads the team lists from data/*.json and ranks prospects.
An existing db/grantlite.db is kept as db/grantlite.db.bak.
"""
import gzip
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DB_PATH  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    if len(sys.argv) < 2 or not os.path.exists(sys.argv[1]):
        sys.exit(__doc__)
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    if os.path.exists(DB_PATH):
        shutil.move(DB_PATH, DB_PATH + ".bak")
    for ext in ("-wal", "-shm"):
        if os.path.exists(DB_PATH + ext):
            os.remove(DB_PATH + ext)
    with gzip.open(sys.argv[1], "rb") as src, open(DB_PATH, "wb") as dst:
        shutil.copyfileobj(src, dst, 1 << 20)
    print("Database installed at", DB_PATH)
    for script in ("import_artifact.py", "score.py"):
        subprocess.run([sys.executable, os.path.join(HERE, script)], check=True)


if __name__ == "__main__":
    main()
