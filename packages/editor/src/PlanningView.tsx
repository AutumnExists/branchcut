import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  MarkerType,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  newId,
  parseOutline,
  replaceCardField,
  replaceOption,
  validateOutline,
  type OutlineCard,
} from "./planning.js";
import "./planning.css";

type Scene = {
  file: string;
  id: string;
  title: string;
  excerpt: string;
  hash: string;
  candidate?: boolean;
};
type Link = {
  cardId: string;
  sceneId: string;
  file: string;
  baselineOutline: string;
  baselineScene: string;
  reviewed?: boolean;
};
type Review = { id: string; cardId: string; text: string; done: boolean };
type Data = {
  outline: string;
  revision: string;
  layout: Record<string, { x: number; y: number }>;
  links: Link[];
  reviews: Review[];
  scenes: Scene[];
  lastGoodOutline?: string;
  recoveryBackup?: Snapshot;
};
type Snapshot = Pick<Data, "outline" | "layout" | "links" | "reviews">;
const snapshot = (d: Data): Snapshot => ({
  outline: d.outline,
  layout: d.layout,
  links: d.links,
  reviews: d.reviews,
});
const initial =
  "---\noutlineVersion: 1\ntitle: 새 이야기\nstart: ?\n---\n\n## 1막 {#act_1}\n### 시작 {#seq_start}\n";
const semantic = (card: OutlineCard | undefined) =>
  card
    ? JSON.stringify([
        card.kind,
        card.title,
        card.summary,
        card.cast,
        card.next,
        card.options,
      ])
    : "개요에서 삭제됨";
