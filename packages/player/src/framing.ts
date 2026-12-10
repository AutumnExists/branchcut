import { CHARACTER_FRAMING_PRESETS, type CharacterAsset } from "@branchcut/core";

/**
 * CSS transform for a standing character on the 16:9 stage: framing preset (bust by default)
 * plus the character's own scale/offsetY fine-tune. The image's nearest size container must be
 * the stage, so `cqh` resolves against the stage height (offsetY is px of a 720px-tall stage).
 */
export function characterTransform(charDef: CharacterAsset | undefined, flip = false): string {
  const preset = CHARACTER_FRAMING_PRESETS[charDef?.framing ?? "bust"];
  const scale = preset.scale * (charDef?.scale ?? 1);
  const offsetY = preset.offsetY + (charDef?.offsetY ?? 0);
  return `translateY(calc(${offsetY} * 100cqh / 720)) ${flip ? `scale(${-scale}, ${scale})` : `scale(${scale})`}`;
}
