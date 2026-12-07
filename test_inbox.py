import imaplib
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent / "jarvis-python"))
from tools.messaging import inbox_briefing


class InboxTests(unittest.TestCase):
    @patch.dict(os.environ, {"GMAIL_ADDRESS": "fixture@example.test", "GMAIL_APP_PASSWORD": "fixture"})
    @patch("imaplib.IMAP4_SSL")
    def test_unread_briefing(self, client):
        inbox = client.return_value.__enter__.return_value
        inbox.select.return_value = ("OK", [])
        def uid(command, *args):
            if command == "search":
                self.assertEqual(args, (None, "UNSEEN"))
                return "OK", [b"1 2 3 4"]
            self.assertEqual(args[1], "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])")
            return "OK", [(b"header", b"From: test@example.test\r\nSubject: Subject " + args[0] + b"\r\n")]
        inbox.uid.side_effect = uid
        result = inbox_briefing()
        inbox.select.assert_called_once_with("INBOX", readonly=True)
        self.assertEqual(result["unread"], 4)
        self.assertEqual(result["latest"], [f"test@example.test: Subject {n}" for n in (4, 3, 2)])
        inbox.uid.side_effect = None
        inbox.uid.return_value = ("OK", [b""])
        self.assertEqual(inbox_briefing()["unread"], 0)
        inbox.login.side_effect = imaplib.IMAP4.error("denied")
        self.assertEqual(inbox_briefing()["status"], "error")


if __name__ == "__main__":
    unittest.main()
