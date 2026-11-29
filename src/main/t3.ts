// T3 Code client: the running server's MCP endpoint with OAuth (real image attachments),
// and the `t3 thread send` CLI as a text-only fallback.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, normalize } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { shell } from "electron";
import type { ProjectIconSpec, ThreadOption } from "../shared/types";
import { authPath, t3Home } from "./paths";

interface StoredAuth {
  origin?: string;
  redirectUrl?: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  savedAt?: number;
}

const readAuth = (): StoredAuth => {
  try {
    return JSON.parse(readFileSync(authPath(), "utf8"));
  } catch {
    return {};
  }
};
const writeAuth = (auth: StoredAuth) => writeFileSync(authPath(), JSON.stringify(auth, null, 2));

// T3's own favicon search order (apps/server/src/project/ProjectFaviconResolver.ts), minus .icns,
// which a browser can't draw, and minus icons declared inside HTML files.
const FAVICON_CANDIDATES = [
  "favicon.svg",
  "favicon.ico",
  "favicon.png",
  "public/favicon.svg",
  "public/favicon.ico",
  "public/favicon.png",
  "app/favicon.ico",
  "app/favicon.png",
  "app/icon.svg",
  "app/icon.png",
  "app/icon.ico",
  "src/favicon.ico",
  "src/favicon.svg",
  "src/app/favicon.ico",
  "src/app/icon.svg",
  "src/app/icon.png",
  "assets/icon.svg",
  "assets/icon.png",
  "assets/logo.svg",
  "assets/logo.png",
  ".idea/icon.svg",
  "web/favicon.png",
];

/** Favicon files T3 Annotate may serve to its own windows (project icons next to thread titles). */
export const allowedIconPaths = new Set<string>();

function resolveProjectFavicon(workspaceRoot: string | undefined, faviconPath: string | null | undefined): string | null {
  const found =
    faviconPath && !faviconPath.endsWith(".icns") && existsSync(faviconPath)
      ? faviconPath
      : workspaceRoot
        ? (FAVICON_CANDIDATES.map((c) => join(workspaceRoot, c)).find((p) => existsSync(p)) ?? null)
        : null;
  if (found) allowedIconPaths.add(normalize(found));
  return found;
}

export function t3Origin(): string {
  try {
    const runtime = JSON.parse(readFileSync(join(t3Home(), "userdata", "server-runtime.json"), "utf8"));
    if (typeof runtime.origin === "string") return runtime.origin;
  } catch {
    // fall through
  }
  return "http://127.0.0.1:3773";
}

class Provider implements OAuthClientProvider {
  private verifier = "";
  state?: () => string;
  constructor(
    private readonly origin: string,
    private readonly redirect: string,
    private readonly onRedirect: (url: URL) => void,
  ) {}

  get redirectUrl() {
    return this.redirect;
  }
  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "T3 Annotate",
      redirect_uris: [this.redirect],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  clientInformation() {
    const auth = readAuth();
    if (auth.origin !== this.origin || auth.redirectUrl !== this.redirect) return undefined;
    return auth.client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    writeAuth({ ...readAuth(), origin: this.origin, redirectUrl: this.redirect, client });
  }
  tokens() {
    const auth = readAuth();
    return auth.origin === this.origin ? auth.tokens : undefined;
  }
  saveTokens(tokens: OAuthTokens) {
    writeAuth({ ...readAuth(), origin: this.origin, tokens, savedAt: Date.now() });
  }
  redirectToAuthorization(url: URL) {
    this.onRedirect(url);
  }
  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }
  codeVerifier() {
    return this.verifier;
  }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    const auth = readAuth();
    if (scope === "all" || scope === "tokens") delete auth.tokens;
    if (scope === "all" || scope === "client") delete auth.client;
    writeAuth(auth);
  }
}

/** When the saved sign-in was made, for the home window. */
export function savedTokensAt(): number | null {
  const auth = readAuth();
  return auth.origin === t3Origin() && auth.tokens ? (auth.savedAt ?? null) : null;
}

/** Tokens saved for this T3 server (they last 30 days and cannot be refreshed). */
export function hasSavedTokens(): boolean {
  const auth = readAuth();
  return auth.origin === t3Origin() && !!auth.tokens?.access_token;
}

export class T3 {
  private client: Client | null = null;
  lastAuthUrl: string | null = null;
  private signingIn: Promise<void> | null = null;

  private connecting: Promise<Client> | null = null;

