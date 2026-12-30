"""Copy notices from the distributions that were used for this build."""
from importlib.metadata import distribution
from pathlib import Path
from shutil import copyfile
import sys


def notice(package, name):
    dist = distribution(package)
    return next(dist.locate_file(file) for file in dist.files if file.name == name)


if __name__ == "__main__":
    target = Path(sys.argv[1])
    target.mkdir(exist_ok=True)
    copyfile(Path(sys.base_prefix) / "LICENSE.txt", target / "Python.txt")
    copyfile(notice("Pillow", "LICENSE"), target / "Pillow.txt")
    copyfile(notice("PyInstaller", "COPYING.txt"), target / "PyInstaller.txt")
