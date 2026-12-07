import React, { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export const COPIED_FEEDBACK_MS = 1500;

/**
 * Extracts the file basename from an asset relative path (e.g.
 * "assets/bg/hallway_smoke.svg" -> "hallway_smoke.svg"). Returns null for
 * synthetic/inline URIs (such as "synth:alarm" or "data:...").
 */
export function getAssetFileName(assetPath: string | null | undefined): string | null {
  if (!assetPath) return null;
  const trimmed = assetPath.trim();
  if (!trimmed || trimmed.startsWith("synth:") || trimmed.startsWith("data:")) {
    return null;
  }
  const clean = trimmed.split(/[?#]/)[0] ?? "";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : null;
}

/**
 * Copies plain text to the clipboard using the async Clipboard API with a
 * textarea + execCommand('copy') fallback for non-secure contexts.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === "undefined" || !document.body) return false;

  const prevActive = document.activeElement as HTMLElement | null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.appendChild(textarea);

  let ok = false;
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    ok = typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
    prevActive?.focus?.();
  }
  return ok;
}

export interface CopyButtonProps {
  text: string;
  label?: string;
  english?: boolean;
  size?: number;
  compact?: boolean;
  className?: string;
  title?: string;
  onCopied?: (text: string) => void;
}

export const CopyButton: React.FC<CopyButtonProps> = ({
  text,
  label,
  english = false,
  size = 12,
  compact = false,
  className = "",
  title,
  onCopied
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  // Reset copied indicator if the target text changes (e.g., selecting another node)
  useEffect(() => {
    setCopied(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [text]);

  const defaultLabel = english
    ? `${label ? `Copy ${label}` : "Copy"}: ${text}`
    : `${label ? `${label} 복사` : "복사"}: ${text}`;
  const copiedLabel = english
    ? `${label ? `${label} copied` : "Copied"}: ${text}`
    : `${label ? `${label} 복사됨` : "복사됨"}: ${text}`;

  const activeText = copied ? copiedLabel : title ?? defaultLabel;

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopied(true);
    onCopied?.(text);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, COPIED_FEEDBACK_MS);
  };

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <button
      type="button"
      className={`ed-copy-btn ${compact ? "ed-copy-btn-compact" : ""} ${
        copied ? "ed-copy-btn-copied" : ""
      } ${className}`.trim()}
      aria-label={activeText}
      title={activeText}
      data-copied={copied ? "true" : "false"}
      data-copy-value={text}
      onMouseDown={stopBubble}
      onPointerDown={stopBubble}
      onClick={(e) => {
        void handleClick(e);
      }}
    >
      {copied ? <Check size={size} aria-hidden="true" /> : <Copy size={size} aria-hidden="true" />}
    </button>
  );
};

export interface AssetCopyBarProps {
  assetId: string;
  assetPath?: string | null;
  kindLabel?: string;
  english?: boolean;
  className?: string;
}

export const AssetCopyBar: React.FC<AssetCopyBarProps> = ({
  assetId,
  assetPath,
  kindLabel,
  english = false,
  className = ""
}) => {
  if (!assetId) return null;
  const fileName = getAssetFileName(assetPath);
  const showFile = Boolean(fileName && fileName !== assetId);

  const idLabel = kindLabel
    ? english
      ? `${kindLabel} ID`
      : `${kindLabel} ID`
    : english
    ? "Asset ID"
    : "에셋 ID";
  const fileLabel = kindLabel
    ? english
      ? `${kindLabel} filename`
      : `${kindLabel} 파일명`
    : english
    ? "Asset filename"
    : "에셋 파일명";

  return (
    <div className={`ed-asset-copy-bar ${className}`.trim()}>
      <span className="ed-asset-copy-chip" title={assetId}>
        <span className="ed-asset-copy-kind">ID</span>
        <code className="ed-asset-copy-val">{assetId}</code>
        <CopyButton text={assetId} label={idLabel} english={english} size={11} compact />
      </span>
      {showFile && fileName && (
        <span className="ed-asset-copy-chip" title={assetPath ?? fileName}>
          <span className="ed-asset-copy-kind">{english ? "FILE" : "파일"}</span>
          <code className="ed-asset-copy-val">{fileName}</code>
          <CopyButton
            text={fileName}
            label={fileLabel}
            english={english}
            size={11}
            compact
            title={
              english
                ? `Copy ${fileLabel}: ${fileName} (${assetPath ?? fileName})`
                : `${fileLabel} 복사: ${fileName} (${assetPath ?? fileName})`
            }
          />
        </span>
      )}
    </div>
  );
};
