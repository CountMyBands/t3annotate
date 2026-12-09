// Settings pages of the home window, laid out like T3 Code's settings: one page per area,
// sections with a title and a one-line description, and related controls together.
import {
  EllipsisIcon,
  FolderOpenIcon,
  GlobeIcon,
  InfoIcon,
  Link2Icon,
  LogInIcon,
  LogOutIcon,
  MonitorIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { NumberField, NumberFieldDecrement, NumberFieldGroup, NumberFieldIncrement, NumberFieldInput } from "~/components/ui/number-field";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { cn } from "~/lib/utils";
import { MOUSE_LABELS, MOUSE_PREFIX, type MouseButtonName, shortcutKeys } from "../../../../shared/labels";
import type { Overview } from "../../../../shared/types";
import { PairingCode, usePairingCode } from "../PairingCode";
import type { HomeApi } from "./HomeApp";
import { LevelMeter, MicSelect, useMicLevel, type MicDevice } from "./mic";
import { fmtWhen, PageHeader, SettingsRow, SettingsSection } from "./parts";

const cleanError = (e: unknown) =>
  String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

/** Saves a settings patch and keeps the last error, shown at the top of the page. */
function useSettingUpdate(api: HomeApi) {
  const [error, setError] = useState<string | null>(null);
  const set = async (patch: Parameters<HomeApi["update"]>[0]) => setError(await api.update(patch));
  return [error, set] as const;
}

function Page({ title, description, error, children }: { title: string; description?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description={description} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex flex-col gap-8">{children}</div>
    </div>
  );
}

export function Notice({ tone, children, className }: { tone: "error" | "info" | "warning"; children: ReactNode; className?: string }) {
  const Icon = tone === "info" ? InfoIcon : TriangleAlertIcon;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
        tone === "error" && "bg-destructive/8 text-destructive-foreground dark:bg-destructive/16",
        tone === "info" && "bg-info/8 text-info-foreground dark:bg-info/16",
        tone === "warning" && "bg-warning/8 text-warning-foreground dark:bg-warning/16",
        className,
      )}
    >
      <Icon className="mt-px size-3.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

