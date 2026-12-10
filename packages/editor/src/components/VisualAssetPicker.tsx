import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Image as ImageIcon, Plus, Search, Tag } from "lucide-react";
import { getImageAssetLabel, getImageAssetPath, type ImageAssetEntry } from "@branchcut/core";

export interface VisualAssetOption {
  id: string;
  label: string;
  thumbnailUrl?: string | null;
  tags?: string[];
  colorDot?: string;
}

export function getImagePickerOptions(
  assets: Record<string, ImageAssetEntry>,
  resolveAssetUrl: (path: string) => string
): VisualAssetOption[] {
  return Object.entries(assets).map(([id, entry]) => {
    const path = getImageAssetPath(entry);
    return {
      id,
      label: getImageAssetLabel(id, entry),
      thumbnailUrl: path ? resolveAssetUrl(path) : null
    };
  });
}

export interface VisualAssetPickerProps {
  value: string;
  options: VisualAssetOption[];
  placeholder?: string;
  emptyOptionLabel?: string;
  enableTagFilter?: boolean;
  quickCreateLabel?: string;
  onSelect: (id: string) => void;
  onQuickCreate?: () => void;
}

/**
 * Thumbnail-powered visual dropdown picker replacing raw text `<select>` for
 * backgrounds, cutscene CGs, characters, and expressions.
 */
export const VisualAssetPicker: React.FC<VisualAssetPickerProps> = ({
  value,
  options,
  placeholder = "선택...",
  emptyOptionLabel,
  enableTagFilter = false,
  quickCreateLabel,
  onSelect,
  onQuickCreate
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string>("ALL");
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const allTags = useMemo(() => {
    if (!enableTagFilter) return [];
    const set = new Set<string>();
    for (const opt of options) {
      for (const t of opt.tags ?? []) set.add(t);
    }
    return [...set];
  }, [enableTagFilter, options]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter((opt) => {
      if (activeTag !== "ALL" && !(opt.tags ?? []).includes(activeTag)) {
        return false;
      }
      if (!q) return true;
      return (
        opt.id.toLowerCase().includes(q) ||
        opt.label.toLowerCase().includes(q) ||
        (opt.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [options, query, activeTag]);

  const selected = options.find((o) => o.id === value) ?? null;

  return (
    <div className="ed-vpicker" ref={wrapRef}>
      <button
        type="button"
        className="ed-vpicker-trigger"
        onClick={() => setOpen((o) => !o)}
      >
        {selected?.thumbnailUrl ? (
          <img
            src={selected.thumbnailUrl}
            alt={selected.label}
            className="ed-vpicker-mini-thumb"
          />
        ) : selected?.colorDot ? (
          <span
            className="ed-vpicker-dot"
            style={{ backgroundColor: selected.colorDot }}
          />
        ) : (
          <ImageIcon size={13} className="ed-vpicker-placeholder-ico" />
        )}
        <span className="ed-vpicker-trigger-label">
          {selected ? selected.label : emptyOptionLabel ?? placeholder}
        </span>
        <ChevronDown size={13} className="ed-vpicker-caret" />
      </button>

      {open && (
        <div className="ed-vpicker-popover">
          {options.length > 4 && (
            <div className="ed-vpicker-search">
              <Search size={12} />
              <input
                type="text"
                value={query}
                placeholder="검색..."
                autoFocus
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}

          {enableTagFilter && allTags.length > 0 && (
            <div className="ed-vpicker-tags">
              <button
                type="button"
                className={`ed-tag-pill ${activeTag === "ALL" ? "ed-tag-active" : ""}`}
                onClick={() => setActiveTag("ALL")}
              >
                전체
              </button>
              {allTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`ed-tag-pill ${activeTag === tag ? "ed-tag-active" : ""}`}
                  onClick={() => setActiveTag(tag)}
                >
                  <Tag size={10} /> {tag}
                </button>
              ))}
            </div>
          )}

          <div className="ed-vpicker-list">
            {emptyOptionLabel && (
              <button
                type="button"
                className={`ed-vpicker-item ${value === "" ? "ed-vpicker-item-active" : ""}`}
                onClick={() => {
                  onSelect("");
                  setOpen(false);
                }}
              >
                <span className="ed-vpicker-item-title">{emptyOptionLabel}</span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="ed-vpicker-empty">일치하는 에셋이 없습니다</div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`ed-vpicker-item ${
                    opt.id === value ? "ed-vpicker-item-active" : ""
                  }`}
                  onClick={() => {
                    onSelect(opt.id);
                    setOpen(false);
                  }}
                >
                  {opt.thumbnailUrl ? (
                    <img
                      src={opt.thumbnailUrl}
                      alt={opt.label}
                      className="ed-vpicker-thumb"
                    />
                  ) : (
                    <div className="ed-vpicker-thumb ed-vpicker-thumb-empty">
                      {opt.colorDot ? (
                        <span
                          className="ed-vpicker-dot-lg"
                          style={{ backgroundColor: opt.colorDot }}
                        />
                      ) : (
                        <ImageIcon size={14} />
                      )}
                    </div>
                  )}
                  <div className="ed-vpicker-item-meta">
                    <span className="ed-vpicker-item-title">{opt.label}</span>
                    <span className="ed-vpicker-item-id">{opt.id}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          {onQuickCreate && quickCreateLabel && (
            <button
              type="button"
              className="ed-vpicker-quickadd"
              onClick={() => {
                setOpen(false);
                onQuickCreate();
              }}
            >
              <Plus size={13} /> {quickCreateLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
