"""Start the local Streamlit app from the Windows launcher."""

from functools import cache
import os
from pathlib import Path
import sys

from streamlit.web import cli
from streamlit.web.server import server

ASSET_TYPES = {".woff", ".woff2", ".ttf", ".otf", ".png", ".ico"}


@cache
def readable_size(path: Path) -> int:
    return len(path.read_bytes())


class WindowsStaticAssets(server.StaticFileHandler):
    def get_content_size(self) -> int:
        # Some Windows file filters include a hidden header in stat(). Use the
        # actual readable byte count for the bundled fonts and icons only.
        path = Path(self.absolute_path)
        if path.suffix.lower() in ASSET_TYPES:
            return readable_size(path)
        return super().get_content_size()


if __name__ == "__main__":
    if os.name == "nt":
        server.StaticFileHandler = WindowsStaticAssets
    app = Path(__file__).resolve().with_name("app.py")
    cli.main(
        ["run", str(app), "--global.developmentMode", "false", *sys.argv[1:]],
        prog_name="streamlit",
    )