/** A choice between a few named options, T3's segmented toggle group. */
function Segmented<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: Array<{ value: T; label: string }>;
  value: T;
  onChange(value: T): void;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        const v = next[0] as T | undefined;
        if (v && v !== value) onChange(v);
      }}
    >
      {items.map((item) => (
        <Toggle key={item.value} value={item.value}>
          {item.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

function SimpleSelect({
  items,
  value,
  onChange,
  className,
}: {
  items: Array<{ value: string; label: string }>;
  value: string;
  onChange(value: string): void;
  className?: string;
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v != null && onChange(String(v))}>
      <SelectTrigger className={cn("w-52", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

// ── General ─────────────────────────────────────────────────────────────────────────────

export function GeneralSettings({ api }: { api: HomeApi }) {
  const { overview } = api;
  const s = overview.settings;
  const [error, set] = useSettingUpdate(api);
  return (
    <Page title="General" error={error}>
      <SettingsSection title="Shortcuts" description="They work everywhere, even while another app has focus.">
        <BindingRow
          title="Start and finish an annotation"
          description="Press once to start recording, again to stop and review."
          kind="shortcut"
          value={s.hotkey}
          onShortcut={(hotkey) => void set({ hotkey })}
        />
        <BindingRow
          title="Cancel the recording"
          description="Throws away the annotation you're recording, without transcribing it. Optional."
          kind="shortcut"
          value={s.cancelHotkey}
          onShortcut={(cancelHotkey) => void set({ cancelHotkey })}
          onClear={s.cancelHotkey ? () => void set({ cancelHotkey: "" }) : undefined}
        />
      </SettingsSection>

      <SettingsSection title="Overlay" description="The recording pill, and the review card that replaces it when you finish.">
        <SettingsRow
          title="Position"
          description={
            s.pillAnchor
              ? "You dragged it somewhere else. Reset puts it back at the edge below."
              : "Edge of the screen it sits on. Drag the pill to put it anywhere."
          }
          control={
            <>
              {s.pillAnchor ? (
                <Button size="xs" variant="outline" onClick={() => void set({ pillAnchor: null })}>
                  Reset position
                </Button>
              ) : null}
              <Segmented
                label="Pill position"
                items={[
                  { value: "bottom", label: "Bottom" },
                  { value: "top", label: "Top" },
                ]}
                value={s.pillPosition}
                onChange={(pillPosition) => void set({ pillPosition })}
              />
            </>
          }
        />
      </SettingsSection>

      <SettingsSection title="App">
        <SettingsRow
          title="Start with Windows"
          description="Opens quietly in the tray when you sign in to Windows."
          control={
            <Switch
              checked={overview.startWithWindows}
              onCheckedChange={async (on) => api.setOverview((await window.t3annotate.invoke("home:setStartWithWindows", on)) as Overview)}
            />
          }
        />
        <SettingsRow
          title="Log file"
          description="What T3 Annotate did, to attach when you report a problem."
          control={
            <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openLogs")}>
              <FolderOpenIcon /> Open log
            </Button>
          }
        />
      </SettingsSection>
    </Page>
  );
}

// ── Capture & laser ─────────────────────────────────────────────────────────────────────

const LASER_COLORS: Array<{ value: Overview["settings"]["laserColor"]; label: string; swatch: string }> = [
  { value: "red", label: "Red", swatch: "rgb(255 48 64)" },
  { value: "yellow", label: "Yellow", swatch: "rgb(255 214 10)" },
  { value: "green", label: "Green", swatch: "rgb(48 230 110)" },
  { value: "cyan", label: "Cyan", swatch: "rgb(40 210 255)" },
  { value: "magenta", label: "Magenta", swatch: "rgb(255 64 220)" },
  { value: "white", label: "White", swatch: "rgb(235 235 245)" },
];

/** What Keep for falls back to when you turn deleting old recordings back on. */
const DEFAULT_KEEP_DAYS = 30;

export function CaptureSettings({ api }: { api: HomeApi }) {
  const { overview } = api;
  const s = overview.settings;
  const [error, set] = useSettingUpdate(api);
  return (
    <Page title="Capture & laser" error={error}>
      <SettingsSection title="Laser">
        <BindingRow
          title="Laser trigger"
          description="Any key, or the middle, right, back or forward mouse button. Only taken over while you record."
          kind="trigger"
          value={s.laserButton === "key" ? `key:${s.laserKey?.label ?? ""}` : `${MOUSE_PREFIX}${s.laserButton}`}
          onTrigger={(laserButton, laserKey) => void set({ laserButton, laserKey })}
        />
        <SettingsRow
          title="How it draws"
          description={
            s.laserMode === "toggle"
              ? "Press the trigger once to start drawing and again to stop. Easier for long strokes."
              : "Draw while you hold the trigger; the trail fades when you let go."
          }
          control={
            <Segmented
              label="How the laser draws"
              items={[
                { value: "hold", label: "Hold" },
                { value: "toggle", label: "Toggle" },
              ]}
              value={s.laserMode}
              onChange={(laserMode) => void set({ laserMode })}
            />
          }
        />
        <SettingsRow
          title="Color"
          control={
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Laser color">
              {LASER_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={s.laserColor === c.value}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => void set({ laserColor: c.value })}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border border-transparent transition-colors hover:border-input",
                    s.laserColor === c.value && "border-ring",
                  )}
                >
                  <span className="size-4 rounded-full" style={{ background: c.swatch }} />
                </button>
              ))}
            </div>
          }
        />
        <SettingsRow
          title="Thickness"
          control={
            <Segmented
              label="Laser thickness"
              items={[
                { value: "thin", label: "Thin" },
                { value: "medium", label: "Medium" },
                { value: "thick", label: "Thick" },
              ]}
              value={s.laserWidth}
              onChange={(laserWidth) => void set({ laserWidth })}
            />
          }
        />
        <SettingsRow
          title="Trail fade"
          description="How long a stroke stays on screen after it ends."
          control={
            <NumberSetting
              value={s.laserFadeMs / 1000}
              min={0.1}
              max={30}
              step={0.1}
              unit="seconds"
              onCommit={(v) => void set({ laserFadeMs: Math.round(v * 1000) })}
            />
          }
        />
      </SettingsSection>

      <SettingsSection title="Recording">
        <SettingsRow
          title="Display to record"
          description="Point on this display; strokes on other displays won't line up with the video."
          control={
            <SimpleSelect
              items={overview.displays.map((d) => ({ value: String(d.index), label: d.label }))}
              value={String(Math.min(s.captureOutput, Math.max(0, overview.displays.length - 1)))}
              onChange={(v) => void set({ captureOutput: Number(v) })}
            />
          }
        />
        <SettingsRow
          title="Frame rate"
          description="Higher is smoother video and bigger files."
          control={<NumberSetting value={s.framerate} min={5} max={60} step={5} unit="fps" onCommit={(framerate) => void set({ framerate })} />}
        />
        <SettingsRow
          title="Speech without the laser"
          description="Things you say while not pointing become their own notes, with a frame from that moment."
          control={<Switch checked={s.includeUnpointed} onCheckedChange={(includeUnpointed) => void set({ includeUnpointed })} />}
        />
        <SettingsRow
          title="Keys and clicks"
          description="Each note says which keys and mouse buttons you pressed. Typing is counted, never spelled out."
          control={<Switch checked={s.logInput} onCheckedChange={(logInput) => void set({ logInput })} />}
        />
      </SettingsSection>

      <SettingsSection title="Saved recordings" description="Each annotation keeps its video, frames and transcript on this PC.">
        <SettingsRow
          title="Delete old recordings"
          description={
            s.keepDays > 0
              ? "Recordings older than this are deleted when T3 Annotate starts."
              : "Recordings are kept forever."
          }
          control={
            <>
              {s.keepDays > 0 ? (
                <NumberSetting value={s.keepDays} min={1} max={3650} step={1} unit="days" onCommit={(keepDays) => void set({ keepDays })} />
              ) : null}
              <Switch
                aria-label="Delete old recordings"
                checked={s.keepDays > 0}
                onCheckedChange={(on) => void set({ keepDays: on ? DEFAULT_KEEP_DAYS : 0 })}
              />
            </>
          }
        />
        <SettingsRow
          title="Folder"
          description={<span className="break-all font-mono">{overview.recordingsDir}</span>}
          control={
            <Button size="sm" variant="outline" onClick={() => window.t3annotate.send("home:openPath", overview.recordingsDir)}>
              <FolderOpenIcon /> Open
            </Button>
          }
        />
      </SettingsSection>
    </Page>
  );
}

// ── Audio & speech ──────────────────────────────────────────────────────────────────────

export function AudioSettings({ api, devices }: { api: HomeApi; devices: MicDevice[] }) {
  const s = api.overview.settings;
  const sp = api.overview.speech;
  const [error, set] = useSettingUpdate(api);
  const [retrying, setRetrying] = useState(false);
  const level = useMicLevel(s.micDeviceId, true);
  const current = devices.find((d) => d.deviceId === (s.micDeviceId ?? "default"))?.label ?? s.micLabel ?? "";
  const fixes = Object.keys(s.replacements).length;
  const retry = async () => {
    setRetrying(true);
    try {
      await window.t3annotate.invoke("setup:recheck");
    } finally {
      setRetrying(false);
    }
  };
  return (
    <Page title="Audio & speech" error={error}>
      <SettingsSection title="Microphone">
        <SettingsRow
          title="Input device"
          description="Default follows the Windows sound settings."
          control={
            <MicSelect
              className="w-64"
              devices={devices}
              value={s.micDeviceId}
              onChange={(d) => void set({ micDeviceId: d?.deviceId ?? null, micLabel: d?.label ?? null })}
            />
          }
        >
          {/Remote Audio/i.test(current) ? (
            <Notice tone="info">
              You're on Remote Desktop, so this is the remote computer's mic ("Remote Audio"). Your real mic shows up when
              you're at the PC.
            </Notice>
          ) : null}
        </SettingsRow>
        <SettingsRow title="Input level" control={<LevelMeter level={level} />} />
        <SettingsRow
          title="Sound cues"
          description="A short tone when recording starts and stops."
          control={<Switch checked={s.soundCues} onCheckedChange={(soundCues) => void set({ soundCues })} />}
        />
      </SettingsSection>

      <SettingsSection title="Speech model" description="Transcription runs on this PC. Nothing you say leaves it.">
        <SettingsRow
          title={sp.model}
          description="NVIDIA Parakeet, with word timings so each laser stroke gets the words said while drawing it."
          control={
            <>
              {sp.status === "ready" ? (
                <Badge variant="success">Ready on {sp.backend?.startsWith("Vulkan") ? "GPU" : "CPU"}</Badge>
              ) : sp.status === "missing" ? (
                <Badge variant="warning">Not downloaded</Badge>
              ) : sp.status === "loading" ? (
                <Badge variant="outline">
                  <Spinner size="xs" /> Loading
                </Badge>
              ) : (
                <Badge variant="error">Failed to load</Badge>
              )}
              {sp.status === "error" || sp.status === "missing" ? (
                <Button size="xs" variant="outline" disabled={retrying} onClick={() => void retry()}>
                  {retrying ? <Spinner size="sm" /> : <RefreshCwIcon />} Retry
                </Button>
              ) : null}
            </>
          }
        >
          {sp.error ? (
            <p className="text-xs break-words text-destructive-foreground">{sp.error}</p>
          ) : sp.status === "missing" ? (
            <p className="text-xs text-muted-foreground">It downloads by itself; the progress shows on Home.</p>
          ) : undefined}
        </SettingsRow>
        <SettingsRow
          title="Voice detection"
          description="Silero finds the parts with speech, so long annotations transcribe in pieces."
          control={
            <span className="text-xs text-muted-foreground">{sp.vad ? "On" : sp.status === "loading" ? "Loading" : "Off"}</span>
          }
        />
        <SettingsRow
          title="Runs on"
          description="Your graphics card through Vulkan, or the CPU when that isn't available."
          control={<span className="font-mono text-xs text-muted-foreground">{sp.backend ?? "…"}</span>}
        />
        <SettingsRow
          title="Vocabulary"
          description="Fix names the model mishears, like product and character names."
          control={
            <>
              <span className="text-xs text-muted-foreground tabular-nums">
                {fixes} {fixes === 1 ? "word fix" : "word fixes"}
              </span>
              <Button size="sm" variant="outline" onClick={() => api.go("vocabulary")}>
                Edit
              </Button>
            </>
          }
        />
      </SettingsSection>
    </Page>
  );
}

// ── Connect (T3 Code devices) ─────────────────────────────────────────────────────────────────────────────

type Server = Overview["t3"]["servers"][number];

export function T3Settings({ api }: { api: HomeApi }) {
  const { t3, settings: s } = api.overview;
  const pairing = usePairingCode();
  const [busy, setBusy] = useState<string | null>(null);
  // Which action failed ("add" or a device's URL), so the error shows next to it.
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [settingError, set] = useSettingUpdate(api);
  const [address, setAddress] = useState("");
  const run = async (key: string, channel: string, ...args: unknown[]) => {
    setBusy(key);
    setError(null);
    try {
      api.setOverview((await window.t3annotate.invoke(channel, ...args)) as Overview);
      return true;
    } catch (e) {
      setError({ key, message: cleanError(e) });
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page
      title="Connect"
      description="T3 Code on this PC, and every machine linked to it in T3 Code (Settings > Labs > Linked environments), connect on their own with no sign-in. Link machines with Full access."
      error={settingError}
    >
      <SettingsSection title="Devices">
        {t3.servers.map((server) => (
          <DeviceRow
            key={server.mcpUrl}
            server={server}
            busy={busy}
            removing={removing === server.mcpUrl}
            onSignIn={() => void run(server.mcpUrl, "home:signIn", server.mcpUrl)}
            onSignOut={() => void run(server.mcpUrl, "home:signOut", server.mcpUrl)}
            onRemove={(confirmed) => {
              if (!confirmed) return setRemoving(server.mcpUrl);
              setRemoving(null);
              void run(server.mcpUrl, "home:removeT3Server", server.mcpUrl);
            }}
            onCancelRemove={() => setRemoving(null)}
            notice={
              // This PC connects without a browser; T3's page only opens if that fails (a code is then shown).
              busy === server.mcpUrl && !server.signedIn && (!(server.local || server.linked) || pairing) ? (
                // The Full access choice is made in this browser step, so say it here.
                <div className="flex flex-col gap-2">
                  <Notice tone="info">
                    Your browser opens T3 Code to approve T3 Annotate. Choose <span className="font-medium">Full access</span>.
                    T3 won't take sends into full-access threads from a lower level.
                  </Notice>
                  {pairing ? <PairingCode pairing={pairing} /> : null}
                </div>
              ) : error?.key === server.mcpUrl ? (
                <Notice tone="error">{error.message}</Notice>
              ) : null
            }
          />
        ))}
      </SettingsSection>

      <SettingsSection title="Add a remote device" description="Send to threads in T3 Code on another computer, through T3 Connect.">
        <div data-slot="settings-row" className="flex flex-col gap-3 px-3 py-3 sm:px-4">
          <ol className="flex flex-col gap-2 text-sm">
            <Step n={1}>
              On that computer, open T3 Code and go to{" "}
              <Path parts={["Settings", "Sharing & access", "Use T3 Code in another app (MCP)"]} />.
            </Step>
            <Step n={2}>Copy the URL it shows and paste it below.</Step>
            <Step n={3}>Click Add, then Sign in on the new device with your T3 Connect account.</Step>
          </ol>
          <form
            className="flex items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run("add", "home:addT3Server", address)) setAddress("");
            }}
          >
            <Input
              size="sm"
              aria-label="T3 Connect MCP URL"
              placeholder="https://….t3coderelay.com/mcp"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="font-mono"
            />
            <Button size="sm" type="submit" disabled={!address.trim() || busy !== null}>
              {busy === "add" ? <Spinner size="sm" /> : <PlusIcon />} Add
            </Button>
          </form>
          {error?.key === "add" ? <Notice tone="error">{error.message}</Notice> : null}
        </div>
      </SettingsSection>
    </Page>
  );
}

function DeviceRow({
  server,
  busy,
  removing,
  onSignIn,
  onSignOut,
  onRemove,
  onCancelRemove,
  notice,
}: {
  server: Server;
  busy: string | null;
  removing: boolean;
  onSignIn(): void;
  onSignOut(): void;
  onRemove(confirmed: boolean): void;
  onCancelRemove(): void;
  /** Sign-in guidance or this device's error, under the row. */
  notice: ReactNode;
}) {
  const waiting = busy === server.mcpUrl && !server.signedIn;
  // This PC and linked machines connect on their own; devices added by hand sign in in the browser.
  const automatic = server.local || server.linked;
  return (
    <SettingsRow
      icon={server.local ? <MonitorIcon /> : server.linked ? <Link2Icon /> : <GlobeIcon />}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate" title={server.label}>
            {server.label}
          </span>
          {server.signedIn ? <Badge variant="success">Signed in</Badge> : <Badge variant="warning">Not signed in</Badge>}
        </span>
      }
      description={
        <span className="flex flex-col gap-0.5">
          <span className="truncate font-mono" title={server.mcpUrl}>
            {new URL(server.mcpUrl).host}
          </span>
          {server.linked ? <span className="text-muted-foreground/80">Linked to this PC in T3 Code</span> : null}
          {server.signedIn && server.signedInAt ? (
            <span className="text-muted-foreground/80">Signed in {fmtWhen(server.signedInAt).toLowerCase()}</span>
          ) : null}
        </span>
      }
      control={
        <>
          {server.signedIn && automatic ? (
            // Signing out would only last until it connects again on its own.
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={onSignIn}>
              {busy === server.mcpUrl ? <Spinner size="sm" /> : <RefreshCwIcon />} Reconnect
            </Button>
          ) : server.signedIn ? (
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={onSignOut}>
              <LogOutIcon /> Sign out
            </Button>
          ) : (
            <Button size="sm" disabled={busy !== null} onClick={onSignIn}>
              {waiting ? <Spinner size="sm" /> : <LogInIcon />}
              {waiting ? (automatic ? "Connecting…" : "Waiting for browser…") : automatic ? "Connect" : "Sign in"}
            </Button>
          )}
          {!automatic ? (
            <Menu>
              <MenuTrigger
                render={<Button size="icon-sm" variant="ghost-muted" aria-label={`More for ${server.label}`} disabled={busy !== null} />}
              >
                <EllipsisIcon />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem variant="destructive" onClick={() => onRemove(false)}>
                  <Trash2Icon /> Remove device
                </MenuItem>
              </MenuPopup>
            </Menu>
          ) : null}
        </>
      }
    >
      {removing ? (
        <div className="flex items-center gap-2 rounded-lg bg-destructive/8 px-3 py-2 text-xs text-destructive-foreground dark:bg-destructive/16">
          <span className="min-w-0 flex-1">Remove {server.label}? Its threads leave the picker until you add it again.</span>
          <Button size="xs" variant="ghost" onClick={onCancelRemove}>
            Cancel
          </Button>
          <Button size="xs" variant="destructive" onClick={() => onRemove(true)}>
            Remove
          </Button>
        </div>
      ) : (
        notice || undefined
      )}
    </SettingsRow>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/[0.06] font-medium text-[11px] text-muted-foreground tabular-nums">
        {n}
      </span>
      <span className="min-w-0 text-foreground/90">{children}</span>
    </li>
  );
}

