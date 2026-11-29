// How shortcuts and laser triggers are written for people, shared by the main process and the UI.

export type MouseButtonName = "x1" | "x2" | "middle" | "right";

/** Shortcuts bound to a mouse button are stored as "Mouse:x1" etc.; keyboard ones as Electron accelerators. */
export const MOUSE_PREFIX = "Mouse:";

export const MOUSE_LABELS: Record<MouseButtonName, string> = {
  x1: "Mouse 4 (back)",
  x2: "Mouse 5 (forward)",
  middle: "Middle mouse button",
  right: "Right mouse button",
};

export function mouseShortcutButton(accelerator: string): MouseButtonName | null {
  if (!accelerator.startsWith(MOUSE_PREFIX)) return null;
  const button = accelerator.slice(MOUSE_PREFIX.length) as MouseButtonName;
  return button in MOUSE_LABELS ? button : null;
}

/** The keys of a shortcut, one per keycap, e.g. ["Ctrl", "Alt", "A"] or ["Mouse 4 (back)"]. */
export function shortcutKeys(accelerator: string): string[] {
  if (!accelerator) return [];
  const button = mouseShortcutButton(accelerator);
  if (button) return [MOUSE_LABELS[button]];
  return accelerator
    .split("+")
    .map((k) => (k === "Control" || k === "CommandOrControl" ? "Ctrl" : k === "Super" ? "Win" : k));
}

export const shortcutLabel = (accelerator: string) => shortcutKeys(accelerator).join("+");

/** The laser trigger as a keycap label. */
export function triggerLabel(s: { laserButton: string; laserKey: { label: string } | null }): string {
  if (s.laserButton === "key") return s.laserKey?.label ?? "a key";
  return MOUSE_LABELS[s.laserButton as MouseButtonName] ?? MOUSE_LABELS.x1;
}
