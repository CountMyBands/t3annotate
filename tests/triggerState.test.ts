import { describe, expect, it } from "vitest";
import { createTriggerState } from "../src/main/workers/triggerState";

describe("hold mode", () => {
  it("draws while the trigger is held", () => {
    const t = createTriggerState("hold");
    expect(t.edge("down")).toBe("start");
    expect(t.drawing).toBe(true);
    expect(t.edge("up")).toBe("stop");
    expect(t.drawing).toBe(false);
  });

  it("ignores key auto-repeat while held", () => {
    const t = createTriggerState("hold");
    t.edge("down");
    expect(t.edge("down")).toBeNull();
    expect(t.edge("down")).toBeNull();
    expect(t.edge("up")).toBe("stop");
  });
});

describe("toggle mode", () => {
  it("starts on the first press and stops on the second", () => {
    const t = createTriggerState("toggle");
    expect(t.edge("down")).toBe("start");
    expect(t.edge("up")).toBeNull();
    expect(t.drawing).toBe(true);
    expect(t.edge("down")).toBe("stop");
    expect(t.edge("up")).toBeNull();
    expect(t.drawing).toBe(false);
  });

  it("does not stop on auto-repeat of the first press", () => {
    const t = createTriggerState("toggle");
    t.edge("down");
    expect(t.edge("down")).toBeNull();
    expect(t.drawing).toBe(true);
  });
});