function Path({ parts }: { parts: string[] }) {
  return (
    <span className="font-medium">
      {parts.map((p, i) => (
        <span key={p}>
          {i > 0 ? <span className="px-1 text-muted-foreground">→</span> : null}
          {p}
        </span>
      ))}
    </span>
  );
}

// ── Controls ────────────────────────────────────────────────────────────────────────────

/** A typed number with T3's stepper buttons; saves when you leave the box or press Enter. */
function NumberSetting({
  value,
  min,
  max,
  step,
  unit,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onCommit(value: number): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <NumberField
        value={value}
        min={min}
        max={max}
        step={step}
        className="w-32"
        onValueCommitted={(v) => {
          if (v !== null && Number.isFinite(v) && v !== value) onCommit(Math.min(max, Math.max(min, v)));
        }}
      >
        <NumberFieldGroup>
          <NumberFieldDecrement aria-label={`Fewer ${unit}`} />
          <NumberFieldInput className="text-center tabular-nums" aria-label={unit} />
          <NumberFieldIncrement aria-label={`More ${unit}`} />
        </NumberFieldGroup>
      </NumberField>
      <span className="text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}

const KEY_NAMES: Record<string, string> = {
  " ": "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
};

/** Turns a keydown into an Electron accelerator, or null while only modifiers are held. */
function toAccelerator(e: KeyboardEvent): string | null {
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(e.key)) key = e.key;
  else key = KEY_NAMES[e.key] ?? null;
  if (!key) return null;
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean);
  if (mods.length === 0 && !key.startsWith("F")) return null;
  return [...mods, key].join("+");
}

