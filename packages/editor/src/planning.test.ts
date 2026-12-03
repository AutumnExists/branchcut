import { describe, expect, it } from "vitest";
import {
  parseOutline,
  replaceCardField,
  replaceOption,
  validateOutline,
} from "./planning.js";

const source = `---
outlineVersion: 1
title: 시험
start: ev_a
---
## 1막 {#act_1}
### 첫 묶음 {#seq_1}
#### 사건: 출발 {#ev_a}
요약: 첫 장면
다음: ch_a
##### 사용자 메모
그대로 유지
#### 선택: 어디로? {#ch_a}
- {#opt_1} 왼쪽 -> ev_join
- {#opt_2} 오른쪽 -> ev_join
#### 사건: 합류 {#ev_join}
요약: 재회
다음: end_a
#### 결말: 도착 {#end_a}
요약: 끝
`;
describe("outline preservation", () => {
  it("keeps stable IDs, targets and unrelated notes after field edit", () => {
    const first = parseOutline(source);
    const edited = replaceCardField(
      source,
      first.cards[0]!,
      "title",
      "새 출발",
    );
    expect(edited).toContain("##### 사용자 메모\n그대로 유지");
    expect(parseOutline(edited).cards.map((c) => c.id)).toEqual(
      first.cards.map((c) => c.id),
    );
    expect(validateOutline(parseOutline(edited))).toEqual([]);
  });
  it("does not parse a field-looking line inside a free note", () => {
    const withNote = source.replace(
      "그대로 유지",
      "요약: 메모 속 예시이며 필드가 아님",
    );
    const card = parseOutline(withNote).cards[0]!;
    expect(card.summary).toBe("첫 장면");
    const changed = replaceCardField(withNote, card, "summary", "수정된 요약");
    expect(changed).toContain(
      "##### 사용자 메모\n요약: 메모 속 예시이며 필드가 아님",
    );
    expect(parseOutline(changed).cards[0]!.summary).toBe("수정된 요약");
  });
  it("preserves a free level-four heading and ignores metadata examples in it", () => {
    const withNote = source.replace(
      "##### 사용자 메모\n그대로 유지",
      "#### 임의 메모\n요약: 필드가 아닌 예시\nstart: missing\ntitle: 다른 제목",
    );
    const parsed = parseOutline(withNote);
    expect(parsed.errors).toEqual([]);
    expect(parsed.startId).toBe("ev_a");
    expect(parsed.title).toBe("시험");
    expect(parsed.cards[0]!.summary).toBe("첫 장면");
    const edited = replaceCardField(
      withNote,
      parsed.cards[0]!,
      "summary",
      "수정",
    );
    expect(edited).toContain(
      "#### 임의 메모\n요약: 필드가 아닌 예시\nstart: missing",
    );
  });
  it("accepts a UTF-8 BOM before the front matter", () => {
    expect(parseOutline(`\uFEFF${source}`).errors).toEqual([]);
    expect(parseOutline(`\uFEFF${source}`).startId).toBe("ev_a");
  });
  it("parses Windows CRLF manuscripts without treating the front matter as missing", () => {
    const parsed = parseOutline(source.replaceAll("\n", "\r\n"));
    expect(parsed.errors).toEqual([]);
    expect(validateOutline(parsed)).toEqual([]);
  });
  it("preserves choice target when wording changes", () => {
    const choice = parseOutline(source).cards[1]!;
    const changed = replaceOption(source, choice, {
      ...choice.options[1]!,
      text: "다른 길",
    });
    expect(parseOutline(changed).cards[1]!.options[1]).toEqual({
      id: "opt_2",
      text: "다른 길",
      target: "ev_join",
    });
  });
  it("reports malformed source and missing targets", () => {
    expect(
      parseOutline(source.replace("#### 사건: 출발", "#### 사건 출발")).errors
        .length,
    ).toBeGreaterThan(0);
    expect(
      validateOutline(parseOutline(source.replace("-> ev_join", "-> missing"))),
    ).toContain("ch_a: 대상 없음 missing");
  });
  it("detects group ID collisions and closed cycles without losing draft saveability", () => {
    const duplicate = source.replace(
      "### 첫 묶음 {#seq_1}",
      "### 첫 묶음 {#act_1}",
    );
    expect(parseOutline(duplicate).errors).toContain("7행 중복 ID: act_1");
    const loop = source.replace("다음: end_a", "다음: ev_a");
    expect(validateOutline(parseOutline(loop))).toContain(
      "ev_a: 종착점 없는 경로 또는 순환",
    );
  });
});
