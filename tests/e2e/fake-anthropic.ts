/** Small stand-in for the Anthropic API: lists models and streams scripted turns. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export type Turn = { text?: string; tool?: { name: string; input: unknown }; delayMs?: number; status?: number; error?: string };
/** Gets the conversation so far and decides what the model does next. */
export type Script = (request: { lastUser: string; toolResults: number }) => Turn;

type Block = { type: string; text?: string };
type Wire = { messages: { role: string; content: string | Block[] }[] };

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function startFakeAnthropic(script: Script) {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    if (req.url?.startsWith("/v1/models")) {
      const known = req.headers["x-api-key"] !== "sk-ant-wrong";
      res.writeHead(known ? 200 : 401, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "claude-sonnet-test", created_at: "2026-06-01T00:00:00Z" }, { id: "claude-opus-test", created_at: "2026-05-01T00:00:00Z" }] }));
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    requests.push(raw);
    const { messages } = JSON.parse(raw) as Wire;
    const blocks = (m: Wire["messages"][number]): Block[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content);
    const start = messages.findLastIndex((m) => m.role === "user" && blocks(m).some((b) => b.type === "text"));
    const lastUser = blocks(messages[start]!).map((b) => b.text ?? "").join("");
    const toolResults = messages.slice(start + 1).flatMap(blocks).filter((b) => b.type === "tool_result").length;
    const turn = script({ lastUser, toolResults });
    await sleep(turn.delayMs ?? 0);
    if (turn.status) {
      res.writeHead(turn.status, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: turn.error ?? "invalid x-api-key" } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message: { id: `msg_${requests.length}`, type: "message", role: "assistant", model: "claude-sonnet-test", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
    let index = 0;
    if (turn.text) {
      send("content_block_start", { index, content_block: { type: "text", text: "" } });
      for (const piece of turn.text.match(/[\s\S]{1,12}/g) ?? []) send("content_block_delta", { index, delta: { type: "text_delta", text: piece } });
      send("content_block_stop", { index: index++ });
    }
    if (turn.tool) {
      send("content_block_start", { index, content_block: { type: "tool_use", id: `toolu_${requests.length}`, name: turn.tool.name, input: {} } });
      send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(turn.tool.input) } });
      send("content_block_stop", { index });
    }
    send("message_delta", { delta: { stop_reason: turn.tool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } });
    send("message_stop", {});
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests, close: () => server.close() };
}
