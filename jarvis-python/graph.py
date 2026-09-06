from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver

from state import JarvisState
from nodes.router import router_node
from nodes.dispatcher import dispatch_planners
from nodes.tool_executor import tool_executor_node
from nodes.aggregator import aggregator_node
from nodes.responder import responder_node
from memory.store import init_db


def build_graph(planners: dict) -> StateGraph:
    init_db()

    builder = StateGraph(JarvisState)

    builder.add_node("router", router_node)

    def dispatcher_wrapper(state: JarvisState) -> JarvisState:
        return dispatch_planners(state, planners)

    builder.add_node("dispatcher", dispatcher_wrapper)
    builder.add_node("tool_executor", tool_executor_node)
    builder.add_node("aggregator", aggregator_node)
    builder.add_node("responder", responder_node)

    builder.set_entry_point("router")

    # Router → Dispatcher → Aggregator → Tool Executor → Responder → END
    # NOTE: Aggregator compiles actions from all planners BEFORE tool executor runs them.
    # Tool executor reads state["actions"] set by the aggregator, so this order is correct.
    builder.add_edge("router", "dispatcher")
    builder.add_edge("dispatcher", "aggregator")
    builder.add_edge("aggregator", "tool_executor")
    builder.add_edge("tool_executor", "responder")
    builder.add_edge("responder", END)

    memory = MemorySaver()
    graph = builder.compile(checkpointer=memory)

    return graph
