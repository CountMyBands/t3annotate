import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, isInitializeRequest, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "t3annotate-reconnect-"));
vi.mock("electron", () => ({ shell: { openExternal: vi.fn() }, app: { getPath: () => dir } }));
vi.mock("../src/main/paths", () => ({ authPath: () => join(dir, "t3-auth.json"), t3Home: () => dir }));

const { T3 } = await import("../src/main/t3");

/** A stand-in T3 Code MCP server whose sessions can be forgotten, as a restart does. */
function fakeT3() {
  const sessions = new Map<string, StreamableHTTPServerTransport>();
  const sent: string[] = [];
  const http = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const id = req.headers["mcp-session-id"] as string | undefined;
    let transport = id ? sessions.get(id) : undefined;
    if (!transport) {
      if (id || !isInitializeRequest(body)) {
        res.writeHead(404).end();
        return;
      }
      const t = new StreamableHTTPServerTransport({
        sessionIdGenerator: randomUUID,
        enableJsonResponse: true,
        onsessioninitialized: (sid) => void sessions.set(sid, t),
      });
      const server = new Server({ name: "fake-t3", version: "1" }, { capabilities: { tools: {} } });
      server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
      server.setRequestHandler(CallToolRequestSchema, async (r) => {
        sent.push(String((r.params.arguments as { message?: string })?.message));
        return { content: [{ type: "text", text: "{}" }] };
      });
      await server.connect(t);
      transport = t;
    }
    await transport.handleRequest(req, res, body);
  });
  return { http, sent, restart: () => sessions.clear() };
}

describe("T3 connection", () => {
  const t3server = fakeT3();
  let url = "";
  beforeAll(async () => {
    await new Promise<void>((r) => t3server.http.listen(0, "127.0.0.1", r));
    const origin = `http://127.0.0.1:${(t3server.http.address() as AddressInfo).port}`;
    url = `${origin}/mcp`;
    writeFileSync(join(dir, "t3-auth.json"), JSON.stringify({ servers: { [origin]: { tokens: { access_token: "x", token_type: "bearer" } } } }));
  });
  afterAll(() => {
    (t3server.http as HttpServer).closeAllConnections();
    t3server.http.close();
  });

  it("reconnects once when T3 Code restarted and forgot the session", async () => {
    const t3 = new T3(url);
    await t3.sendWithFiles("thread-1", "first", []);
    t3server.restart();
    await t3.sendWithFiles("thread-1", "after restart", []);
    expect(t3server.sent).toEqual(["first", "after restart"]);
  });
});
