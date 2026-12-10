# BranchCut — 아키텍처 리뷰 및 구현 기록 (v0.1 → v0.2 4탭·챕터 중심 UI)

> **작성 배경:** 초기 설계 검토에서 도출한 8대 기술 보강안과, 이를 기반으로 완성된 v0.2 **4탭·챕터 중심 에디터 및 범용 클린 Export 아키텍처**의 구현 현황을 정리한 기술 문서입니다.

---

## 1. 초기 설계 크리티컬 리뷰 및 8대 기술 보강 (구현 완료)

BranchCut의 핵심 철학(Single Source of Truth, Macro/Micro 2계층 분리, `branch` 독립 노드, 엔진 중립 JSON 계약, Simplicity First)을 실제 다작 상용 게임과 향후 Godot 4 포팅까지 견디도록 아래 8가지 구조적 보강을 코어와 런타임에 반영했습니다.

| # | 잠재 리스크 | 기술 보강안 (현재 코드베이스 반영 완료) |
| :-: | :--- | :--- |
| **1** | **`stageSnapshot` 수동 관리 시 드리프트 버그**<br>분기점이 늘어나면 앞 씬의 배경·표정·BGM 변경 시 수동 동기화 누락 발생 | **하이브리드 자동 상속 + 명시 오버라이드:** 런타임이 `reduceStage(stage, beat)`로 실시간 `StageState`를 추적하고 `branch` 진입 시 `merge(liveStage, branch.stageSnapshot)`를 자동 캡처합니다. 인게임 분기 지도 직접 점프 시 `resolveStaticStageAtNode()`가 선행 경로를 역추적해 자동 복원합니다. |
| **2** | **`panel_sequence` 진행 상태가 UI 로컬 상태에 갇힐 위험**<br>`currentBeatIndex`만 있으면 만화 패널 순차 점등이 UI에 종속되어 포팅 시 불일치 | **`currentSubStepIndex` 코어 승격:** `RunSession`에 `currentSubStepIndex`를 포함해 `panel_sequence`(최대 2×2 4컷 패널 포함)의 패널별 진행도 `ADVANCE` 1회당 1스텝씩 코어가 결정론적으로 제어합니다. |
| **3** | **Godot 4 1:1 포팅 시 상태머신 드리프트 위험**<br>코어 내부에 타이머·스토리지·오디오가 섞이면 타 언어 이식 시 버그 유발 | **순수 `step(bundle, state, command)` → `(NextState, Events[])` + 적합성 테스트(`conformance/`):** 코어는 100% 동기 순수 함수로 설계하고, 오디오·대기(`WAIT_REQUESTED`)·저장(`META_SAVE_REQUIRED`)은 이벤트로 방출합니다. |
| **4** | **타임루프 순환(Cycle) 및 `branchStack` 오염**<br>의도적 역방향 루프는 허용하되, `scene`/`condition`만 순환하는 소프트락은 차단 필요 | **분기 재진입 스택 정규화 + 검증기 분리:** 동일 `branch` 재진입 시 스택 중복 프레임을 정리합니다. 정적 검증기는 **`scene`/`condition`-only 순환은 `SCENE_ONLY_CYCLE` Error**, `branch` 경유 루프는 허용으로 구분합니다. |
| **5** | **스키마 버전 업그레이드 및 비공개 게임 격리**<br>v0.1 → v0.2 확장(히든 파라미터, 재시도 컷신, 챕터 구조) 시 기존 JSON 호환성 | **무손실 마이그레이션 + JSON Schema 3종:** `migrateBundle()`과 `migrateChaptersIfNeeded()`가 구 `chapter` 태그 프로젝트를 챕터 구조(`chapters` + `chapterId`)로 자동 변환하며, `packages/core/schemas/*.schema.json` 3종을 제공합니다. |
| **6** | **브라우저 오디오 자동재생 차단·코덱(OGG/Safari)·이미지 깜빡임**<br>Safari `.ogg` 미지원 및 첫 입력 전 오디오 차단 문제 | **방어적 `StoryAudioEngine` + Lookahead `AssetPreloader` + 플레이스홀더 폴백:** 멀티 포맷 배열과 내장 `synth:*` 프로시저럴 오디오를 지원하고, 첫 입력 시 자동 unlock·선행 프리로드·미제작 에셋 카드 폴백을 제공합니다. |
| **7** | **작업 손실 및 Git 협업 충돌**<br>단일 JSON 저장 시 머지 충돌 및 새로고침 유실 위험 | **Git 친화 폴더 직접 I/O + 50단계 Undo/Redo + 자동 임시저장:** `projects/<id>/` Workspace API 및 외부 폴더 File System Access API로 `project.json`·`graph.json`·`scenes/*.json`을 정렬된 2-space JSON으로 저장합니다. |
| **8** | **정적 검증기 사각지대**<br>중복 코드, 잘못된 표정/파라미터 키, 조건부 선택지 소프트락 사전 탐지 필요 | **8대 정적 검증기 (16종 코드):** 시작 노드, 중복 ID/선택지/룰/엔딩 코드, 막다른 길, 깨진 노드/씬/에셋/파라미터 참조, Auto-only 순환, 미도달 노드, 무분기 Game Over, 전체 조건부 선택지 경고, 빈 씬/빈 패널을 즉시 검출합니다. |

