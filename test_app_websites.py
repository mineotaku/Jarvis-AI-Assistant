import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent / "jarvis-python"))


class AppWebsiteTests(unittest.TestCase):
    def test_browser_choice_survives_restart(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {"JARVIS_DATA_DIR": folder}):
            from memory import store
            from tools.app_registry import AppRegistry
            with patch.object(store, "MEMORY_DB_PATH", Path(folder) / "memory.db"):
                store.init_db()
                app = AppRegistry.__new__(AppRegistry)
                with patch("webbrowser.open", return_value=True) as launch:
                    self.assertEqual(app.open_website("Example App")[2], True)
                    self.assertFalse(app.open_website("Example App", "file:///tmp/app")[0])
                    launch.assert_not_called()
                    self.assertTrue(app.open_website("Example App", "example.com/app")[0])
                    fresh = AppRegistry.__new__(AppRegistry)
                    self.assertTrue(fresh.launch_app("EXAMPLE APP")[0])
                    launch.assert_called_with("https://example.com/app", new=2)
                with patch("webbrowser.open", return_value=False):
                    self.assertFalse(app.open_website("Example App", "other.example")[0])
                self.assertEqual(store.get_app_website("example app"), "https://example.com/app")


if __name__ == "__main__":
    unittest.main()
