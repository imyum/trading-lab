"""Run the sidecar through the same pipe protocol as the Electron main process."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(sys.platform == "win32", "Uses the Windows desktop journal mutex")
class ServiceTest(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.data = Path(folder) / "档案 1"
        self.command = [sys.executable, str(ROOT / "service.py"), "--data-dir", str(self.data)]

    def test_handshake_lock_and_eof(self):
        self.data.mkdir()
        (self.data / "studio-preferences.json").write_text('{"light":true}', encoding="utf8")
        with subprocess.Popen(self.command, stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
            ready = json.loads(child.stdout.readline())
            self.assertIs(ready["light"], True)
            self.assertRegex(ready["url"], r"^http://127\.0\.0\.1:\d+/[\w-]+/$")
            with urlopen(ready["url"] + "snapshot", timeout=5) as response:
                self.assertEqual(json.load(response)["orders"], [])
            second = subprocess.run(self.command, input=b"", capture_output=True, timeout=10)
            self.assertNotEqual(second.returncode, 0)
            self.assertIn("已在桌面版中打开", json.loads(second.stdout)["error"])
            child.stdin.close()
            self.assertEqual(child.wait(timeout=10), 0)
            self.assertEqual(child.stdout.read(), b"")

        reopened = subprocess.run(self.command, input=b"", capture_output=True, timeout=10, check=True)
        self.assertIn("url", json.loads(reopened.stdout))

    def test_invalid_folder_reports_startup_error(self):
        self.data.write_bytes(b"untouched")
        result = subprocess.run(self.command, input=b"", capture_output=True, timeout=10)
        self.assertNotEqual(result.returncode, 0)
        self.assertTrue(json.loads(result.stdout)["error"])
        self.assertEqual(self.data.read_bytes(), b"untouched")