  /** Connects with saved tokens. Throws UnauthorizedError when a sign-in is needed. */
  connect(): Promise<Client> {
    if (this.client) return Promise.resolve(this.client);
    // Calls that arrive together (review card + home window) share one connection attempt.
    this.connecting ??= this.openClient().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async openClient(): Promise<Client> {
    if (this.client) return this.client;
    const origin = t3Origin();
    if (!hasSavedTokens()) throw new UnauthorizedError("Not signed in to T3.");
    const redirect = readAuth().redirectUrl ?? "http://127.0.0.1:0/callback";
    const provider = new Provider(origin, redirect, () => {
      // A redirect here means the saved tokens were rejected; sign-in is a separate, explicit step.
    });
    const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: provider });
    const client = new Client({ name: "T3 Annotate", version: "0.1.0" });
    try {
      await client.connect(transport);
    } catch (error) {
      await transport.close().catch(() => {});
      if (error instanceof UnauthorizedError || /401|unauthori[sz]ed/i.test(String(error))) {
        provider.invalidateCredentials("tokens");
        throw new UnauthorizedError("T3 sign-in expired.");
      }
      throw error;
    }
    this.client = client;
    transport.onclose = () => {
      if (this.client === client) this.client = null;
    };
    return client;
  }

  /**
   * Opens T3's approval page in the browser and waits for the redirect back to a loopback port.
   * You pick the access level there; Full access is needed to send to full-access threads.
   */
  signIn(onCode?: (code: PairingCode | null) => void): Promise<void> {
    if (this.signingIn) return this.signingIn;
    this.signingIn = this.runSignIn(onCode).finally(() => {
      this.signingIn = null;
    });
    return this.signingIn;
  }

  private async runSignIn(onCode?: (code: PairingCode | null) => void): Promise<void> {
    const origin = t3Origin();
    // Make the code up front, so it's on the clipboard before the approval page opens.
    const pairing = await createPairingCode();
    onCode?.(pairing);
    const state = randomBytes(16).toString("hex");
    let resolveCode!: (code: string) => void;
    let rejectCode!: (error: Error) => void;
    const codePromise = new Promise<string>((res, rej) => {
      resolveCode = res;
      rejectCode = rej;
    });
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      const ok = code && url.searchParams.get("state") === state;
      res.writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><meta charset="utf-8"><title>T3 Annotate</title><body style="font:15px system-ui;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0">${
          ok ? "T3 Annotate is connected to T3 Code. You can close this tab." : `Sign-in failed: ${error ?? "bad state"}`
        }</body>`,
      );
      if (ok) resolveCode(code);
      else rejectCode(new Error(`T3 sign-in failed: ${error ?? "state mismatch"}`));
    });
    // Reuse the registered port when it is free, so the client registration stays valid.
    const saved = readAuth().redirectUrl;
    const savedPort = saved ? Number(new URL(saved).port) : 0;
    await new Promise<void>((resolve) => {
      server.once("error", () => server.listen(0, "127.0.0.1", resolve));
      server.listen(savedPort, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;
    const redirect = `http://127.0.0.1:${port}/callback`;
    const timer = setTimeout(() => rejectCode(new Error("T3 sign-in timed out.")), 10 * 60_000);
    try {
      const provider = new Provider(origin, redirect, (url) => {
        if (!url.searchParams.has("state")) url.searchParams.set("state", state);
        this.lastAuthUrl = url.toString();
        // Tests check the flow up to T3's approval page without opening a browser.
        if (process.env.T3ANNOTATE_TEST_NO_BROWSER === "1") console.log(`[t3] authorize: ${url}`);
        else void shell.openExternal(url.toString());
      });
      provider.state = () => state;
      provider.invalidateCredentials("tokens");
      const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { authProvider: provider });
      const client = new Client({ name: "T3 Annotate", version: "0.1.0" });
      try {
        await client.connect(transport);
        this.client = client; // already authorised (should not happen after invalidating)
        return;
      } catch (error) {
        if (!(error instanceof UnauthorizedError)) throw error;
      }
      const code = await codePromise;
      await transport.finishAuth(code);
      await transport.close().catch(() => {});
      this.client = null;
      await this.connect();
    } finally {
      clearTimeout(timer);
      server.close();
    }
  }

  signOut(): void {
    void this.client?.close();
    this.client = null;
    writeAuth({});
  }

  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const client = await this.connect();
    let result;
    try {
      result = await client.callTool({ name, arguments: args });
    } catch (error) {
      if (/401|unauthori[sz]ed/i.test(String(error))) {
        this.client = null;
        new Provider(t3Origin(), "", () => {}).invalidateCredentials("tokens");
        throw new UnauthorizedError("T3 sign-in expired.");
      }
      throw error;
    }
    const content = result.content as Array<{ type: string; text?: string }> | undefined;
    const text = content?.find((c) => c.type === "text")?.text ?? "";
    if (result.isError) throw new Error(text || `${name} failed`);
    if (result.structuredContent) return result.structuredContent as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  async listThreads(): Promise<ThreadOption[]> {
    const projects: Array<{
      id: string;
      title: string;
      workspaceRoot?: string;
      faviconPath?: string | null;
      projectIcon?: ProjectIconSpec | null;
    }> = [];
    for (let cursor: number | undefined = 0; cursor !== undefined && cursor !== null; ) {
      const page: { projects: typeof projects; nextCursor?: number | null } = await this.call("t3_project_list", {
        cursor,
        limit: 100,
      });
      projects.push(...page.projects);
      cursor = page.nextCursor ?? undefined;
    }
    const byId = new Map(
      projects.map((p) => [
        p.id,
        {
          title: p.title,
          icon: p.projectIcon ?? null,
          favicon: p.projectIcon ? null : resolveProjectFavicon(p.workspaceRoot, p.faviconPath),
        },
      ]),
    );
    const threads: ThreadOption[] = [];
    for (let cursor: number | undefined = 0, pages = 0; cursor !== undefined && pages < 10; pages++) {
      const page: {
        threads: Array<{
          threadId: string;
          projectId: string;
          title: string;
          pinned?: boolean;
          parentThreadId?: string | null;
          updatedAt: string;
          status?: string;
        }>;
        nextCursor?: number | null;
      } = await this.call("t3_thread_list", { allProjects: true, settled: false, cursor, limit: 100 });
      for (const t of page.threads) {
        if (t.parentThreadId) continue; // subagent threads
        threads.push({
          id: t.threadId,
          title: t.title || "Untitled thread",
          projectId: t.projectId,
          projectTitle: byId.get(t.projectId)?.title ?? "Project",
          projectIcon: byId.get(t.projectId)?.icon ?? null,
          projectFavicon: byId.get(t.projectId)?.favicon ?? null,
          pinned: !!t.pinned,
          updatedAt: t.updatedAt,
          status: t.status,
        });
      }
      cursor = page.nextCursor ?? undefined;
    }
    threads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
    return threads;
  }

  /** Uploads images and sends one message with them attached. */
  async sendWithImages(threadId: string, message: string, images: Array<{ path: string; name: string }>): Promise<void> {
    const attachments = [];
    for (const image of images) {
      const bytes = readFileSync(image.path);
      const upload = { type: "image", name: image.name, mimeType: "image/jpeg", sizeBytes: statSync(image.path).size };
      const prepared: { attachmentId: string; uploadUrl?: string; relativeUrl?: string } = await this.call(
        "t3_attachment_prepare_upload",
        { upload },
      );
      const url = prepared.uploadUrl ?? new URL(prepared.relativeUrl ?? "", t3Origin()).toString();
      const res = await fetch(url, { method: "POST", body: bytes, headers: { "content-type": "image/jpeg" } });
      if (!res.ok) throw new Error(`Uploading ${image.name} failed: ${res.status} ${await res.text()}`);
      attachments.push({ ...upload, id: prepared.attachmentId });
    }
    await this.call("t3_thread_send_attachments", { threadId, message, attachments });
  }
}

