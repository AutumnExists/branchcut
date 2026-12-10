import { describe, expect, it } from "vitest";
import { characterTransform } from "../framing.js";

describe("characterTransform", () => {
  it("defaults to the bust preset", () => {
    expect(characterTransform({ name: "a", expressions: {} })).toBe("translateY(calc(400 * 100cqh / 720)) scale(1.9)");
  });
  it("full framing uses the sprite as-is plus fine-tune", () => {
    expect(characterTransform({ name: "a", expressions: {}, framing: "full", scale: 0.5, offsetY: -90 })).toBe(
      "translateY(calc(-90 * 100cqh / 720)) scale(0.5)"
    );
  });
  it("mirrors horizontally when flipped, keeping the framing scale", () => {
    expect(characterTransform({ name: "a", expressions: {} }, true)).toBe(
      "translateY(calc(400 * 100cqh / 720)) scale(-1.9, 1.9)"
    );
  });
});
