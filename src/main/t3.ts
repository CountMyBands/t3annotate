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
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { shell } from "electron";
import type { ProjectIconSpec, ProjectOption, ThreadOption } from "../shared/types";

/** A file to attach to a T3 message. T3 takes images up to 10 MB and other files up to 50 MB. */
export interface Upload {
  path: string;
  name: string;
  type: "image" | "file";
  mimeType: string;
}

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
import { authPath, t3Home } from "./paths";

interface StoredAuth {
  redirectUrl?: string;
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  savedAt?: number;
  /** The server's environment label (T3 Settings > name), for the thread picker. */
  label?: string;
}

/** Sign-ins, one per T3 server origin (this PC's, and each device reached through T3 Connect). */
interface AuthFile {
  servers: Record<string, StoredAuth>;
}

function readAuthFile(): AuthFile {
  try {
    const raw = JSON.parse(readFileSync(authPath(), "utf8"));
    if (raw && typeof raw.servers === "object") return raw as AuthFile;
    // Earlier versions kept a single sign-in with its origin alongside.
    if (raw && typeof raw.origin === "string") {
      const { origin, ...rest } = raw;
      return { servers: { [origin]: rest } };
    }
  } catch {
    // no file yet
  }
  return { servers: {} };
}

const readAuth = (origin: string): StoredAuth => readAuthFile().servers[origin] ?? {};

function writeAuth(origin: string, auth: StoredAuth | null): void {
  const file = readAuthFile();
  if (auth) file.servers[origin] = auth;
  else delete file.servers[origin];
  writeFileSync(authPath(), JSON.stringify(file, null, 2));
}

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

/** MCP URL of the T3 server on this PC, from T3's server-runtime.json. */
export const localMcpUrl = (): string => `${localT3Origin()}/mcp`;

/** True when T3 Code's server has run on this PC (it publishes its address there). */
export const localT3Present = (): boolean => existsSync(join(t3Home(), "userdata", "server-runtime.json"));

/**
 * Checks that a URL is a T3 Code MCP endpoint (it publishes T3's OAuth metadata) and returns it
 * normalized. Throws a readable error otherwise.
 */