/** Text-only fallback through the T3 CLI (`t3 thread send <id> -`, message on stdin). */
export interface PairingCode {
  code: string;
  expiresAt: string | null;
}

/**
 * A one-time sign-in code from the local T3 server (`t3 auth pairing create`), for T3's approval
 * page when the browser isn't signed in to T3. Valid 10 minutes. Null if the t3 CLI isn't there.
 */
export function createPairingCode(): Promise<PairingCode | null> {
  const t3 = join(t3Home(), "bin", process.platform === "win32" ? "t3.cmd" : "t3");
  if (!existsSync(t3)) return Promise.resolve(null);
  return new Promise((resolve) => {
    // t3.cmd runs through the shell, so the label is quoted to keep its spaces.
    const child = spawn(t3, ["auth", "pairing", "create", "--ttl", "10m", "--label", '"T3 Annotate sign-in"'], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32",
    });
    let out = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (out += String(d)));
    child.once("error", () => resolve(null));
    child.once("exit", () => {
      const code = /Token:\s*(\S+)/.exec(out)?.[1];
      resolve(code ? { code, expiresAt: /Expires at:\s*(\S+)/.exec(out)?.[1] ?? null } : null);
    });
  });
}

export function sendViaCli(threadId: string, message: string): Promise<void> {
  const t3 = join(t3Home(), "bin", process.platform === "win32" ? "t3.cmd" : "t3");
  return new Promise((resolve, reject) => {
    const child = spawn(t3, ["thread", "send", threadId, "-"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32",
    });
    let err = "";
    child.stderr.on("data", (d) => (err += String(d)));
    child.stdout.on("data", (d) => (err += String(d)));
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`t3 thread send failed (${code}): ${err.trim()}`))));
    child.stdin.end(message);
  });
}

export { UnauthorizedError };
