import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  COMMON_LOCALES,
  addLocaleToBundle,
  collectTranslatableEntries,
  getLocaleCoverage,
  getLocaleDisplayName,
  isValidLocaleCode,
  removeLocaleFromBundle,
  serializeDeterministicJson,
  setLocaleEntryValue,
  type StoryBundle,
  type TranslatableEntry
} from "@branchcut/core";
import { Download, Globe, Plus, Search, Trash2, Upload } from "lucide-react";

export interface LocalizationPanelProps {
  bundle: StoryBundle;
  english: boolean;
  onUpdateBundle: (updater: (prev: StoryBundle) => StoryBundle) => void;
  onNotify?: (msg: string) => void;
}

type ScopeFilter = "all" | TranslatableEntry["scope"];

const PAGE_SIZE = 100;

export const LocalizationPanel: React.FC<LocalizationPanelProps> = ({
  bundle,
  english,
  onUpdateBundle,
  onNotify
}) => {
  const baseLocale = bundle.project.locale;
  const targetLocales = useMemo(
    () => Object.keys(bundle.locales ?? {}).filter((c) => c !== baseLocale).sort(),
    [bundle.locales, baseLocale]
  );

  const [selectedLocale, setSelectedLocale] = useState<string>(
    () => targetLocales[0] ?? ""
  );
  useEffect(() => {
    if (selectedLocale && targetLocales.includes(selectedLocale)) return;
    setSelectedLocale(targetLocales[0] ?? "");
  }, [targetLocales, selectedLocale]);

  const [presetCode, setPresetCode] = useState<string>(() => {
    const firstUnused = COMMON_LOCALES.find(
      (l) => l.code !== baseLocale && !targetLocales.includes(l.code)
    );
    return firstUnused?.code ?? "__custom__";
  });
  const [customCode, setCustomCode] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  const [scope, setScope] = useState<ScopeFilter>("all");
  const [sceneFilter, setSceneFilter] = useState<string>("all");
  const [untranslatedOnly, setUntranslatedOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const allEntries = useMemo(() => collectTranslatableEntries(bundle), [bundle]);
  const sceneIds = useMemo(
    () =>
      Object.values(bundle.scenes)
        .map((s) => s.id)
        .sort(),
    [bundle.scenes]
  );

  const activeTable = useMemo(
    () => (selectedLocale ? bundle.locales?.[selectedLocale] ?? {} : {}),
    [bundle.locales, selectedLocale]
  );

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (scope !== "all" && entry.scope !== scope) return false;
      if (scope === "scene" && sceneFilter !== "all" && entry.contextId !== sceneFilter) {
        return false;
      }
      const tr = activeTable[entry.key] ?? "";
      if (untranslatedOnly && tr.length > 0) return false;
      if (q) {
        const match =
          entry.key.toLowerCase().includes(q) ||
          entry.baseText.toLowerCase().includes(q) ||
          tr.toLowerCase().includes(q) ||
          entry.contextId.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [allEntries, scope, sceneFilter, activeTable, untranslatedOnly, query]);

  const pageCount = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleEntries = useMemo(
    () => filteredEntries.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filteredEntries, safePage]
  );

  useEffect(() => {
    setPage(0);
  }, [selectedLocale, scope, sceneFilter, untranslatedOnly, query]);

  const handleAddLocale = () => {
    const raw = (presetCode === "__custom__" ? customCode : presetCode).trim();
    if (!isValidLocaleCode(raw)) {
      setAddError(
        english
          ? "Enter a valid BCP-47 locale code (e.g. en-US, ja-JP)."
          : "유효한 로케일 코드를 입력하세요 (예: en-US, ja-JP)."
      );
      return;
    }
    if (raw === baseLocale) {
      setAddError(
        english
          ? "Cannot add the base language as a translation target."
          : "기본 언어는 번역 대상으로 추가할 수 없습니다."
      );
      return;
    }
    setAddError(null);
    onUpdateBundle((prev) => addLocaleToBundle(prev, raw));
    setSelectedLocale(raw);
    setCustomCode("");
    onNotify?.(
      english ? `Added language '${raw}'.` : `언어 '${raw}'을(를) 추가했습니다.`
    );
  };

  const handleRemoveLocale = (code: string) => {
    const msg = english
      ? `Remove language '${code}' and its translations from this project?`
      : `'${code}' 언어와 해당 번역 데이터를 삭제할까요?`;
    if (!window.confirm(msg)) return;
    onUpdateBundle((prev) => removeLocaleFromBundle(prev, code));
    onNotify?.(english ? `Removed '${code}'.` : `'${code}' 언어를 삭제했습니다.`);
  };

  const handleExportLocaleJson = () => {
    if (!selectedLocale) return;
    const out: Record<string, string> = {};
    for (const entry of allEntries) {
      out[entry.key] = activeTable[entry.key] ?? "";
    }
    const json = serializeDeterministicJson(out);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedLocale}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportLocaleJson = async (file: File) => {
    if (!selectedLocale) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Root JSON value must be an object.");
      }
      const incoming: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" && v.length > 0) {
          incoming[k] = v;
        }
      }
      const count = Object.keys(incoming).length;
      onUpdateBundle((prev) => addLocaleToBundle(prev, selectedLocale, incoming));
      onNotify?.(
        english
          ? `Imported ${count} entries into '${selectedLocale}'.`
          : `'${selectedLocale}'에 ${count}개 번역을 가져왔습니다.`
      );
    } catch (err) {
      onNotify?.(
        english
          ? `Import failed: ${String(err)}`
          : `가져오기 실패: ${String(err)}`
      );
    }
  };

  const isMultilineEntry = (entry: TranslatableEntry) =>
    entry.field === "summary" ||
    entry.field === "prompt" ||
    entry.field.endsWith(".text") ||
    entry.field.endsWith(".caption");

  return (
    <div className="ed-i18n-wrap">
      <aside className="ed-i18n-sidebar">
        <div className="ed-i18n-base-card">
          <div className="ed-i18n-card-label">
            <Globe size={14} aria-hidden="true" />
            <span>{english ? "Base Language" : "기본 언어 (원문)"}</span>
          </div>
          <div className="ed-i18n-base-code">{getLocaleDisplayName(baseLocale)}</div>
          <div className="ed-i18n-card-hint">
            {english
              ? `${allEntries.length} translatable strings`
              : `번역 대상 문자열 ${allEntries.length}개`}
          </div>
        </div>

        <div className="ed-i18n-section-title">
          {english ? "Target Languages" : "번역 언어 목록"}
        </div>
        <div className="ed-i18n-locale-list">
          {targetLocales.length === 0 ? (
            <div className="ed-i18n-empty-hint">
              {english
                ? "No target languages yet. Add one below."
                : "아직 추가된 번역 언어가 없습니다."}
            </div>
          ) : (
            targetLocales.map((code) => {
              const cov = getLocaleCoverage(bundle, code);
              const active = code === selectedLocale;
              return (
                <div
                  key={code}
                  className={`ed-i18n-locale-item ${active ? "ed-i18n-locale-active" : ""}`}
                >
                  <button
                    type="button"
                    className="ed-i18n-locale-btn"
                    onClick={() => setSelectedLocale(code)}
                  >
                    <div className="ed-i18n-locale-name">
                      <span>{getLocaleDisplayName(code)}</span>
                      <span className="ed-i18n-cov-pct">{cov.percent}%</span>
                    </div>
                    <div className="ed-i18n-cov-bar">
                      <div
                        className="ed-i18n-cov-fill"
                        style={{ width: `${cov.percent}%` }}
                      />
                    </div>
                    <div className="ed-i18n-cov-sub">
                      {cov.translated} / {cov.total}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="ed-btn ed-btn-icon"
                    aria-label={english ? `Remove ${code}` : `${code} 삭제`}
                    onClick={() => handleRemoveLocale(code)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="ed-i18n-add-box">
          <div className="ed-i18n-section-title">
            {english ? "Add Language" : "언어 추가"}
          </div>
          <select
            aria-label={english ? "Select language preset" : "언어 프리셋 선택"}
            value={presetCode}
            onChange={(e) => {
              setPresetCode(e.target.value);
              setAddError(null);
            }}
          >
            {COMMON_LOCALES.filter((l) => l.code !== baseLocale).map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
            <option value="__custom__">
              {english ? "Custom code..." : "직접 입력..."}
            </option>
          </select>
          {presetCode === "__custom__" && (
            <input
              type="text"
              placeholder="e.g. de-DE"
              value={customCode}
              onChange={(e) => {
                setCustomCode(e.target.value);
                setAddError(null);
              }}
            />
          )}
          {addError && <div className="ed-i18n-error">{addError}</div>}
          <button
            type="button"
            className="ed-btn ed-btn-primary"
            onClick={handleAddLocale}
          >
            <Plus size={14} aria-hidden="true" />
            {english ? "Add" : "추가"}
          </button>
        </div>
      </aside>

      <section className="ed-i18n-main">
        {!selectedLocale ? (
          <div className="ed-i18n-placeholder">
            {english
              ? "Add or select a target language on the left to start translating."
              : "왼쪽에서 번역 언어를 추가하거나 선택하세요."}
          </div>
        ) : (
          <>
            <header className="ed-i18n-toolbar">
              <div className="ed-i18n-filters">
                <select
                  aria-label={english ? "Filter by scope" : "범위 필터"}
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ScopeFilter)}
                >
                  <option value="all">{english ? "All scopes" : "전체 범위"}</option>
                  <option value="project">{english ? "Project" : "프로젝트"}</option>
                  <option value="character">{english ? "Characters" : "캐릭터 이름"}</option>
                  <option value="chapter">{english ? "Chapters" : "챕터"}</option>
                  <option value="node">{english ? "Nodes & Choices" : "노드 · 선택지"}</option>
                  <option value="scene">{english ? "Scenes & Dialogue" : "씬 · 대사"}</option>
                </select>
                {scope === "scene" && (
                  <select
                    aria-label={english ? "Filter by scene" : "씬 필터"}
                    value={sceneFilter}
                    onChange={(e) => setSceneFilter(e.target.value)}
                  >
                    <option value="all">{english ? "All scenes" : "전체 씬"}</option>
                    {sceneIds.map((sid) => (
                      <option key={sid} value={sid}>
                        {sid}
                      </option>
                    ))}
                  </select>
                )}
                <label className="ed-i18n-check">
                  <input
                    type="checkbox"
                    checked={untranslatedOnly}
                    onChange={(e) => setUntranslatedOnly(e.target.checked)}
                  />
                  <span>{english ? "Untranslated only" : "미번역만 보기"}</span>
                </label>
                <div className="ed-lib-search">
                  <Search size={13} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder={english ? "Search key or text..." : "키 또는 텍스트 검색..."}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>
              <div className="ed-i18n-io-actions">
                <button
                  type="button"
                  className="ed-btn"
                  onClick={handleExportLocaleJson}
                >
                  <Download size={14} aria-hidden="true" />
                  {english ? `Export ${selectedLocale}.json` : `${selectedLocale}.json 내보내기`}
                </button>
                <button
                  type="button"
                  className="ed-btn"
                  onClick={() => importInputRef.current?.click()}
                >
                  <Upload size={14} aria-hidden="true" />
                  {english ? "Import JSON" : "JSON 가져오기"}
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportLocaleJson(f);
                    e.target.value = "";
                  }}
                />
              </div>
            </header>

            <div className="ed-i18n-table-wrap">
              <table className="ed-i18n-table">
                <thead>
                  <tr>
                    <th>{english ? "Key / Context" : "키 / 위치"}</th>
                    <th>{baseLocale}</th>
                    <th>{selectedLocale}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntries.map((entry) => {
                    const val = activeTable[entry.key] ?? "";
                    const multiline = isMultilineEntry(entry);
                    return (
                      <tr key={entry.key}>
                        <td className="ed-i18n-key-cell">
                          <span className="ed-i18n-scope-badge">{entry.scope}</span>
                          <code className="ed-i18n-key">{entry.key}</code>
                        </td>
                        <td className="ed-i18n-base-cell">{entry.baseText}</td>
                        <td className="ed-i18n-target-cell">
                          {multiline ? (
                            <textarea
                              rows={2}
                              value={val}
                              placeholder={entry.baseText}
                              onChange={(e) =>
                                onUpdateBundle((prev) =>
                                  setLocaleEntryValue(
                                    prev,
                                    selectedLocale,
                                    entry.key,
                                    e.target.value
                                  )
                                )
                              }
                            />
                          ) : (
                            <input
                              type="text"
                              value={val}
                              placeholder={entry.baseText}
                              onChange={(e) =>
                                onUpdateBundle((prev) =>
                                  setLocaleEntryValue(
                                    prev,
                                    selectedLocale,
                                    entry.key,
                                    e.target.value
                                  )
                                )
                              }
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleEntries.length === 0 && (
                    <tr>
                      <td colSpan={3} className="ed-i18n-empty-row">
                        {english
                          ? "No matching strings."
                          : "조건에 맞는 항목이 없습니다."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <footer className="ed-i18n-pagination">
              <span>
                {english
                  ? `Showing ${visibleEntries.length} of ${filteredEntries.length} entries`
                  : `총 ${filteredEntries.length}개 중 ${visibleEntries.length}개 표시`}
              </span>
              {pageCount > 1 && (
                <div className="ed-i18n-page-btns">
                  <button
                    type="button"
                    className="ed-btn"
                    disabled={safePage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    {english ? "Prev" : "이전"}
                  </button>
                  <span>
                    {safePage + 1} / {pageCount}
                  </span>
                  <button
                    type="button"
                    className="ed-btn"
                    disabled={safePage >= pageCount - 1}
                    onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  >
                    {english ? "Next" : "다음"}
                  </button>
                </div>
              )}
            </footer>
          </>
        )}
      </section>
    </div>
  );
};