export async function checkT3ServerUrl(input: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error("That isn't a URL. Copy it from T3 Code: Settings > Sharing & access > Use T3 Code in another app (MCP).");
  }
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error("Use the https URL T3 Code shows for MCP.");
  }
  if (url.pathname === "/" || url.pathname === "") url.pathname = "/mcp";
  const metadata = `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
  let ok = false;
  try {
    const res = await fetch(metadata, { signal: AbortSignal.timeout(10_000) });
    const json = res.ok ? ((await res.json()) as { resource?: string; resource_name?: string }) : null;
    ok = !!json && json.resource === `${url.origin}${url.pathname}`;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error("No T3 Code server answered at that URL. Check the URL, and that the other device is on.");
  return `${url.origin}${url.pathname}`;
}

function localT3Origin(): string {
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
    const auth = readAuth(this.origin);
    return auth.redirectUrl === this.redirect ? auth.client : undefined;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    writeAuth(this.origin, { ...readAuth(this.origin), redirectUrl: this.redirect, client });
  }
  tokens() {
    return readAuth(this.origin).tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    writeAuth(this.origin, { ...readAuth(this.origin), tokens, savedAt: Date.now() });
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
    const auth = readAuth(this.origin);
    if (scope === "all" || scope === "tokens") delete auth.tokens;
    if (scope === "all" || scope === "client") delete auth.client;
    writeAuth(this.origin, auth);
  }
}

/** One T3 Code server: this PC's, or another device's through T3 Connect. */
interface RawProject {
  id: string;
  title: string;
  workspaceRoot?: string;
  faviconPath?: string | null;
  projectIcon?: ProjectIconSpec | null;
}

interface RawThread {
  threadId: string;
  projectId: string;
  title: string;
  pinned?: boolean;
  parentThreadId?: string | null;
  updatedAt: string;
  status?: string;
}

export class T3 {
  private client: Client | null = null;
  lastAuthUrl: string | null = null;
  private signingIn: Promise<void> | null = null;
  private connecting: Promise<Client> | null = null;
  readonly origin: string;

  constructor(readonly mcpUrl: string) {
    this.origin = new URL(mcpUrl).origin;
  }

  /** The T3 server on this PC (sign-in can use a code from the local t3 CLI). */
  get isLocal(): boolean {
    return this.origin === localT3Origin();
  }

  /** Tokens saved for this server (they last 30 days and cannot be refreshed). */
  get signedIn(): boolean {
    return !!readAuth(this.origin).tokens?.access_token;
  }

  get signedInAt(): number | null {
    const auth = readAuth(this.origin);
    return auth.tokens ? (auth.savedAt ?? null) : null;
  }

  /** The environment's name in T3, saved after the first listing. */
  get label(): string | null {
    return readAuth(this.origin).label ?? null;
  }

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
    const origin = this.origin;
    if (!this.signedIn) throw new UnauthorizedError("Not signed in to T3.");
    const redirect = readAuth(origin).redirectUrl ?? "http://127.0.0.1:0/callback";
    const provider = new Provider(origin, redirect, () => {
      // A redirect here means the saved tokens were rejected; sign-in is a separate, explicit step.
    });
    const transport = new StreamableHTTPClientTransport(new URL(this.mcpUrl), { authProvider: provider });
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
    const origin = this.origin;
    // Make the code up front, so it's on the clipboard before the approval page opens. Only for this
    // PC's server: through T3 Connect you approve with your T3 Connect account instead.
    const pairing = this.isLocal ? await createPairingCode() : null;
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
    const saved = readAuth(origin).redirectUrl;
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
      const transport = new StreamableHTTPClientTransport(new URL(this.mcpUrl), { authProvider: provider });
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

  /** Drops the connection (the server changed); the next call reconnects to the new one. */
  disconnect(): void {
    void this.client?.close();
    this.client = null;
  }

  signOut(): void {
    void this.client?.close();
    this.client = null;
    writeAuth(this.origin, null);
  }

  private async call<T>(name: string, args: Record<string, unknown>, retried = false): Promise<T> {
    const client = await this.connect();
    let result;
    try {
      result = await client.callTool({ name, arguments: args });
    } catch (error) {
      if (/401|unauthori[sz]ed/i.test(String(error))) {
        this.client = null;
        new Provider(this.origin, "", () => {}).invalidateCredentials("tokens");
        throw new UnauthorizedError("T3 sign-in expired.");
      }
      // T3 Code restarted and forgot this connection. The call never ran, so reconnect and retry once.
      if (!retried && isStaleSession(error)) {
        if (this.client === client) this.client = null;
        void client.close().catch(() => {});
        return this.call(name, args, true);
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

  private async listProjects(): Promise<RawProject[]> {
    const projects: RawProject[] = [];
    for (let cursor: number | undefined = 0; cursor !== undefined && cursor !== null; ) {
      const page: { projects: RawProject[]; nextCursor?: number | null } = await this.call("t3_project_list", {
        cursor,
        limit: 100,
      });
      projects.push(...page.projects);
      cursor = page.nextCursor ?? undefined;
    }
    return projects;
  }

  /** Unsettled threads in every project, at most 10 pages. */
  private async listRawThreads(): Promise<RawThread[]> {
    const threads: RawThread[] = [];
    for (let cursor: number | undefined = 0, pages = 0; cursor !== undefined && pages < 10; pages++) {
      const page: { threads: RawThread[]; nextCursor?: number | null } = await this.call("t3_thread_list", {
        allProjects: true,
        settled: false,
        cursor,
        limit: 100,
      });
      threads.push(...page.threads);
      cursor = page.nextCursor ?? undefined;
    }
    return threads;
  }

  async listThreads(): Promise<{ threads: ThreadOption[]; projects: ProjectOption[] }> {
    // One connection first, then the name, projects and threads all at once.
    await this.connect();
    // The environment's own name ("Settings > name" in T3), to tell devices apart in the picker.
    const named = this.call<{ label?: string }>("t3_environment_read", {}).then(
      (env) => {
        if (env?.label && env.label !== this.label) writeAuth(this.origin, { ...readAuth(this.origin), label: env.label });
      },
      () => {}, // older servers: keep the address as the name
    );
    const [projects, rawThreads] = await Promise.all([this.listProjects(), this.listRawThreads(), named]);
    const byId = new Map(
      projects.map((p) => [
        p.id,
        {
          title: p.title,
          icon: p.projectIcon ?? null,
          // T3 only serves favicon files to its own app, so another device's are out of reach; the same
          // path on this PC would be some other folder (or nothing), so those show T3's monogram.
          favicon: p.projectIcon || !this.isLocal ? null : resolveProjectFavicon(p.workspaceRoot, p.faviconPath),
        },
      ]),
    );
    const threads: ThreadOption[] = rawThreads
      .filter((t) => !t.parentThreadId) // subagent threads
      .map((t) => ({
        id: t.threadId,
        title: t.title || "Untitled thread",
        projectId: t.projectId,
        projectTitle: byId.get(t.projectId)?.title ?? "Project",
        projectIcon: byId.get(t.projectId)?.icon ?? null,
        projectFavicon: byId.get(t.projectId)?.favicon ?? null,
        pinned: !!t.pinned,
        updatedAt: t.updatedAt,
        status: t.status,
        serverUrl: this.mcpUrl,
      }));
    threads.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
    const projectOptions: ProjectOption[] = projects.map((p) => ({
      id: p.id,
      title: p.title,
      icon: byId.get(p.id)?.icon ?? null,
      favicon: byId.get(p.id)?.favicon ?? null,
      serverUrl: this.mcpUrl,
    }));
    return { threads, projects: projectOptions };
  }

  /** Uploads files to this server, ready to attach to one message. */
  async upload(files: Upload[]): Promise<Array<Omit<Upload, "path"> & { id: string; sizeBytes: number }>> {
    const attachments = [];
    for (const file of files) {
      const bytes = readFileSync(file.path);
      const upload = { type: file.type, name: file.name, mimeType: file.mimeType, sizeBytes: bytes.length };
      const prepared: { attachmentId: string; uploadUrl?: string; relativeUrl?: string } = await this.call(
        "t3_attachment_prepare_upload",
        { upload },
      );
      const url = prepared.uploadUrl ?? new URL(prepared.relativeUrl ?? "", this.origin).toString();
      const res = await fetch(url, { method: "POST", body: bytes, headers: { "content-type": file.mimeType } });
      if (!res.ok) throw new Error(`Uploading ${file.name} failed: ${res.status} ${await res.text()}`);
      attachments.push({ ...upload, id: prepared.attachmentId });
    }
    return attachments;
  }

  /** Sends one message with the files attached. */
  async sendWithFiles(threadId: string, message: string, files: Upload[]): Promise<void> {
    const attachments = await this.upload(files);
    if (attachments.length) await this.call("t3_thread_send_attachments", { threadId, message, attachments });
    else await this.call("t3_thread_send", { threadId, message });
  }

  /**
   * Makes a new thread in a project with the message (and files) as its first prompt, and returns
   * its id. `requestKey` makes a retry reuse the thread instead of making a second one.
   */
  async newThread(
    projectId: string,
    title: string | null,
    message: string,
    files: Upload[],
    requestKey: string,
  ): Promise<string> {
    const attachments = await this.upload(files);
    const launched: { threadId: string } = await this.call("t3_thread_launch", {
      projectId,
      title: title ?? "Screen annotation",
      // No name typed: T3 names the thread from the message, as it does for a new chat.
      ...(title ? {} : { generateTitle: true }),
      message,
      ...(attachments.length ? { attachments } : {}),
      clientRequestId: requestKey,
    });
    return launched.threadId;
  }
}

/**
 * True when T3 Code turned a call away without running it: a 404 means the server no longer knows
 * the MCP session (it restarted), and a refused connection means nothing was listening yet.
 */
export function isStaleSession(error: unknown): boolean {
  if (error instanceof StreamableHTTPError && error.code === 404) return true;
  const cause = (error as { cause?: { code?: string } } | null)?.cause;
  return cause?.code === "ECONNREFUSED";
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