---

## 2. 패키지 경계 및 의존 방향

```text
@branchcut/core      (순수 TS + Zod, DOM/React 의존 0%)
       ▲
       ├── @branchcut/player   (React VN/컷신/4컷 패널 렌더러 · 웹 오디오 · 디버그 HUD · 플로우차트)
       │          ▲
       ├── @branchcut/exporter (멀티 프로젝트 관리 · 사전 빌드 Web Standalone 런타임 · Tree-Shaking CLI)
       │          ▲
       └── @branchcut/editor   (4탭·챕터 중심 React Flow 에디터 · ChapterBoard · Workspace API)

[개별 게임 프로젝트 projects/<id>/] ──▶ 순수 JSON + assets/ (에디터·프레임워크 코드 0%)
```

---

## 3. 마일스톤 및 v0.2+ 4탭·챕터 중심 UI 구현 현황

| 마일스톤 | 범위 | 현재 상태 |
| :--- | :--- | :---: |
| **M0: Foundation & Core** | 모노레포, JSON Schema 3종, `@branchcut/core`(상태머신·스테이지 리듀서·2단계 회귀·정수 히든 파라미터 `Math.trunc`·재시도 컷신·챕터 마이그레이션/자동 연결 `chapters.ts`·플로우차트 프로젝터·8대 검증기 16코드·Tree-Shaking), `conformance/` 적합성 픽스처, 공개 샘플 `samples/demo-escape` | 완료 |
| **M1: Web Player** | `@branchcut/player`(`BranchCutPlayer`, VN/Fullscreen CG/2×2 4컷 Panel Sequence, 5종 트랜지션, `StoryAudioEngine`+`synth:*`, `AssetPreloader`, 에디터 프리뷰용 `PARAMS (INT)` 디버그 HUD, Fog-of-War `FlowchartModal`) | 완료 |
| **M2: 4탭·챕터 중심 Editor** | `@branchcut/editor` 최상위 4탭(`1. 챕터 설정`+`챕터 디테일`, `2. 게임 구성`, `3. 등장 인물`, `4. 컷신 에셋`), 수동(보라 점선)/자동(에메랄드 실선) 챕터 연결, 외부 참조 읽기 전용 카드 및 `← <챕터명>에서 진입` 배지, `[본편 씬]`/`[↺ 재시도 씬]` 타임라인 편집, 참조 무결성 3단 방어, 한/영 UI 전환 | 완료 |
| **M3: Multi-Project & Clean Export** | `@branchcut/exporter` + `ProjectsModal`(생성·복사·전환) + `ExportModal`(8규칙 검증·Tree-Shaking·Stage 1 `Web Standalone` IIFE 빌드·ZIP 다운로드), 공개 매뉴얼(`docs/manual/`) | 완료 |
| **M4: Stage 2 Godot 4 Target** | `packages/exporter/src/targets/godot4.ts` 템플릿 조립 및 GDScript Conformance 100% 교차 검증 | 예정 |

---

## 4. v0.2 확정 데이터 모델 요약

- **챕터 구조 (`graph.json`):** `chapters[]`(`id`, `title`, `summary`, `color`, `position`), `chapterEdges[]`(`id`, `sourceChapterId`, `targetChapterId`, `label`), 각 노드의 `chapterId`
- **캐릭터·에셋 메타데이터 (`project.json`):** 캐릭터 `role`·`description`·`themeColor`·`framing`(16:9 무대 구도: `bust` 기본 / `full`)·`scale`·`offsetY`·`defaultExpression`·`expressions`, 배경·컷신 CG·오디오 `label`·`description`·`tags`·`kind`
- **정수 히든 파라미터 (`project.variables`):** `type: "int"`, `scope: "run"`, 연산 `add`/`sub`/`mul`(항상 `Math.trunc` 버림)/`set`, 정책 `always`/`once_per_run`, 회귀 시 `branchStack[].variablesSnapshot` 및 `MetaSave.branchSnapshots` 자동 복원
- **데자뷔 재시도 컷신 (`onRetryFromGameOver`):** `ending(game_over)` 우선 적용 → 없으면 복귀 `branch` 설정 적용 (`playMode: "once" | "always"`)
