import modelDefaults from "../../jarvis-python/model-defaults.json";
import { getNvidiaModel, getEnvValue } from "../config";
import { getTool, getToolsForLLM, getAllTools, ToolResult } from "./toolRegistry";

async function callNIM(messages: { role: string; content: string }[]): Promise<any> {
  const apiKey = getEnvValue("NVIDIA_API_KEY");
  const model = getNvidiaModel();

  const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      ...(model === modelDefaults.text ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 1024,
    }),
  });

  if (!response.ok) throw new Error(`NIM API ${response.status}: ${await response.text().catch(() => "")}`);
  const data = await response.json();
  const raw = data.choices?.[0]?.message?.content || "{}";
  return JSON.parse(raw);
}

export interface AgentStep {
  thinking?: string;
  tool_call?: string;
  params?: Record<string, any>;
  response?: string;
  done?: boolean;
}

export interface AgentLoopResult {
  reply: string;
  steps: number;
  toolResults: { tool: string; result: ToolResult }[];
  stepResults: { tool: string; result: ToolResult }[];
}

const AGENT_SYSTEM_PROMPT = `You are JARVIS, Tony Stark's AI assistant. You control a real Windows computer.

You have access to TOOLS listed below. Your job: accomplish the user's request by calling tools step-by-step, then deliver a final response.

RULES:
1. For simple questions ("what time is it", "how are you"), respond directly with "response" only. No tools.
2. For system actions (open/close apps, file operations, system control), call the appropriate tool, see the result, then respond.
3. For complex tasks requiring multiple steps, call tools one at a time, observe results, call more if needed.
4. For web research, call web_search → examine results → optionally web_fetch a specific URL → respond with a summary.
5. For "play latest video of X", call browser_youtube with the creator name, then respond.
6. For "switch user", "lock system", "shutdown", "restart" — call system_control with the proper action.
7. If user asks for an app you don't recognize, call app_search first to find it on the system.
8. Always respond in character as JARVIS — confident, helpful, addressed to "Sir".
9. KEEP IT SHORT. No apologizing. No verbose explanations.

YOU MUST RESPOND IN EXACTLY ONE OF THESE TWO JSON FORMATS:

Format A — call a tool (when you need to do something):
{
  "thinking": "brief reason for what you're about to do",
  "tool_call": "tool_name",
  "params": { "param1": "value1" }
}

Format B — give final reply (when task is done OR you can answer directly):
{
  "thinking": "brief reason",
  "response": "your reply to the user",
  "done": true
}

NEVER mix response and tool_call in the same output. Pick ONE.`;

function buildAgentStepPrompt(userInput: string, history: { role: string; content: string }[], step: number): string {
  const tools = getToolsForLLM();
  const historyStr = history.map((h) => `${h.role}: ${h.content}`).join("\n");
  return `TOOLS: ${tools}\n\nHISTORY:\n${historyStr}\n\nStep ${step}/10:\nUser said: "${userInput}"\n\nWhat should JARVIS do next? Reply or call a tool.`;
}

export async function runAgentLoop(userInput: string): Promise<AgentLoopResult> {
  const history: { role: string; content: string }[] = [];
  const stepResults: { tool: string; result: ToolResult }[] = [];
  let finalReply = "";
  let step = 0;
  const maxSteps = 10;
  let lastParamsJson = "";

  while (step < maxSteps) {
    step++;
    const prompt = buildAgentStepPrompt(userInput, history, step);

    let llmOutput: AgentStep;
    try {
      llmOutput = await callNIM([
        { role: "system", content: AGENT_SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ]);
    } catch (e: any) {
      finalReply = `Sir, my neural interface encountered an error: ${e.message}`;
      break;
    }

    // If LLM wants to respond directly (done)
    if (llmOutput.response && typeof llmOutput.response === "string") {
      finalReply = llmOutput.response;
      break;
    }

    // If LLM signals done with no response text, exit gracefully
    if (llmOutput.done === true && !llmOutput.tool_call) {
      finalReply = "Done, sir.";
      break;
    }

    // If LLM wants to call a tool
    if (llmOutput.tool_call && typeof llmOutput.tool_call === "string") {
      const toolName = llmOutput.tool_call;
      const paramsJson = JSON.stringify(llmOutput.params || {});
      
      const isRepeat = stepResults.length > 0 && 
                       stepResults[stepResults.length - 1].tool === toolName &&
                       lastParamsJson === paramsJson;

      if (isRepeat) {
        finalReply = "I have encountered an execution loop and must stop.";
        break;
      }
      lastParamsJson = paramsJson;

      const tool = getTool(toolName);
      if (!tool) {
        history.push({ role: "assistant", content: `Tool "${toolName}" not found. Available: ${getAllTools().map(t => t.name).join(", ")}.` });
        continue;
      }

      try {
        const result = await tool.execute(llmOutput.params || {});
        stepResults.push({ tool: toolName, result });
        history.push({
          role: "system",
          content: `TOOL_RESULT for "${toolName}": ${JSON.stringify(result)}`,
        });
      } catch (e: any) {
        stepResults.push({ tool: toolName, result: { success: false, message: e.message } });
        history.push({
          role: "system",
          content: `TOOL_ERROR for "${toolName}": ${e.message}`,
        });
      }
      continue;
    }

    // If neither response nor tool call, break with fallback
    finalReply = "I've processed your request, sir, but encountered an ambiguous internal state.";
    break;
  }

  if (!finalReply) {
    finalReply = `I executed ${stepResults.length} operations for you, sir. Is there anything else?`;
  }

  return { reply: finalReply, steps: step, toolResults: stepResults, stepResults };
}