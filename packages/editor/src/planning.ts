export type CardKind = "사건" | "선택" | "결말" | "실패";
export interface ChoiceOption {
  id: string;
  text: string;
  target: string;
}
export interface OutlineCard {
  id: string;
  kind: CardKind;
  title: string;
  summary: string;
  cast: string;
  route: string;
  next: string;
  options: ChoiceOption[];
  act: string;
  group: string;
  start: number;
  end: number;
}
export interface Outline {
  title: string;
  startId: string;
  cards: OutlineCard[];
  errors: string[];
}
const cardHead = /^#### (사건|선택|결말|실패): (.+?) \{#([A-Za-z][\w-]*)\}\s*$/;
const optionLine = /^- \{#([A-Za-z][\w-]*)\} (.*?) -> ([A-Za-z][\w-]*|\?)\s*$/;
export const newId = (prefix: string) =>
  `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
export function parseOutline(source: string): Outline {
  const lines = source.split("\n").map((line) => line.replace(/\r$/, "")),
    cards: OutlineCard[] = [],
    errors: string[] = [];
  if (lines[0]?.startsWith("\uFEFF")) lines[0] = lines[0].slice(1);
  let act = "",
    group = "",
    current: OutlineCard | undefined,
    inFreeSection = false;
  let title = "",
    startId = "";
  const seen = new Set<string>();
  const frontEnd = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  if (frontEnd < 0) errors.push("YAML 머리말 구분선 없음");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (i > 0 && i < frontEnd) {
      if (line.startsWith("title: ") && !title) title = line.slice(7).trim();
      if (line.startsWith("start: ") && !startId)
        startId = line.slice(7).trim();
    }
    const actMatch = line.match(/^## (.+?) \{#([A-Za-z][\w-]*)\}\s*$/);
    const groupMatch = line.match(/^### (.+?) \{#([A-Za-z][\w-]*)\}\s*$/);
    const head = line.match(cardHead);
    if (actMatch) {
      if (current) current.end = i;
      act = actMatch[2]!;
      group = "";
      inFreeSection = false;
      if (seen.has(act)) errors.push(`${i + 1}행 중복 ID: ${act}`);
      seen.add(act);
    }
    if (groupMatch) {
      if (current) current.end = i;
      group = groupMatch[2]!;
      inFreeSection = false;
      if (seen.has(group)) errors.push(`${i + 1}행 중복 ID: ${group}`);
      seen.add(group);
    }
    if (head) {
      if (current) current.end = i;
      current = {
        kind: head[1] as CardKind,
        title: head[2]!,
        id: head[3]!,
        summary: "",
        cast: "",
        route: "",
        next: "",
        options: [],
        act,
        group,
        start: i,
        end: lines.length,
      };
      cards.push(current);
      inFreeSection = false;
      if (seen.has(current.id))
        errors.push(`${i + 1}행 중복 ID: ${current.id}`);
      seen.add(current.id);
      continue;
    }
    if (/^#### (사건|선택|결말|실패):?/.test(line) && !head)
      errors.push(`${i + 1}행 카드 제목 형식 오류`);
    if (!current) continue;
    if (/^#{4,} /.test(line)) inFreeSection = true;
    if (inFreeSection) continue;
    if (line.startsWith("요약: ")) current.summary = line.slice(4);
    if (line.startsWith("등장: ")) current.cast = line.slice(4);
    if (line.startsWith("경로: ")) current.route = line.slice(4);
    if (line.startsWith("다음: ")) current.next = line.slice(4).trim();
    if (line.startsWith("- {#")) {
      const opt = line.match(optionLine);
      if (!opt) errors.push(`${i + 1}행 선택지 형식 오류`);
      else {
        if (seen.has(opt[1]!)) errors.push(`${i + 1}행 중복 ID: ${opt[1]}`);
        seen.add(opt[1]!);
        current.options.push({ id: opt[1]!, text: opt[2]!, target: opt[3]! });
      }
    }
  }
  if (current) current.end = lines.length;
  if (frontEnd < 0 || !lines.slice(1, frontEnd).includes("outlineVersion: 1"))
    errors.push("지원하지 않거나 없는 outlineVersion");
  if (!startId) errors.push("시작 ID 없음");
  return { title, startId, cards, errors };
}
export function replaceCardField(
  source: string,
  card: OutlineCard,
  field: "title" | "summary" | "cast" | "route" | "next",
  value: string,
): string {
  if (value.includes("\n")) throw new Error("필드에 줄바꿈을 넣을 수 없습니다");
  const lines = source.split("\n"),
    section = lines.slice(card.start, card.end);
  if (field === "title")
    section[0] = `#### ${card.kind}: ${value} {#${card.id}}`;
  else {
    const label = (
      { summary: "요약", cast: "등장", route: "경로", next: "다음" } as const
    )[field];
    const noteStart = section.findIndex(
      (line, i) => i > 0 && /^#{4,} /.test(line),
    );
    const index = section.findIndex(
      (line, i) =>
        (noteStart < 0 || i < noteStart) && line.startsWith(`${label}: `),
    );
    if (index >= 0) section[index] = `${label}: ${value}`;
    else section.splice(1, 0, `${label}: ${value}`);
  }
  lines.splice(card.start, card.end - card.start, ...section);
  return lines.join("\n");
}
export function replaceOption(
  source: string,
  card: OutlineCard,
  option: ChoiceOption,
): string {
  const lines = source.split("\n");
  const noteStart = lines.findIndex(
    (line, i) => i > card.start && i < card.end && /^#{4,} /.test(line),
  );
  const index = lines.findIndex(
    (line, i) =>
      i >= card.start &&
      i < card.end &&
      (noteStart < 0 || i < noteStart) &&
      line.startsWith(`- {#${option.id}} `),
  );
  if (index < 0) throw new Error("선택지 ID를 찾지 못했습니다");
  lines[index] = `- {#${option.id}} ${option.text} -> ${option.target || "?"}`;
  return lines.join("\n");
}
export function validateOutline(outline: Outline): string[] {
  const issues = [...outline.errors],
    ids = new Set(outline.cards.map((c) => c.id));
  if (!ids.has(outline.startId))
    issues.push(`시작 대상 없음: ${outline.startId}`);
  for (const card of outline.cards) {
    const targets =
      card.kind === "선택"
        ? card.options.map((o) => o.target)
        : card.next
          ? [card.next]
          : [];
    if (card.kind === "선택" && card.options.length < 2)
      issues.push(`${card.id}: 선택지 2개 미만`);
    for (const target of targets)
      if (target === "?") issues.push(`${card.id}: 대상 미정`);
      else if (!ids.has(target)) issues.push(`${card.id}: 대상 없음 ${target}`);
    if ((card.kind === "결말" || card.kind === "실패") && card.next)
      issues.push(`${card.id}: 종착 카드에 다음 연결`);
  }
  const reached = new Set<string>(),
    stack = [outline.startId];
  while (stack.length) {
    const id = stack.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    const c = outline.cards.find((item) => item.id === id);
    if (c)
      stack.push(
        ...(c.kind === "선택"
          ? c.options.map((o) => o.target)
          : [c.next]
        ).filter((t) => ids.has(t)),
      );
  }
  for (const card of outline.cards)
    if (!reached.has(card.id)) issues.push(`${card.id}: 시작에서 도달 불가`);
  const canEnd = new Set(
    outline.cards
      .filter((c) => c.kind === "결말" || c.kind === "실패")
      .map((c) => c.id),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const card of outline.cards) {
      if (canEnd.has(card.id)) continue;
      const targets =
        card.kind === "선택"
          ? card.options.map((o) => o.target)
          : card.next
            ? [card.next]
            : [];
      if (targets.some((target) => canEnd.has(target))) {
        canEnd.add(card.id);
        changed = true;
      }
    }
  }
  for (const card of outline.cards) {
    const targets =
      card.kind === "선택"
        ? card.options.map((o) => o.target)
        : card.next
          ? [card.next]
          : [];
    if (
      reached.has(card.id) &&
      targets.length &&
      targets.every((target) => ids.has(target)) &&
      !canEnd.has(card.id)
    )
      issues.push(`${card.id}: 종착점 없는 경로 또는 순환`);
  }
  return issues;
}
