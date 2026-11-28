/**
 * mcp: a minimal Model Context Protocol server over stdio, for tools that
 * only read.
 *
 * MCP is JSON-RPC 2.0, one message per line. This implements what a
 * tools-only server needs (`initialize`, `ping`, `tools/list`, `tools/call`)
 * and nothing else: no resources, no prompts, no sampling, no network. A tool
 * takes no arguments, so a client cannot steer what it runs; every tool is
 * announced with `readOnlyHint`.
 *
 * One file, no dependencies, no knowledge of workshop. External messages are
 * `unknown` until a decoder says what they are.
 */
export const latestProtocol = "2025-06-18";
export const knownProtocols = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export interface ToolOutput {
  readonly text: string;
  readonly isError: boolean;
}

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly run: () => Promise<ToolOutput>;
}

export interface Server {
  readonly name: string;
  readonly version: string;
  readonly instructions?: string;
  readonly tools: readonly Tool[];
}

type Id = string | number | null;

export type Reply =
  | { readonly jsonrpc: "2.0"; readonly id: Id; readonly result: unknown }
  | {
      readonly jsonrpc: "2.0";
      readonly id: Id;
      readonly error: { readonly code: number; readonly message: string };
    };

export const codes = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
} as const;

type Obj = Readonly<Record<string, unknown>>;
const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const fail = (id: Id, code: number, message: string): Reply => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
const ok = (id: Id, result: unknown): Reply => ({ jsonrpc: "2.0", id, result });

const idOf = (value: unknown): Id | undefined =>
  typeof value === "string" || typeof value === "number" || value === null
    ? value
    : undefined;

/** The reply to one decoded message, or undefined for a notification. */
export async function handle(
  message: unknown,
  server: Server,
): Promise<Reply | undefined> {
  if (!isObj(message) || message["jsonrpc"] !== "2.0")
    return fail(null, codes.invalidRequest, "not a JSON-RPC 2.0 message");
  const method = message["method"];
  if (typeof method !== "string")
    // A response to something we never asked: nothing to do.
    return "result" in message || "error" in message
      ? undefined
      : fail(idOf(message["id"]) ?? null, codes.invalidRequest, "no method");
  const id = idOf(message["id"]);
  // No id means a notification: never answered.
  if (id === undefined) return undefined;
  const params = isObj(message["params"]) ? message["params"] : {};
  switch (method) {
    case "initialize": {
      const wanted = params["protocolVersion"];
      const protocolVersion =
        knownProtocols.find((version) => version === wanted) ?? latestProtocol;
      return ok(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: server.name, version: server.version },
        ...(server.instructions === undefined
          ? {}
          : { instructions: server.instructions }),
      });
    }
    case "ping":
      return ok(id, {});
    case "tools/list":
      return ok(id, {
        tools: server.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const name = params["name"];
      if (typeof name !== "string")
        return fail(id, codes.invalidParams, "tools/call needs a tool name");
      const tool = server.tools.find((t) => t.name === name);
      if (tool === undefined)
        return fail(id, codes.invalidParams, `no such tool: ${name}`);
      try {
        const output = await tool.run();
        return ok(id, {
          content: [{ type: "text", text: output.text }],
          isError: output.isError,
        });
      } catch (error) {
        return ok(id, {
          content: [
            {
              type: "text",
              text: error instanceof Error ? error.message : String(error),
            },
          ],
          isError: true,
        });
      }
    }
    default:
      return fail(id, codes.methodNotFound, `method not found: ${method}`);
  }
}

/** One line of input: the reply to write, if any. */
export async function handleLine(
  line: string,
  server: Server,
): Promise<string | undefined> {
  if (line.trim() === "") return undefined;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return JSON.stringify(fail(null, codes.parse, "parse error"));
  }
  if (Array.isArray(message))
    return JSON.stringify(
      fail(null, codes.invalidRequest, "batches are not supported"),
    );
  const reply = await handle(message, server);
  return reply === undefined ? undefined : JSON.stringify(reply);
}

/** Serve until the input ends. Replies are written one per line, in order. */
export async function serveStdio(
  server: Server,
  input: AsyncIterable<string | Uint8Array>,
  write: (line: string) => void,
): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = "";
  const drain = async (final: boolean): Promise<void> => {
    let at = buffer.indexOf("\n");
    while (at >= 0) {
      const reply = await handleLine(buffer.slice(0, at), server);
      if (reply !== undefined) write(reply);
      buffer = buffer.slice(at + 1);
      at = buffer.indexOf("\n");
    }
    if (final && buffer.trim() !== "") {
      const reply = await handleLine(buffer, server);
      if (reply !== undefined) write(reply);
      buffer = "";
    }
  };
  for await (const chunk of input) {
    buffer +=
      typeof chunk === "string"
        ? chunk
        : decoder.decode(chunk, { stream: true });
    await drain(false);
  }
  await drain(true);
}
