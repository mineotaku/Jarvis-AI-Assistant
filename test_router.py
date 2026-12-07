import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "jarvis-python"))

from nodes.router import router_node
from state import initial_state


class RouterTests(unittest.TestCase):
    def test_local_commands(self):
        for command, planner in [("time", "system"), ("Hello!", "chat"), ("status", "system")]:
            with self.subTest(command=command):
                result = router_node(initial_state(user_input=command))
                self.assertEqual(result["required_planners"], [planner])


if __name__ == "__main__":
    unittest.main()
