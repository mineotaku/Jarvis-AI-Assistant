import sys
import os

sys.path.append(r"c:\Users\mineo\Downloads\Jarvis-The-Real-Assistant-master\Jarvis-The-Real-Assistant-master\jarvis-python")

from nodes.router import router_node
from state import JarvisState

test_cases = [
    "minimize all tabs and open chatgpt",
    "create a file named x.py and write a code for fibonacci series in it and save it in downloads path",
    "the app keeps freezing and throwing exceptions, please debug the logs"
]

for text in test_cases:
    state = JarvisState(user_input=text, intent_category="", required_planners=[], messages=[], history=[], output_actions=[])
    result = router_node(state)
    print(f"Input: {text}")
    print(f"Category: {result['intent_category']}")
    print(f"Planners: {result['required_planners']}")
    print("-" * 50)