function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function PlanningView({
  projectId,
  onClose,
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<Data>({
    outline: initial,
    revision: "",
    layout: {},
    links: [],
    reviews: [],
    scenes: [],
  });
  const [loaded, setLoaded] = useState(false),
    [status, setStatus] = useState("불러오는 중");
  const [selected, setSelected] = useState(""),
    [mode, setMode] = useState<"chart" | "source" | "split" | "read" | "links">(
      "chart",
    );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null);
  const [scope, setScope] = useState("all"),
    [showFailures, setShowFailures] = useState(false),
    [showEndings, setShowEndings] = useState(false);
  const [endingListOpen, setEndingListOpen] = useState(false),
    [routeFilter, setRouteFilter] = useState("all");
  const [conflict, setConflict] = useState<Pick<
      Data,
      "outline" | "revision" | "layout" | "links" | "reviews"
    > | null>(null),
    [issuesOpen, setIssuesOpen] = useState(false);
  const [trail, setTrail] = useState<string[]>([]),
    [sceneQuery, setSceneQuery] = useState("");
  const [showSceneCandidates, setShowSceneCandidates] = useState(false);
  const [memoText, setMemoText] = useState(""),
    [unresolvedOnly, setUnresolvedOnly] = useState(true);
  const [skeletonFile, setSkeletonFile] = useState("draft_act_1.md");
  const [manuscriptEdit, setManuscriptEdit] = useState<{
    file: string;
    content: string;
    originalContent: string;
    revision: string;
  } | null>(null);
  const [manuscriptConflict, setManuscriptConflict] = useState<{
    content: string;
    revision: string;
  } | null>(null);
  const [recovery, setRecovery] = useState<Snapshot | null>(null);
  const [history, setHistory] = useState<Snapshot[]>([]),
    [future, setFuture] = useState<Snapshot[]>([]);
  const latest = useRef(data),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    dirty = useRef(false),
    saving = useRef(false),
    composing = useRef(false),
    compositionEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  latest.current = data;
  const url = `/__branchcut/projects/${encodeURIComponent(projectId)}/planning`;
  const recoveryKey = `branchcut_planning_recovery_${projectId}`;
  const parsedSource = useMemo(
    () => parseOutline(data.outline),
    [data.outline],
  );
  const lastValid = useRef(parseOutline(initial));
  const lastValidSource = useRef(initial);
  if (
    parsedSource.errors.length &&
    !lastValid.current.cards.length &&
    data.lastGoodOutline
  ) {
    const recovered = parseOutline(data.lastGoodOutline);
    if (!recovered.errors.length) {
      lastValid.current = recovered;
      lastValidSource.current = data.lastGoodOutline;
    }
  }
  if (!parsedSource.errors.length) {
    lastValid.current = parsedSource;
    lastValidSource.current = data.outline;
  }
  const parsed = parsedSource.errors.length ? lastValid.current : parsedSource;
  const parseErrors = parsedSource.errors;
  const chartSource = parseErrors.length
    ? lastValidSource.current
    : data.outline;
  const issues = useMemo(
    () => [...parseErrors, ...validateOutline(parsed)],
    [parsed, parseErrors],
  );
  const card = parsed.cards.find((c) => c.id === selected);
  useEffect(() => {
    if (selected) setDrawerOpen(true);
  }, [selected]);
  useEffect(() => {
    let cancel = false;
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: Data) => {
        if (!cancel) {
          setData(d);
          setLoaded(true);
          setStatus("저장됨");
          try {
            const cached = localStorage.getItem(recoveryKey);
            if (cached) setRecovery(JSON.parse(cached) as Snapshot);
          } catch {
            /* local recovery unavailable */
          }
        }
      })
      .catch((e) => setStatus(`불러오기 실패: ${e.message}`));
    return () => {
      cancel = true;
    };
  }, [url, recoveryKey]);
  useEffect(() => {
    if (!loaded || !dirty.current) return;
    try {
      localStorage.setItem(recoveryKey, JSON.stringify(snapshot(data)));
    } catch {
      /* explicit recovery download remains available */
    }
  }, [data, loaded, recoveryKey]);
  async function save() {
    if (!dirty.current || conflict || saving.current) return;
    saving.current = true;
    setStatus("저장 중");
    const current = {
      ...latest.current,
      lastGoodOutline: lastValidSource.current,
    };
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(current),
      });
      const result = await res.json();
      if (res.status === 409) {
        setConflict(result);
        setStatus("외부 변경 확인 필요");
        return;
      }
      if (!res.ok) throw new Error(result.error || `HTTP ${res.status}`);
      setData((d) => ({
        ...d,
        revision: result.revision,
        lastGoodOutline: current.lastGoodOutline,
      }));
      if (
        latest.current.outline === current.outline &&
        latest.current.links === current.links &&
        latest.current.layout === current.layout &&
        latest.current.reviews === current.reviews
      ) {
        dirty.current = false;
        setStatus("저장됨");
        try {
          localStorage.removeItem(recoveryKey);
        } catch {
          /* ignore */
        }
      } else {
        setStatus("미저장");
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          void save();
        }, 200);
      }
    } catch (e) {
      setStatus(`저장 실패: ${String(e)}`);
      try {
        const fresh = (await fetch(url, { cache: "no-store" }).then((r) =>
          r.json(),
        )) as Data;
        setData((d) => ({ ...d, recoveryBackup: fresh.recoveryBackup }));
      } catch {
        /* local recovery remains */
      }
    } finally {
      saving.current = false;
    }
  }
  function change(patch: Partial<Data>) {
    if (
      Object.entries(patch).every(
        ([key, value]) => latest.current[key as keyof Data] === value,
      )
    )
      return;
    const previous = snapshot(latest.current);
    setHistory((h) => [...h.slice(-99), previous]);
    setFuture([]);
    dirty.current = true;
    setStatus("미저장");
    setData((d) => ({ ...d, ...patch }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void save();
    }, 1100);
  }
  function edit(source: string) {
    change({ outline: source });
  }
  function undo() {
    if (!history.length) return;
    setFuture((f) => [...f, snapshot(data)]);
    setData((d) => ({ ...d, ...history.at(-1)! }));
    setHistory((h) => h.slice(0, -1));
    dirty.current = true;
    setStatus("미저장");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void save();
    }, 1100);
  }
  function redo() {
    if (!future.length) return;
    setHistory((h) => [...h, snapshot(data)]);
    setData((d) => ({ ...d, ...future.at(-1)! }));
    setFuture((f) => f.slice(0, -1));
    dirty.current = true;
    setStatus("미저장");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void save();
    }, 1100);
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || composing.current) return;
      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
      if (
        e.ctrlKey &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    if (!loaded) return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        const fresh = (await res.json()) as Data;
        if (
          !dirty.current &&
          !conflict &&
          fresh.revision !== latest.current.revision
        ) {
          setData(fresh);
          setHistory([]);
          setFuture([]);
          setStatus("외부 변경 반영됨");
        } else if (
          JSON.stringify(fresh.scenes.map((s) => [s.file, s.id, s.hash])) !==
          JSON.stringify(
            latest.current.scenes.map((s) => [s.file, s.id, s.hash]),
          )
        )
          setData((d) => ({ ...d, scenes: fresh.scenes }));
      } catch {
        /* next check */
      }
    }, 4000);
    return () => clearInterval(interval);
  }, [loaded, conflict, url]);
  const overview = scope === "all";
  const groupOf = (c: OutlineCard) => c.group || "ungrouped";
  const groupIds = [
    ...new Set([
      ...Array.from(
        chartSource.matchAll(/^### .+ \{#([A-Za-z][\w-]*)\}\s*$/gm),
        (m) => m[1]!,
      ),
      ...parsed.cards.map(groupOf),
    ]),
  ];
  const actIds = [
    ...new Set(
      Array.from(
        chartSource.matchAll(/^## .+ \{#([A-Za-z][\w-]*)\}\s*$/gm),
        (m) => m[1]!,
      ),
    ),
  ];
  const groupTitle = (id: string) =>
    id === "ungrouped"
      ? "미분류 사건"
      : chartSource.match(new RegExp(`^### (.+?) \\{#${id}\\}`, "m"))?.[1] ||
        id;
  const byId = new Map(parsed.cards.map((c) => [c.id, c]));
  const visible = parsed.cards.filter(
    (c) =>
      (scope === "all" || c.act === scope || groupOf(c) === scope) &&
      (showFailures || c.kind !== "실패") &&
      (showEndings || c.kind !== "결말"),
  );
  const groupNodes: Node[] = groupIds.map((id, i) => {
    const own = parsed.cards.filter((c) => groupOf(c) === id);
    const endings = own.filter((c) => c.kind === "결말").length,
      failures = own.filter((c) => c.kind === "실패").length;
    return {
      id,
      position: data.layout[id] ?? {
        x: 20 + (i % 3) * 330,
        y: 20 + Math.floor(i / 3) * 150,
      },
      data: {
        label: (
          <div className="plan-card">
            <small>{own[0]?.act || "초안"} · 사건 묶음</small>
            <b>{groupTitle(id)}</b>
            <small>
              {own.filter((c) => c.kind === "사건" || c.kind === "선택").length}
              개 주요 카드 · 실패 {failures}개 · 결말 {endings}개
            </small>
            <small>눌러서 이 부분만 보기</small>
          </div>
        ),
      },
      style: {
        width: 270,
        border: "1px solid #64748b",
        borderRadius: 8,
        background: "#172033",
        color: "#e2e8f0",
      },
    };
  });
  const detailRowHeights: number[] = [];
  visible.forEach((c, i) => {
    const shownOptions = c.options.filter(
      (o) => !["실패", "결말"].includes(byId.get(o.target)?.kind || ""),
    );
    const optionLines = shownOptions.reduce(
      (sum, option) => sum + Math.max(1, Math.ceil(option.text.length / 22)),
      0,
    );
    const height = c.kind === "선택" ? 85 + optionLines * 18 + 55 : 105;
    const row = Math.floor(i / 2);
    detailRowHeights[row] = Math.max(detailRowHeights[row] || 0, height + 50);
  });
  const detailRowTops: number[] = [];
  detailRowHeights.forEach((height, row) => {
    detailRowTops[row] = row
      ? detailRowTops[row - 1]! + detailRowHeights[row - 1]!
      : 20;
  });
  const detailNodes: Node[] = visible.map((c, i) => ({
    id: c.id,
    position: data.layout[c.id] ?? {
      x: 40 + (i % 2) * 350,
      y: detailRowTops[Math.floor(i / 2)]!,
    },
    data: {
      label: (
        <div className={`plan-card plan-${c.kind}`}>
          <small>
            {c.kind} · {c.group || c.act}{" "}
            {c.id === parsed.startId ? "· 시작" : ""}
          </small>
          <b>{c.title}</b>
          <small>{c.id}</small>
          {c.kind === "선택" && (
            <>
              {c.options
                .filter(
                  (o) =>
                    byId.get(o.target)?.kind !== "실패" &&
                    byId.get(o.target)?.kind !== "결말",
                )
                .map((o) => (
                  <div key={o.id}>
                    {o.text} → {o.target}
                  </div>
                ))}
              {c.options.filter((o) => byId.get(o.target)?.kind === "실패")
                .length > 0 && (
                <small>
                  실패하는 선택{" "}
                  {
                    c.options.filter((o) => byId.get(o.target)?.kind === "실패")
                      .length
                  }
                  개 {showFailures ? "펼침" : "접힘"}
                </small>
              )}
              {c.options.filter((o) => byId.get(o.target)?.kind === "결말")
                .length > 0 && (
                <small>
                  결말{" "}
                  {
                    c.options.filter((o) => byId.get(o.target)?.kind === "결말")
                      .length
                  }
                  개 {showEndings ? "펼침" : "접힘"}
                </small>
              )}
            </>
          )}
        </div>
      ),
    },
    style: {
      width: 250,
      opacity:
        routeFilter !== "all" && c.route && c.route !== routeFilter ? 0.45 : 1,
      border: selected === c.id ? "2px solid #f59e0b" : "1px solid #475569",
      borderRadius: 8,
      background: "#172033",
      color: "#e2e8f0",
    },
  }));
  const nodes = overview ? groupNodes : detailNodes;
  useEffect(() => {
    if (!loaded || !flow || !nodes.length) return;
    const frame = requestAnimationFrame(
      () => void flow.fitView({ padding: 0.2, maxZoom: 1, duration: 200 }),
    );
    return () => cancelAnimationFrame(frame);
  }, [flow, loaded, scope, nodes.length]);
  useEffect(() => {
    if (!flow) return;
    const onResize = () => {
      requestAnimationFrame(
        () => void flow.fitView({ padding: 0.15, maxZoom: 1, duration: 0 }),
      );
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [flow]);
  const rawEdges = parsed.cards.flatMap((c) =>
    (c.kind === "선택"
      ? c.options.map((o) => ({ target: o.target, label: o.text }))
      : c.next
        ? [{ target: c.next, label: "" }]
        : []
    ).map((e) => ({ source: c.id, ...e })),
  );
  const groupedExits = new Map<string, number>();
  if (overview)
    for (const edge of rawEdges) {
      const source = byId.get(edge.source),
        target = byId.get(edge.target);
      if (!source || !target || groupOf(source) === groupOf(target)) continue;
      const key = `${groupOf(source)}:${groupOf(target)}`;
      groupedExits.set(key, (groupedExits.get(key) || 0) + 1);
    }
  const seenEdges = new Set<string>();
  const edges: Edge[] = rawEdges.flatMap((e, i) => {
    const src = byId.get(e.source),
      dest = byId.get(e.target);
    if (!src || !dest) return [];
    const source = overview ? groupOf(src) : src.id,
      target = overview ? groupOf(dest) : dest.id;
    if (
      !source ||
      !target ||
      source === target ||
      !nodes.some((n) => n.id === source) ||
      !nodes.some((n) => n.id === target)
    )
      return [];
    const key = `${source}:${target}${overview ? "" : `:${e.label}`}`;
    if (seenEdges.has(key)) return [];
    seenEdges.add(key);
    return [
      {
        id: `${source}-${target}-${i}`,
        source,
        target,
        label: overview
          ? `${groupedExits.get(`${source}:${target}`) || 1}개 출구${Math.abs(groupIds.indexOf(source) - groupIds.indexOf(target)) > 1 ? " · 지름길" : ""}`
          : e.label
            ? `${e.label.slice(0, 18)}${e.label.length > 18 ? "…" : ""}`
            : undefined,
        markerEnd: { type: MarkerType.ArrowClosed },
        style: { stroke: "#94a3b8" },
        labelStyle: { fill: "#172033" },
      },
    ];
  });
  function append(kind: "사건" | "선택" | "결말" | "실패") {
    if (parseErrors.length) return;
    const id = newId(kind === "선택" ? "ch" : "ev");
    const group =
      card?.group ||
      (groupIds.includes(scope) ? scope : parsed.cards.at(-1)?.group) ||
      (parsed.cards.length ? "ungrouped" : "seq_start");
    const lines = data.outline.split("\n");
    if (!parsed.cards.length && !lines.some((line) => /^### .+ \{#/.test(line)))
      lines.push("", "## 1막 {#act_1}", "### 시작 {#seq_start}", "");
    let insertAt = card?.end ?? lines.length;
    if (!card && group !== "ungrouped") {
      const start = lines.findIndex(
        (line) => line.startsWith("### ") && line.endsWith(`{#${group}}`),
      );
      if (start >= 0) {
        const next = lines.findIndex(
          (line, i) => i > start && (/^## /.test(line) || /^### /.test(line)),
        );
        insertAt = next < 0 ? lines.length : next;
      }
    }
    const oldTarget = card?.kind === "사건" ? card.next || "?" : "?";
    const text = [
      `#### ${kind}: 새 ${kind} {#${id}}`,
      "요약: ",
      ...(kind === "선택"
        ? [
            `- {#${newId("opt")}} 첫 선택 -> ${oldTarget}`,
            `- {#${newId("opt")}} 다른 선택 -> ?`,
          ]
        : kind === "사건"
          ? [`다음: ${oldTarget}`]
          : []),
      "",
    ];
    lines.splice(insertAt, 0, ...text);
    let result = lines.join("\n");
    if (!parsed.cards.length && kind === "사건")
      result = result.replace(/^start: \?$/m, `start: ${id}`);
    if (card?.kind === "사건")
      result = replaceCardField(
        result,
        parseOutline(result).cards.find((c) => c.id === card.id)!,
        "next",
        id,
      );
    edit(result);
    setSelected(id);
    setScope(group);
  }
  function addAct() {
    if (parseErrors.length) return;
    const name = window.prompt("새 막 이름", "새 막");
    if (!name?.trim()) return;
    const act = newId("act"),
      group = newId("seq");
    edit(
      `${data.outline.trimEnd()}\n\n## ${name.trim()} {#${act}}\n### 시작 {#${group}}\n`,
    );
    setSelected("");
    setScope(group);
  }
  function addGroup() {
    if (parseErrors.length) return;
    const name = window.prompt("사건 묶음 이름", "새 묶음");
    if (!name?.trim()) return;
    const act =
      card?.act ||
      (actIds.includes(scope) ? scope : parsed.cards.at(-1)?.act) ||
      actIds[0];
    if (!act) {
      addAct();
      return;
    }
    const lines = data.outline.split("\n"),
      start = lines.findIndex(
        (line) => line.startsWith("## ") && line.endsWith(`{#${act}}`),
      );
    let at = lines.findIndex((line, i) => i > start && /^## /.test(line));
    if (at < 0) at = lines.length;
    const id = newId("seq");
    lines.splice(at, 0, `### ${name.trim()} {#${id}}`, "");
    edit(lines.join("\n"));
    setSelected("");
    setScope(id);
  }
  function deleteCard() {
    if (!card || parseErrors.length) return;
    const incoming = parsed.cards.reduce(
        (n, c) =>
          n +
          (c.next === card.id ? 1 : 0) +
          c.options.filter((o) => o.target === card.id).length,
        0,
      ),
      linked = data.links.filter((l) => l.cardId === card.id).length;
    if (
      !window.confirm(
        `${card.title} 삭제: 들어오는 연결 ${incoming}개는 미정으로 바뀌고 대본 연결 ${linked}개는 삭제된 카드 상태로 보존됩니다. 계속할까요?`,
      )
    )
      return;
    const lines = data.outline.split("\n");
    lines.splice(card.start, card.end - card.start);
    let result = lines.join("\n");
    let next = parseOutline(result);
    for (const c of next.cards.filter((c) => c.next === card.id)) {
      result = replaceCardField(result, c, "next", "?");
      next = parseOutline(result);
    }
    for (const c of next.cards.filter((c) => c.kind === "선택"))
      for (const o of c.options.filter((o) => o.target === card.id)) {
        result = replaceOption(
          result,
          parseOutline(result).cards.find((v) => v.id === c.id)!,
          { ...o, target: "?" },
        );
      }
    edit(result);
    setSelected("");
  }
  function duplicateCard() {
    if (!card || parseErrors.length) return;
    const id = newId(card.kind === "선택" ? "ch" : "ev"),
      lines = data.outline.split("\n"),
      section = lines.slice(card.start, card.end);
    section[0] = `#### ${card.kind}: ${card.title} {#${id}}`;
    let inNotes = false;
    for (let i = 1; i < section.length; i++) {
      const line = section[i]!;
      if (/^#{4,} /.test(line)) inNotes = true;
      if (!inNotes)
        section[i] = line
          .replace(/^다음: .+$/, "다음: ?")
          .replace(
            /^- \{#([\w-]+)\} (.*?) -> .+$/,
            (_all, _old: string, text: string) =>
              `- {#${newId("opt")}} ${text} -> ?`,
          );
    }
    lines.splice(card.end, 0, ...section);
    edit(lines.join("\n"));
    setSelected(id);
  }
  function optionAction(id: string, action: "up" | "down" | "delete") {
    if (!card || card.kind !== "선택" || parseErrors.length) return;
    const lines = data.outline.split("\n"),
      index = lines.findIndex(
        (line, i) =>
          i > card.start && i < card.end && line.startsWith(`- {#${id}} `),
      );
    if (index < 0) return;
    if (action === "delete") {
      lines.splice(index, 1);
      edit(lines.join("\n"));
      return;
    }
    const neighbor = action === "up" ? index - 1 : index + 1;
    if (
      neighbor <= card.start ||
      neighbor >= card.end ||
      !lines[neighbor]?.startsWith("- {#")
    )
      return;
    [lines[index], lines[neighbor]] = [lines[neighbor]!, lines[index]!];
    edit(lines.join("\n"));
  }
  function addOption() {
    if (!card || card.kind !== "선택" || parseErrors.length) return;
    const lines = data.outline.split("\n");
    let last = -1;
    for (
      let i = card.start + 1;
      i < card.end && !/^#{4,} /.test(lines[i] || "");
      i++
    )
      if (lines[i]?.startsWith("- {#")) last = i;
    lines.splice(
      last >= 0 ? last + 1 : card.start + 1,
      0,
      `- {#${newId("opt")}} 새 선택 -> ?`,
    );
    edit(lines.join("\n"));
  }
  function insertOptionEvent(optionId: string) {
    if (!card || card.kind !== "선택" || parseErrors.length) return;
    const option = card.options.find((o) => o.id === optionId);
    if (!option) return;
    const id = newId("ev"),
      lines = data.outline.split("\n");
    lines.splice(
      card.end,
      0,
      `#### 사건: 새 사건 {#${id}}`,
      "요약: ",
      `다음: ${option.target}`,
      "",
    );
    let result = lines.join("\n");
    const updated = parseOutline(result).cards.find((c) => c.id === card.id)!;
    result = replaceOption(result, updated, { ...option, target: id });
    edit(result);
    setSelected(id);
  }
  function moveToGroup(groupId: string) {
    if (!card || card.group === groupId || parseErrors.length) return;
    const lines = data.outline.split("\n"),
      section = lines.splice(card.start, card.end - card.start);
    const groupStart = lines.findIndex(
      (line) => line.startsWith("### ") && line.endsWith(`{#${groupId}}`),
    );
    if (groupStart < 0) return;
    let at = lines.findIndex(
      (line, i) => i > groupStart && (/^## /.test(line) || /^### /.test(line)),
    );
    if (at < 0) at = lines.length;
    lines.splice(at, 0, ...section);
    edit(lines.join("\n"));
    setScope(groupId);
  }
  function changeKind(kind: OutlineCard["kind"]) {
    if (!card || kind === card.kind || parseErrors.length) return;
    const outgoing = card.next || card.options.length;
    if (
      outgoing &&
      !window.confirm(
        `종류 변경으로 나가는 연결 ${card.next ? 1 : card.options.length}개가 제거될 수 있습니다. 계속할까요?`,
      )
    )
      return;
    const lines = data.outline.split("\n"),
      section = lines.slice(card.start, card.end);
    section[0] = `#### ${kind}: ${card.title} {#${card.id}}`;
    let inNotes = false;
    const filtered = section.filter((line) => {
      if (/^#{4,} /.test(line)) inNotes = true;
      return (
        inNotes || (!line.startsWith("다음: ") && !line.startsWith("- {#"))
      );
    });
    if (kind === "사건") filtered.splice(1, 0, "다음: ?");
    if (kind === "선택")
      filtered.splice(
        1,
        0,
        `- {#${newId("opt")}} 첫 선택 -> ?`,
        `- {#${newId("opt")}} 다른 선택 -> ?`,
      );
    lines.splice(card.start, card.end - card.start, ...filtered);
    edit(lines.join("\n"));
  }
  function updateField(
    field: "title" | "summary" | "cast" | "route" | "next",
    value: string,
  ) {
    if (card && !parseErrors.length)
      edit(replaceCardField(data.outline, card, field, value));
  }
  function exportSvg() {
    const esc = (s: string) =>
      s
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    const maxX = Math.max(800, ...nodes.map((n) => n.position.x + 310)),
      maxY = Math.max(400, ...nodes.map((n) => n.position.y + 160));
    const width = maxX + 40,
      height = maxY + 50;
    const byNode = new Map(nodes.map((n) => [n.id, n]));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${esc(parsed.title)} 개요"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#64748b"/></marker></defs><rect width="100%" height="100%" fill="#fff"/><text x="24" y="28" font-size="18" font-weight="bold">${esc(parsed.title)} · ${esc(scope === "all" ? "전체 흐름" : scope)}</text>${edges
      .map((e) => {
        const a = byNode.get(e.source),
          b = byNode.get(e.target);
        return a && b
          ? `<path d="M${a.position.x + 155} ${a.position.y + 140} L${b.position.x + 155} ${b.position.y + 50}" stroke="#64748b" fill="none" marker-end="url(#arrow)"/>`
          : "";
      })
      .join("")}${nodes
      .map((n) => {
        const c = byId.get(n.id),
          label = overview ? groupTitle(n.id) : c?.title || n.id,
          kind = overview ? "사건 묶음" : c?.kind || "사건";
        return `<rect x="${n.position.x}" y="${n.position.y + 50}" width="280" height="90" rx="8" fill="#f1f5f9" stroke="#64748b"/><text x="${n.position.x + 12}" y="${n.position.y + 75}" font-size="12">${esc(kind)}</text><text x="${n.position.x + 12}" y="${n.position.y + 103}" font-size="15" font-weight="bold">${esc(label.slice(0, 26))}</text>`;
      })
      .join(
        "",
      )}<text x="24" y="${height - 15}" font-size="12">범례: 사건 · 선택 · 결말 · 실패 / ${!showFailures || !showEndings ? "접힌 항목 있음" : "모두 펼침"}</text></svg>`;
    download("outline.svg", svg, "image/svg+xml");
  }
  function close() {
    if (
      manuscriptEdit &&
      manuscriptEdit.content !== manuscriptEdit.originalContent &&
      !window.confirm(
        "미저장 대본 편집이 있습니다. 내용을 별도 사본으로 보관하고 전환할까요?",
      )
    )
      return;
    if (
      manuscriptEdit &&
      manuscriptEdit.content !== manuscriptEdit.originalContent
    )
      download(
        `${manuscriptEdit.file}-recovery.md`,
        manuscriptEdit.content,
        "text/markdown",
      );
    if (
      dirty.current &&
      !window.confirm(
        "미저장 개요가 있습니다. 전체 planning 복구 사본을 내려받고 전환할까요?",
      )
    )
      return;
    if (dirty.current)
      download(
        `${projectId}-planning-recovery.json`,
        JSON.stringify(snapshot(data), null, 2),
        "application/json",
      );
    onClose();
  }
  const sceneMap = new Map(data.scenes.map((s) => [`${s.file}:${s.id}`, s]));
  const skeletonCards = parsed.cards.filter(
    (c) =>
      c.kind === "사건" &&
      (scope === "all"
        ? c.act === (card?.act || parsed.cards[0]?.act)
        : c.act === scope || c.group === scope) &&
      !data.links.some((l) => l.cardId === c.id),
  );
  const skeletonContent = skeletonCards
    .map((c) => {
      const next = byId.get(c.next);
      const choices =
        next?.kind === "선택"
          ? next.options.map((o) => `- ${o.text} → ${o.target}`).join("\n")
          : c.next || "미정";
      return `### 🎬 scene: outline_${c.id}\n<!-- 개요 사건: ${c.title} / ${c.id} -->\n요약: ${c.summary}\n등장: ${c.cast}\n장면:\n대사:\n선택 결과:\n${choices}\n`;
    })
    .join("\n");
  async function createSkeleton() {
    if (parseErrors.length || !skeletonCards.length) return;
    if (dirty.current) {
      await save();
      if (dirty.current) return;
    }
    const res = await fetch(`${url}/skeleton`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file: skeletonFile,
        content: skeletonContent,
        cards: skeletonCards.map((c) => ({
          cardId: c.id,
          sceneId: `outline_${c.id}`,
          baselineOutline: semantic(c),
        })),
      }),
    });
    const result = await res.json();
    if (!res.ok) {
      setStatus(result.error || `뼈대 생성 실패 ${res.status}`);
      return;
    }
    const fresh = (await fetch(url, { cache: "no-store" }).then((r) =>
      r.json(),
    )) as Data;
    setData(fresh);
    setStatus(`${result.file} 생성됨`);
  }
  async function openManuscript(file: string) {
    if (
      manuscriptEdit &&
      manuscriptEdit.content !== manuscriptEdit.originalContent
    ) {
      if (
        !window.confirm(
          "미저장 대본을 별도 사본으로 보관하고 다른 파일을 열까요?",
        )
      )
        return;
      download(
        `${manuscriptEdit.file}-recovery.md`,
        manuscriptEdit.content,
        "text/markdown",
      );
    }
    const res = await fetch(
      `${url}/manuscript?file=${encodeURIComponent(file)}`,
      { cache: "no-store" },
    );
    const result = await res.json();
    if (!res.ok) {
      setStatus(result.error);
      return;
    }
    setManuscriptEdit({
      file,
      content: result.content,
      originalContent: result.content,
      revision: result.revision,
    });
    setManuscriptConflict(null);
  }
  async function saveManuscript() {
    if (!manuscriptEdit) return;
    const res = await fetch(
      `${url}/manuscript?file=${encodeURIComponent(manuscriptEdit.file)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(manuscriptEdit),
      },
    );
    const result = await res.json();
    if (res.status === 409) {
      setManuscriptConflict(result);
      setStatus("대본 외부 변경 확인 필요");
      return;
    }
    if (!res.ok) {
      setStatus(result.error || "대본 저장 실패");
      return;
    }
    setManuscriptEdit({
      ...manuscriptEdit,
      originalContent: manuscriptEdit.content,
      revision: result.revision,
    });
    const fresh = (await fetch(url, { cache: "no-store" }).then((r) =>
      r.json(),
    )) as Data;
    setData((d) => ({ ...d, scenes: fresh.scenes }));
    setStatus("대본 저장됨 · 연결별 검토 필요");
  }
  return (
    <div
      className="plan-root"
      onCompositionStart={() => {
        if (compositionEndTimer.current)
          clearTimeout(compositionEndTimer.current);
        composing.current = true;
      }}
      onCompositionEnd={() => {
        compositionEndTimer.current = setTimeout(() => {
          composing.current = false;
        }, 100);
      }}
      onPointerDownCapture={(e) => {
        if (
          composing.current &&
          (e.target as HTMLElement).closest("button, select")
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onClickCapture={(e) => {
        if (
          composing.current &&
          (e.target as HTMLElement).closest("button, select")
        ) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onKeyDownCapture={(e) => {
        if (
          composing.current &&
          (e.target as HTMLElement).closest("button, select")
        ) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const node = (e.target as HTMLElement).closest<HTMLElement>(
          ".react-flow__node",
        );
        if (!composing.current && node && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          const id = node.dataset.id;
          if (id) {
            if (overview) setScope(id);
            else setSelected(id);
          }
        }
      }}
    >
      <header className="plan-toolbar">
        <b>{parsed.title || projectId} · 스토리 설계</b>
        <span>{status}</span>
        <button onClick={() => void save()}>저장</button>
        <button onClick={undo} disabled={!history.length}>
          되돌리기
        </button>
        <button onClick={redo} disabled={!future.length}>
          다시 실행
        </button>
        <button
          className="plan-drawer-toggle"
          onClick={() => setDrawerOpen(true)}
        >
          상세
        </button>
        <button onClick={close}>게임 구성으로</button>
      </header>
      {endingListOpen && (
        <div className="plan-ending-list">
          <button onClick={() => setEndingListOpen(false)}>닫기</button>
          <h3>
            전체 결말 {parsed.cards.filter((c) => c.kind === "결말").length}개
          </h3>
          {parsed.cards
            .filter((c) => c.kind === "결말")
            .map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  setScope(groupOf(c));
                  setShowEndings(true);
                  setSelected(c.id);
                  setEndingListOpen(false);
                }}
              >
                {c.title} · {groupTitle(groupOf(c))}
              </button>
            ))}
        </div>
      )}
      {recovery && (
        <div className="plan-conflict">
          <b>이 프로젝트의 미저장 복구 사본이 있습니다.</b>
          <details>
            <summary>현재 파일과 비교</summary>
            <div className="plan-compare">
              <pre>{data.outline}</pre>
              <pre>{recovery.outline}</pre>
            </div>
          </details>
          <button
            onClick={() => {
              setData((d) => ({ ...d, ...recovery }));
              dirty.current = true;
              setRecovery(null);
              setStatus("복구 사본 적용 · 저장 전 검토 필요");
            }}
          >
            복구 사본 적용
          </button>
          <button
            onClick={() => {
              download(
                `${projectId}-planning-recovery.json`,
                JSON.stringify(recovery, null, 2),
                "application/json",
              );
              setRecovery(null);
              try {
                localStorage.removeItem(recoveryKey);
              } catch {
                /* ignore */
              }
            }}
          >
            사본 내려받고 현재 파일 사용
          </button>
        </div>
      )}
      {status.startsWith("저장 실패") && (
        <div className="plan-conflict">
          <b>
            저장 실패 · 현재 편집은 메모리와 프로젝트별 로컬 복구에 남아
            있습니다.
          </b>
          <button
            onClick={() =>
              download(
                `${projectId}-planning-recovery.json`,
                JSON.stringify(snapshot(data), null, 2),
                "application/json",
              )
            }
          >
            현재 편집 사본 내려받기
          </button>
          {data.recoveryBackup && (
            <details>
              <summary>저장 전 사본과 비교</summary>
              <div className="plan-compare">
                <pre>{data.outline}</pre>
                <pre>{data.recoveryBackup.outline}</pre>
              </div>
            </details>
          )}
          <button onClick={() => void save()}>저장 재시도</button>
        </div>
      )}
      <nav className="plan-toolbar">
        <button onClick={() => setMode("chart")}>차트</button>
        <button onClick={() => setMode("source")}>원고</button>
        <button onClick={() => setMode("split")}>나란히</button>
        <button
          onClick={() => {
            setMode("read");
            setTrail([parsed.startId]);
          }}
        >
          따라 읽기
        </button>
        <button onClick={() => setMode("links")}>대본 연결</button>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">전체 흐름</option>
          {[
            ...new Set([
              ...parsed.cards.flatMap((c) => [c.act, c.group]),
              ...groupIds,
            ]),
          ]
            .filter(Boolean)
            .map((v) => (
              <option key={v}>{v}</option>
            ))}
        </select>
        <select
          aria-label="경로 강조"
          value={routeFilter}
          onChange={(e) => setRouteFilter(e.target.value)}
        >
          <option value="all">모든 경로</option>
          {[...new Set(parsed.cards.map((c) => c.route).filter(Boolean))].map(
            (r) => (
              <option key={r}>{r}</option>
            ),
          )}
        </select>
        <button onClick={() => setEndingListOpen(!endingListOpen)}>
          결말 목록
        </button>
        <button onClick={() => setShowFailures(!showFailures)}>
          실패 {showFailures ? "접기" : "펼치기"}
        </button>
        <button onClick={() => setShowEndings(!showEndings)}>
          결말 {showEndings ? "접기" : "펼치기"}
        </button>
        <button onClick={() => setIssuesOpen(!issuesOpen)}>
          검토 {issues.length}
        </button>
        <button
          onClick={() => download("outline.md", data.outline, "text/markdown")}
        >
          Markdown
        </button>
        <button onClick={exportSvg}>SVG</button>
      </nav>
      {conflict && (
        <div className="plan-conflict">
          <b>외부 변경 확인 필요</b>
          <div className="plan-compare">
            <pre>{data.outline}</pre>
            <pre>{conflict.outline}</pre>
          </div>
          <button
            onClick={() => {
              download(
                `${projectId}-local-planning.json`,
                JSON.stringify(data, null, 2),
                "application/json",
              );
              setData((d) => ({ ...d, ...conflict }));
              setConflict(null);
              setHistory([]);
              setFuture([]);
              dirty.current = false;
              setRecovery(null);
              try {
                localStorage.removeItem(recoveryKey);
              } catch {
                /* downloaded copy remains available */
              }
              setStatus("외부 변경 반영됨");
            }}
          >
            내 편집 별도 사본 + 외부 변경 사용
          </button>
          <button
            onClick={() => {
              download(
                `${projectId}-external-planning.json`,
                JSON.stringify(conflict, null, 2),
                "application/json",
              );
              setData((d) => ({ ...d, revision: conflict.revision }));
              setConflict(null);
              dirty.current = true;
              setStatus("외부 변경을 보관했습니다. 비교 후 저장하세요");
            }}
          >
            외부 사본 보관 · 내 편집 유지
          </button>
        </div>
      )}
      {parseErrors.length > 0 && (
        <div className="plan-error">
          현재 원고를 반영하지 못한 차트 · 의미 편집과 뼈대 생성 잠김:{" "}
          {parseErrors.join(" / ")}
          <details>
            <summary>마지막 정상 원고와 비교</summary>
            <div className="plan-compare">
              <pre>{data.outline}</pre>
              <pre>{data.lastGoodOutline || "정상 복구본 없음"}</pre>
            </div>
            <button
              disabled={!data.lastGoodOutline}
              onClick={() => data.lastGoodOutline && edit(data.lastGoodOutline)}
            >
              정상본을 원고에 복원
            </button>
          </details>
        </div>
      )}
      <div className="plan-body">
        {issuesOpen && (
          <aside className="plan-side">
            <h3>구조 검토</h3>
            {issues.map((issue, i) => (
              <p key={i}>{issue}</p>
            ))}
            <h3>검토 메모</h3>
            <label>
              <input
                type="checkbox"
                checked={unresolvedOnly}
                onChange={(e) => setUnresolvedOnly(e.target.checked)}
              />
              미해결만
            </label>
            {data.reviews
              .filter((r) => !unresolvedOnly || !r.done)
              .map((r) => (
                <p key={r.id}>
                  <button
                    onClick={() => {
                      setSelected(r.cardId);
                      setScope(
                        parsed.cards.find((c) => c.id === r.cardId)?.group ||
                          "all",
                      );
                    }}
                  >
                    {r.cardId}: {r.text}
                  </button>
                  <button
                    onClick={() =>
                      change({
                        reviews: data.reviews.map((v) =>
                          v.id === r.id ? { ...v, done: !v.done } : v,
                        ),
                      })
                    }
                  >
                    {r.done ? "다시 열기" : "완료"}
                  </button>
                </p>
              ))}
            <textarea
              value={memoText}
              onChange={(e) => setMemoText(e.target.value)}
              placeholder="선택 카드 검토 메모"
            />
            <button
              disabled={!selected || !memoText.trim()}
              onClick={() => {
                change({
                  reviews: [
                    ...data.reviews,
                    {
                      id: newId("review"),
                      cardId: selected,
                      text: memoText.trim(),
                      done: false,
                    },
                  ],
                });
                setMemoText("");
              }}
            >
              메모 추가
            </button>
          </aside>
        )}
        {(mode === "source" || mode === "split") && (
          <textarea
            className="plan-source"
            value={data.outline}
            onChange={(e) => edit(e.target.value)}
            aria-label="개요 Markdown"
          />
        )}
        {(mode === "chart" || mode === "split") && (
          <main className="plan-chart">
            <div className="plan-actions">
              <button disabled={!!parseErrors.length} onClick={addAct}>
                + 막
              </button>
              <button disabled={!!parseErrors.length} onClick={addGroup}>
                + 묶음
              </button>
              <button
                disabled={!!parseErrors.length}
                onClick={() => append("사건")}
              >
                + 사건
              </button>
              <button
                disabled={!!parseErrors.length}
                onClick={() => append("선택")}
              >
                + 선택
              </button>
              <button
                disabled={!!parseErrors.length}
                onClick={() => append("결말")}
              >
                + 결말
              </button>
              <button
                disabled={!!parseErrors.length}
                onClick={() => append("실패")}
              >
                + 실패
              </button>
              <button
                disabled={!!parseErrors.length}
                onClick={() => change({ layout: {} })}
              >
                자동 정렬
              </button>
            </div>
            <ReactFlow
              key={scope}
              nodes={nodes}
              edges={edges}
              fitView
              maxZoom={1}
              onInit={setFlow}
              nodesDraggable={!parseErrors.length}
              onNodeClick={(_, n) =>
                overview ? setScope(n.id) : setSelected(n.id)
              }
              onNodeDragStop={(_, n) => {
                if (!parseErrors.length)
                  change({ layout: { ...data.layout, [n.id]: n.position } });
              }}
            >
              <Background />
              <Controls />
            </ReactFlow>
          </main>
        )}
        {mode === "read" && (
          <main className="plan-reader">
            {(() => {
              const current = parsed.cards.find((c) => c.id === trail.at(-1));
              return current ? (
                <>
                  <h2>{current.title}</h2>
                  <p>{current.summary}</p>
                  <p>등장: {current.cast}</p>
                  {current.kind === "선택"
                    ? current.options.map((o) => (
                        <button
                          key={o.id}
                          onClick={() => setTrail((t) => [...t, o.target])}
                        >
                          {o.text}
                        </button>
                      ))
                    : current.next && (
                        <button
                          onClick={() => setTrail((t) => [...t, current.next])}
                        >
                          다음 사건
                        </button>
                      )}
                  <p>
                    {trail.filter((id) => id === current.id).length > 1
                      ? "이미 방문한 사건입니다"
                      : ""}
                  </p>
                  <button
                    onClick={() => setTrail((t) => t.slice(0, -1))}
                    disabled={trail.length < 2}
                  >
                    이전 사건
                  </button>
                  <ol>
                    {trail.map((id, i) => (
                      <li key={i}>
                        {parsed.cards.find((c) => c.id === id)?.title ||
                          "아직 이어지는 사건이 없습니다"}
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <p>아직 이어지는 사건이 없습니다</p>
              );
            })()}
          </main>
        )}
        {mode === "links" && (
          <main className="plan-links">
            <h2>대본 연결</h2>
            <p>
              장면 ID로 연결합니다. 개요 변경은 원고와 게임 데이터에 자동
              반영되지 않습니다.
            </p>
            <label>
              연결할 개요 카드
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">카드를 선택하세요</option>
                {parsed.cards.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.kind} · {item.title}
                  </option>
                ))}
              </select>
            </label>
            <h3>변경 확인이 필요한 연결</h3>
            {data.links
              .filter((link) => {
                const item = byId.get(link.cardId);
                const scene = sceneMap.get(`${link.file}:${link.sceneId}`);
                return (
                  !item ||
                  !scene ||
                  semantic(item) !== link.baselineOutline ||
                  scene.hash !== link.baselineScene
                );
              })
              .map((link) => (
                <button
                  key={`${link.cardId}:${link.file}:${link.sceneId}`}
                  onClick={() => setSelected(link.cardId)}
                >
                  {link.cardId} → {link.sceneId} ·{" "}
                  {byId.has(link.cardId) ? "개요/대본 변경" : "개요 카드 삭제"}
                </button>
              ))}
            <h3>원고 장면 찾기</h3>
            <input
              placeholder="장면 ID·제목 검색"
              value={sceneQuery}
              onChange={(e) => setSceneQuery(e.target.value)}
            />
            <label>
              <input
                type="checkbox"
                checked={showSceneCandidates}
                onChange={(e) => setShowSceneCandidates(e.target.checked)}
              />
              ID 없는 제목/내용 후보도 표시
            </label>
            <div className="plan-scene-results">
              {data.scenes
                .filter(
                  (s) =>
                    (showSceneCandidates || !s.candidate) &&
                    (s.id + s.title)
                      .toLowerCase()
                      .includes(sceneQuery.toLowerCase()),
                )
                .slice(0, 40)
                .map((s) => (
                  <button
                    key={s.file + s.id}
                    onClick={() => {
                      if (
                        !card ||
                        data.links.some(
                          (l) =>
                            l.cardId === card.id &&
                            l.sceneId === s.id &&
                            l.file === s.file,
                        )
                      )
                        return;
                      if (
                        s.candidate &&
                        !window.confirm(
                          `고정 ID 없는 대본 후보를 제목과 내용으로 확인하세요:` +
                            "\n" +
                            s.excerpt,
                        )
                      )
                        return;
                      change({
                        links: [
                          ...data.links,
                          {
                            cardId: card.id,
                            sceneId: s.id,
                            file: s.file,
                            baselineOutline: semantic(card),
                            baselineScene: s.hash,
                          },
                        ],
                      });
                    }}
                  >
                    {s.id} · {s.file} {s.candidate ? "(수동 확인 후보)" : ""}
                  </button>
                ))}
            </div>
            <h3>선택 카드 연결</h3>
            {data.links
              .filter((l) => l.cardId === selected)
              .map((l, i) => {
                const s = sceneMap.get(`${l.file}:${l.sceneId}`);
                const changed =
                  semantic(card) !== l.baselineOutline ||
                  s?.hash !== l.baselineScene;
                return (
                  <section key={i}>
                    <b>{l.sceneId}</b>{" "}
                    {changed
                      ? "개요/대본 변경 — 확인 필요"
                      : l.reviewed
                        ? "검토 완료"
                        : "기준 일치 · 연결 검토 대기"}
                    <pre>{s?.excerpt || "장면을 찾지 못했습니다"}</pre>
                    <button
                      onClick={() =>
                        change({
                          links: data.links.map((v) =>
                            v === l
                              ? {
                                  ...v,
                                  baselineOutline: semantic(card),
                                  baselineScene: s?.hash || v.baselineScene,
                                  reviewed: true,
                                }
                              : v,
                          ),
                        })
                      }
                    >
                      이 연결 확인 완료
                    </button>
                    <button onClick={() => void openManuscript(l.file)}>
                      대본 수정
                    </button>
                  </section>
                );
              })}
            <h3>개요에서 삭제된 카드의 대본 연결</h3>
            {data.links
              .filter((l) => !parsed.cards.some((c) => c.id === l.cardId))
              .map((l) => (
                <p key={l.cardId + l.sceneId}>
                  {l.cardId} → {l.sceneId} · 개요에서 삭제됨 · 대본 유지
                </p>
              ))}
            {manuscriptEdit && (
              <section>
                <h3>대본 수동 편집 · {manuscriptEdit.file}</h3>
                <textarea
                  className="plan-manuscript-source"
                  value={manuscriptEdit.content}
                  onChange={(e) =>
                    setManuscriptEdit({
                      ...manuscriptEdit,
                      content: e.target.value,
                    })
                  }
                />
                <button onClick={() => void saveManuscript()}>대본 저장</button>
                <button
                  onClick={() => {
                    if (
                      manuscriptEdit.content !== manuscriptEdit.originalContent
                    ) {
                      if (
                        !window.confirm(
                          "미저장 대본을 사본으로 내려받고 닫을까요?",
                        )
                      )
                        return;
                      download(
                        `${manuscriptEdit.file}-recovery.md`,
                        manuscriptEdit.content,
                        "text/markdown",
                      );
                    }
                    setManuscriptEdit(null);
                  }}
                >
                  편집 닫기
                </button>
                {manuscriptConflict && (
                  <div className="plan-conflict">
                    <b>대본 외부 변경 확인 필요</b>
                    <div className="plan-compare">
                      <pre>{manuscriptEdit.content}</pre>
                      <pre>{manuscriptConflict.content}</pre>
                    </div>
                    <button
                      onClick={() => {
                        download(
                          `${manuscriptEdit.file}-local-copy.md`,
                          manuscriptEdit.content,
                          "text/markdown",
                        );
                        setManuscriptEdit({
                          ...manuscriptEdit,
                          content: manuscriptConflict.content,
                          originalContent: manuscriptConflict.content,
                          revision: manuscriptConflict.revision,
                        });
                        setManuscriptConflict(null);
                      }}
                    >
                      내 편집 사본 + 외부 변경 사용
                    </button>
                  </div>
                )}
              </section>
            )}
            <h3>새 대본 뼈대 미리보기</h3>
            <label>
              생성 파일
              <input
                value={skeletonFile}
                onChange={(e) => setSkeletonFile(e.target.value)}
              />
            </label>
            <pre>
              {skeletonContent || "선택 범위에 새 뼈대로 만들 사건이 없습니다"}
            </pre>
            <button
              disabled={!!parseErrors.length || !skeletonCards.length}
              onClick={() => void createSkeleton()}
            >
              선택한 뼈대 만들기
            </button>
            <p>기존 대본은 수동 편집합니다.</p>
          </main>
        )}
        {(mode === "chart" || mode === "split" || mode === "links") && (
          <aside
            className={`plan-inspector ${drawerOpen ? "plan-inspector-open" : ""}`}
          >
            <button
              className="plan-drawer-close"
              onClick={() => setDrawerOpen(false)}
            >
              상세 닫기
            </button>
            <h3>{card ? `${card.kind} · ${card.id}` : "카드를 선택하세요"}</h3>
            {card && (
              <fieldset disabled={!!parseErrors.length}>
                <div className="plan-ops">
                  <button onClick={() => append("사건")}>+ 다음 사건</button>
                  {card.kind === "사건" && (
                    <button onClick={() => append("선택")}>
                      선택으로 나누기
                    </button>
                  )}
                  <button onClick={duplicateCard}>복제</button>
                  <button onClick={deleteCard}>삭제</button>
                  {card.kind === "사건" && parsed.startId !== card.id && (
                    <button
                      onClick={() =>
                        edit(
                          data.outline.replace(
                            /^start: .*$/m,
                            `start: ${card.id}`,
                          ),
                        )
                      }
                    >
                      시작으로 지정
                    </button>
                  )}
                </div>
                <label>
                  종류
                  <select
                    value={card.kind}
                    onChange={(e) =>
                      changeKind(e.target.value as OutlineCard["kind"])
                    }
                  >
                    {["사건", "선택", "결말", "실패"].map((kind) => (
                      <option key={kind}>{kind}</option>
                    ))}
                  </select>
                </label>
                <label>
                  제목
                  <input
                    value={card.title}
                    disabled={!!parseErrors.length}
                    onChange={(e) => updateField("title", e.target.value)}
                  />
                </label>
                <label>
                  요약
                  <textarea
                    value={card.summary}
                    disabled={!!parseErrors.length}
                    onChange={(e) => updateField("summary", e.target.value)}
                  />
                </label>
                <label>
                  등장
                  <input
                    value={card.cast}
                    disabled={!!parseErrors.length}
                    onChange={(e) => updateField("cast", e.target.value)}
                  />
                </label>
                <label>
                  경로
                  <input
                    value={card.route}
                    disabled={!!parseErrors.length}
                    onChange={(e) => updateField("route", e.target.value)}
                  />
                </label>
                <label>
                  사건 묶음
                  <select
                    value={card.group}
                    onChange={(e) => moveToGroup(e.target.value)}
                  >
                    {groupIds.map((id) => (
                      <option key={id} value={id}>
                        {groupTitle(id)}
                      </option>
                    ))}
                  </select>
                </label>
                {card.kind === "선택" ? (
                  <>
                    {card.options.map((o) => (
                      <div key={o.id}>
                        <label>
                          선택지
                          <input
                            value={o.text}
                            onChange={(e) =>
                              edit(
                                replaceOption(data.outline, card, {
                                  ...o,
                                  text: e.target.value,
                                }),
                              )
                            }
                          />
                        </label>
                        <select
                          value={o.target}
                          onChange={(e) =>
                            edit(
                              replaceOption(data.outline, card, {
                                ...o,
                                target: e.target.value,
                              }),
                            )
                          }
                        >
                          <option value="?">대상 미정</option>
                          {parsed.cards
                            .filter((c) => c.id !== card.id)
                            .map((c) => (
                              <option value={c.id} key={c.id}>
                                {c.title} · {c.group}
                              </option>
                            ))}
                        </select>
                        <button onClick={() => optionAction(o.id, "up")}>
                          ↑
                        </button>
                        <button onClick={() => optionAction(o.id, "down")}>
                          ↓
                        </button>
                        <button onClick={() => insertOptionEvent(o.id)}>
                          새 사건
                        </button>
                        <button onClick={() => optionAction(o.id, "delete")}>
                          선택지 삭제
                        </button>
                      </div>
                    ))}
                    <button onClick={addOption}>+ 선택지</button>
                  </>
                ) : (
                  card.kind === "사건" && (
                    <label>
                      다음
                      <select
                        value={card.next || "?"}
                        onChange={(e) => updateField("next", e.target.value)}
                      >
                        <option value="?">대상 미정</option>
                        {parsed.cards
                          .filter((c) => c.id !== card.id)
                          .map((c) => (
                            <option value={c.id} key={c.id}>
                              {c.title} · {c.group}
                            </option>
                          ))}
                      </select>
                    </label>
                  )
                )}
              </fieldset>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