/** DOM mouse button numbers: 1 middle, 2 right, 3 back, 4 forward. Left (0) clicks the field. */
const DOM_BUTTONS: Record<number, MouseButtonName> = { 1: "middle", 2: "right", 3: "x1", 4: "x2" };
const MODIFIER_KEYS = new Set(["Control", "Alt", "Shift", "Meta"]);

/**
 * Click, then press what you want: a key combination or mouse button for a shortcut, or any
 * single key or mouse button for the laser trigger. Esc cancels.
 */
type BindingProps = {
  kind: "shortcut" | "trigger";
  /** Shortcut accelerator ("Control+Alt+A", "Mouse:x2"), or the trigger as "Mouse:x1" / "key:F13". */
  value: string;
  onShortcut?: (accelerator: string) => void;
  onTrigger?: (button: Overview["settings"]["laserButton"], key: { vk: number; label: string } | null) => void;
  onClear?: () => void;
};

/** A settings row with a shortcut or trigger field. A rejected key's reason shows under the description. */
function BindingRow({ title, description, ...field }: BindingProps & { title: string; description: string }) {
  // Why the last key or button pressed while recording wasn't taken.
  const [rejected, setRejected] = useState<string | null>(null);
  return (
    <SettingsRow
      title={title}
      description={
        <>
          {description}
          {rejected ? (
            <span className="mt-1 flex items-center gap-1 text-warning-foreground">
              <TriangleAlertIcon className="size-3 shrink-0" />
              {rejected}
            </span>
          ) : null}
        </>
      }
      control={<BindingField {...field} onRejected={setRejected} />}
    />
  );
}

