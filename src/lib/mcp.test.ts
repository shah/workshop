import { describe, expect, test } from "bun:test";
import {
  handle,
  handleLine,
  knownProtocols,
  latestProtocol,
  serveStdio,
  type Server,
} from "./mcp.ts";

let calls = 0;
const server: Server = {
  name: "demo",
  version: "1.2.3",
  instructions: "read only",
  tools: [
    {
      name: "hello",
      description: "Says hello",
      run: async () => ({ text: "hello\n", isError: false }),
    },
    {
      name: "boom",
      description: "Fails",
      run: async () => {
        calls++;
        throw new Error("exploded");
      },
    },
    {
      name: "bad",
      description: "Exits 1",
      run: async () => ({ text: "nope", isError: true }),
    },
  ],
};
const call = (
  method: string,
  params?: unknown,
  id: number | string | null = 1,
): unknown => ({
  jsonrpc: "2.0",
  id,
  method,
  ...(params === undefined ? {} : { params }),
});

describe("protocol", () => {
  test("initialize echoes a known protocol, else the latest, and names the server", async () => {
    const known = await handle(
      call("initialize", { protocolVersion: "2024-11-05" }),
      server,
    );
    expect(known).toMatchObject({
      id: 1,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "demo", version: "1.2.3" },
        instructions: "read only",
        capabilities: { tools: { listChanged: false } },
      },
    });
    const other = await handle(
      call("initialize", { protocolVersion: "1999-01-01" }),
      server,
    );
    expect(other).toMatchObject({
      result: { protocolVersion: latestProtocol },
    });
    expect(knownProtocols).toContain(latestProtocol);
  });
  test("tools/list announces every tool as read-only with no arguments", async () => {
    const reply = await handle(call("tools/list"), server);
    expect(reply).toMatchObject({
      result: {
        tools: [
          {
            name: "hello",
            description: "Says hello",
            inputSchema: {
              type: "object",
              properties: {},
              additionalProperties: false,
            },
            annotations: { readOnlyHint: true },
          },
          { name: "boom" },
          { name: "bad" },
        ],
      },
    });
  });
  test("tools/call runs the tool, ignores any arguments, and reports failures as tool errors", async () => {
    expect(
      await handle(
        call("tools/call", { name: "hello", arguments: { evil: "--delete" } }),
        server,
      ),
    ).toMatchObject({
      result: { content: [{ type: "text", text: "hello\n" }], isError: false },
    });
    expect(
      await handle(call("tools/call", { name: "bad" }), server),
    ).toMatchObject({ result: { isError: true } });
    expect(
      await handle(call("tools/call", { name: "boom" }), server),
    ).toMatchObject({
      result: { content: [{ text: "exploded" }], isError: true },
    });
    expect(calls).toBe(1);
  });
  test("errors: unknown tool, missing name, unknown method, bad message", async () => {
    expect(
      await handle(call("tools/call", { name: "nope" }), server),
    ).toMatchObject({ error: { code: -32602 } });
    expect(await handle(call("tools/call", {}), server)).toMatchObject({
      error: { code: -32602 },
    });
    expect(await handle(call("resources/list"), server)).toMatchObject({
      error: { code: -32601 },
    });
    expect(await handle({ id: 1 }, server)).toMatchObject({
      error: { code: -32600 },
    });
    expect(await handle("text", server)).toMatchObject({
      error: { code: -32600 },
    });
  });
  test("notifications and responses get no reply; ping does", async () => {
    expect(
      await handle(
        { jsonrpc: "2.0", method: "notifications/initialized" },
        server,
      ),
    ).toBeUndefined();
    expect(
      await handle({ jsonrpc: "2.0", id: 5, result: {} }, server),
    ).toBeUndefined();
    expect(await handle(call("ping", undefined, "abc"), server)).toEqual({
      jsonrpc: "2.0",
      id: "abc",
      result: {},
    });
  });
});

describe("lines", () => {
  test("bad JSON and batches are errors, blank lines are ignored", async () => {
    expect(JSON.parse((await handleLine("{nope", server)) ?? "")).toMatchObject(
      { error: { code: -32700 } },
    );
    expect(JSON.parse((await handleLine("[]", server)) ?? "")).toMatchObject({
      error: { code: -32600 },
    });
    expect(await handleLine("   ", server)).toBeUndefined();
  });
  test("a stream is answered in order, even when messages split across chunks", async () => {
    const lines = [
      JSON.stringify(call("initialize", {}, 1)),
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      JSON.stringify(call("tools/call", { name: "hello" }, 2)),
    ].join("\n");
    const cut = Math.floor(lines.length / 2);
    async function* chunks(): AsyncGenerator<string | Uint8Array> {
      yield lines.slice(0, cut);
      yield new TextEncoder().encode(`${lines.slice(cut)}\n`);
    }
    const written: string[] = [];
    await serveStdio(server, chunks(), (line) => void written.push(line));
    expect(written.map((w) => JSON.parse(w).id)).toEqual([1, 2]);
  });
  test("a final line without a newline is still answered", async () => {
    async function* one(): AsyncGenerator<string> {
      yield JSON.stringify(call("ping"));
    }
    const written: string[] = [];
    await serveStdio(server, one(), (line) => void written.push(line));
    expect(written).toHaveLength(1);
  });
});
