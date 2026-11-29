// Turns raw trigger presses and releases into laser on/off, for "hold" and "toggle" modes.
// Pure, so it can be tested without Windows hooks.

export type TriggerMode = "hold" | "toggle";

/**
 * Returns a function that takes each press ("down") or release ("up") of the trigger and
 * says whether the laser starts ("start"), stops ("stop") or nothing changes (null).
 * Repeated presses while the trigger is already down (key auto-repeat) are ignored.
 */
export function createTriggerState(mode: TriggerMode) {
  let drawing = false;
  let pressed = false;
  return {
    get drawing() {
      return drawing;
    },
    edge(edge: "down" | "up"): "start" | "stop" | null {
      if (edge === "down") {
        if (pressed) return null;
        pressed = true;
        if (mode === "toggle" && drawing) {
          drawing = false;
          return "stop";
        }
        if (!drawing) {
          drawing = true;
          return "start";
        }
        return null;
      }
      pressed = false;
      if (mode === "hold" && drawing) {
        drawing = false;
        return "stop";
      }
      return null;
    },
  };
}