function BindingField({
  kind,
  value,
  onShortcut,
  onTrigger,
  onClear,
  onRejected: setRejected,
}: BindingProps & { onRejected: (reason: string | null) => void }) {
  const [recording, setRecording] = useState(false);
  // Width when recording starts, so the prompt doesn't make the field jump.
  const [width, setWidth] = useState<number | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!recording) return;
    setRejected(null);
    const done = () => setRecording(false);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return done();
      if (kind === "shortcut") {
        const accelerator = toAccelerator(e);
        if (accelerator) {
          done();
          onShortcut?.(accelerator);
        } else if (!MODIFIER_KEYS.has(e.key)) {
          setRejected("Add Ctrl, Alt or Shift, or use an F key");
        }
      } else if (!MODIFIER_KEYS.has(e.key) || e.location !== 0) {
        // keyCode is the Windows virtual-key code the low-level hook sees.
        const label = e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.code.replace(/^(Key|Digit)/, "") || e.key;
        done();
        onTrigger?.("key", { vk: e.keyCode, label });
      }
    };
    const onMouse = (e: MouseEvent) => {
      const button = DOM_BUTTONS[e.button];
      if (!button) return; // left click: let it focus or blur as usual
      e.preventDefault();
      e.stopPropagation();
      if (kind === "shortcut") {
        // Right-click everywhere would be taken over.
        if (button === "right") return setRejected("Right-click can't be a shortcut");
        done();
        onShortcut?.(`${MOUSE_PREFIX}${button}`);
      } else {
        done();
        onTrigger?.(button, null);
      }
    };
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onMouse, true);
    window.addEventListener("auxclick", stop, true);
    window.addEventListener("contextmenu", stop, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouse, true);
      window.removeEventListener("auxclick", stop, true);
      window.removeEventListener("contextmenu", stop, true);
      setRejected(null);
    };
  }, [recording, kind, onShortcut, onTrigger, setRejected]);

  const keys =
    kind === "trigger"
      ? [value.startsWith("key:") ? value.slice(4) || "a key" : (MOUSE_LABELS[value.slice(MOUSE_PREFIX.length) as MouseButtonName] ?? value)]
      : shortcutKeys(value);

  return (
    <div className="relative flex items-center">
      <Button
        ref={ref}
        variant="outline"
        className={cn("min-w-24 justify-center", onClear && !recording && "pe-8", recording && "border-ring ring-[3px] ring-ring/24")}
        style={recording && width ? { minWidth: width } : undefined}
        onClick={() => {
          setWidth(ref.current?.offsetWidth ?? null);
          setRecording(true);
        }}
        onBlur={() => setRecording(false)}
      >
        {recording ? (
          <span className="text-muted-foreground">{kind === "shortcut" ? "Press a shortcut…" : "Press a key or button…"}</span>
        ) : keys.length ? (
          <KbdGroup>
            {keys.map((k) => (
              <Kbd key={k} variant="outline">
                {k}
              </Kbd>
            ))}
          </KbdGroup>
        ) : (
          <span className="text-muted-foreground">Not set</span>
        )}
      </Button>
      {onClear && !recording ? (
        <Button
          size="icon-xs"
          variant="ghost-muted"
          className="absolute end-1 top-1/2 -translate-y-1/2"
          aria-label="Clear shortcut"
          title="Clear"
          onClick={onClear}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}
