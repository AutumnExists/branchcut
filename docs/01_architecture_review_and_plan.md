# BranchCut v0.1 — 기술 리뷰, 아키텍처 보강 및 구현 계획

> **작성:** Game Programmer (Senior Game Programmer / Tools Architect 관점)  
> **기준 문서:** `01_framework_v0.1_spec.md` (Game Creative Director)  
> **작성일:** 2026-11-27

---

## 1. 설계서(`01_framework_v0.1_spec.md`) 크리티컬 리뷰 및 8대 기술 보강

원 설계서의 핵심 철학(Single Source of Truth, Macro/Micro 2계층 분리, `branch` 독립 노드, Option C 엔진 중립성, Simplicity First)은 실전 멀티엔딩 게임 제작 관점에서 매우 탄탄합니다. 다만 실제 다작 상용 게임과 향후 Godot 4 포팅을 견디려면 **v0.1 착수 시점에 반드시 구조적으로 보강해야 할 8가지 기술 리스크**가 존재합니다.

| # | 원 설계서의 잠재 리스크 | v0.1 기술 보강안 (즉시 반영) |
| :-: | :--- | :--- |
| **1** | **`stageSnapshot` 수동 관리 시 드리프트 버그**<br>분기점이 80개 이상 늘어나면 앞 씬의 배경·표정·BGM을 바꿀 때마다 `branch.stageSnapshot`을 수동 동기화하다 반드시 불일치(회귀 시 표정/음악 튐) 발생 | **하이브리드 자동 상속 + 명시 오버라이드:** 런타임이 `reduceStage(stage, beat)`로 실시간 `StageState`를 추적하고 `branch` 진입 시 `merge(liveStage, branch.stageSnapshot)`를 자동 캡처. 인게임 분기 지도 직접 점프 시에는 `resolveStaticStageAtNode()`가 선행 경로를 역추적해 자동 복원. 저작자는 예외 상황에만 오버라이드 명시. |
| **2** | **`panel_sequence` 진행 상태가 UI 로컬 상태에 갇힐 위험**<br>`RunSession`에 `currentBeatIndex`만 있으면 만화 패널 2~3장 순차 점등이 React `useState`에 종속되어 저장/스킵/Godot 4 포팅 시 동작 불일치 | **`currentSubStepIndex` 코어 승격:** `RunSession`에 `currentSubStepIndex`를 포함해 `panel_sequence`의 패널별 진행도 `ADVANCE` 명령 1회당 1스텝씩 코어가 결정론적으로 제어. |
| **3** | **Godot 4 1:1 포팅 시 상태머신 드리프트 위험**<br>코어 내부에 `setTimeout`/`localStorage`/오디오 호출이 섞이면 타 언어 이식 시 미묘한 버그 발생 | **순수 Command → (NextState, Events[]) 아키텍처 + JSON 적합성 테스트(`conformance/`):** 코어는 100% 동기 순수 함수 `step(bundle, state, command)`로 설계하고, 오디오·대기(`WAIT_REQUESTED`)·저장(`META_SAVE_REQUIRED`)은 이벤트로 방출. `conformance/*.json` 픽스처를 현재는 Vitest가, 향후 v0.4에서는 Godot 4가 동일 실행하여 100% 패리티 증명. |
| **4** | **타임루프 순환(Cycle) 및 `branchStack` 오염**<br>타임루프 게임은 의도적 순환 간선이 생기는데, 단순 push만 하면 스택 무한 증가; 반면 `scene`끼리만 순환하면 영구 소프트락 | **분기 재진입 스택 정규화 + 검증기 분리:** 동일 `branch` 재진입 시 스택 중복 프레임을 정리해 회귀 무결성 유지. 정적 검증기는 **`scene`-only 순환은 Error(소프트락 차단)**, `branch` 경유 순환은 허용(안전)으로 구분. |
| **5** | **스키마 버전 마이그레이션 및 비공개 게임 소비 경계 미정**<br>v0.2(`timer`, `variables`, `onRetryFromGameOver`) 추가 시 기존 JSON 파손 위험 + 씬 파일 버전 누락 | **Day-1 마이그레이션 파이프라인 + JSON Schema Draft 2020-12 출력:** `migrateBundle()` 엔트리포인트와 공식 `.schema.json` 3종을 제공(VSCode·Godot 검증 호환). `@branchcut/player`는 `bundle` + `resolveAssetUrl` + `storage` 주입형 컴포넌트로 설계해 비공개 게임 레포와 100% 격리. |
| **6** | **브라우저 오디오 자동재생 차단·코덱(OGG/Safari)·이미지 깜빡임**<br>Safari/iOS는 `.ogg` 미지원, 브라우저 정책상 첫 제스처 전 오디오 차단, 컷신 전환 시 로딩 지연 발생 | **방어적 `StoryAudioEngine` + Lookahead `AssetPreloader` + 플레이스홀더 폴백:** 오디오 에셋은 단일 경로 또는 포맷 폴백 배열 지원, 첫 사용자 입력 시 자동 unlock + 대기 중 BGM 재생. 현재 씬 + 다음 도달 가능 노드의 이미지를 선행 프리로드. 미제작 에셋은 깨진 이미지 대신 스타일링된 프로토타입 카드로 자동 대체(회색박스 저작 속도 극대화). |
| **7** | **에디터 작업 손실 및 Git 협업 충돌**<br>단일 JSON 저장은 씬 편집 시 Git 머지 충돌 유발, 브라우저 새로고침 시 Undo/임시저장 없으면 작업 유실 | **Git 친화 로컬 폴더 직접 I/O + Undo/Redo + 자동 임시저장:** Chromium File System Access API로 `project.json`/`graph.json`/`scenes/*.json`을 정렬된 2-space JSON으로 폴더에 직접 읽고 씀 + 모든 브라우저용 `.branchcut.json` 번들 내보내기/불러오기 병행. 50단계 Undo/Redo 스택 + `localStorage` 자동 백업. |
| **8** | **정적 검증기 사각지대 (5종 → 8종 확장)**<br>중복 `endingCode`/`choice.id`, 잘못된 캐릭터 표정 키, 빈 패널 시퀀스는 플레이 중후반에야 발견되는 치명적 버그 | **8대 정적 검증기:** 기존 5종 + (6) `scene`-only 무한 루프 Error, (7) 중복 `node.id` / `choice.id` / `endingCode` Error, (8) 빈 씬·빈 패널·미등록 캐릭터/표정 Warning/Error 추가. |

---

## 2. 패키지 경계 및 의존 방향

```text
@branchcut/core   (순수 TS + Zod, DOM/React 의존 0%)
       ▲
       ├── @branchcut/player (React 렌더러 + 오디오 + 프리로더 + 인게임 플로우차트 UI)
       │          ▲
       └── @branchcut/editor (Vite + React Flow 순서도 에디터 + 타임라인 인스펙터 + 내장 프리뷰)

[비공개 상용 게임 레포] ──▶ @branchcut/core + @branchcut/player 만 소비 (에디터·샘플 미포함)
```

---

## 3. 마일스톤 및 검증 기준

| 마일스톤 | 범위 | 검증 기준 (Definition of Done) |
| :--- | :--- | :--- |
| **M0: Foundation & Core** | 모노레포, JSON Schema 3종, `@branchcut/core` (상태머신·스테이지 리듀서·2단계 회귀·플로우차트 프로젝터·8대 검증기·마이그레이션·스토리지 어댑터), JSON 적합성 픽스처, 3분 공개 샘플 `samples/demo-escape` | `npm run test:core` 100% 통과, `typecheck` 에러 0건, 샘플 그래프 검증 에러 0건 |
| **M1: Web Player** | `@branchcut/player` (`BranchCutPlayer`, VN/Fullscreen CG/Panel Sequence, 5종 트랜지션, `StoryAudioEngine`, `AssetPreloader`, Fog-of-War `FlowchartModal`) | React 플레이어 통합 테스트 통과 (선택 → 함정 `game_over` → 직전 분기 회귀 → 엔딩 달성 → 플로우차트 해금 및 점프), 빌드 에러 0건 |
| **M2: Web Flowchart Editor** | `@branchcut/editor` (React Flow 커스텀 노드·동적 선택지 핸들·Dagre 자동 정렬, 씬 타임라인/분기 인스펙터, Undo/Redo, 실시간 검증 패널, 처음/선택 노드 즉시 프리뷰, 폴더 & 번들 I/O) | 전체 모노레포 `npm run build` / `npm test` 통과 + 로컬 서버 기동 후 실제 브라우저에서 에디터·프리뷰·회귀·플로우차트 렌더링 육안 검증 |

---

## 4. 추후 v0.2+ 확장 슬롯(Seam) 사전 확보 현황

v0.1 타입과 저장 구조에 이미 다음 확장 지점이 Non-breaking으로 예약되어 있습니다:
- `project.variables: Record<string, unknown>` (v0.2 히든 파라미터)
- `branchStack[].variablesSnapshot` (v0.2 조건 분기 회귀 시 변수 복원)
- `MetaSave.gameOverCount` 및 `SaveStorageAdapter.commitMetaAtomic()` (v0.2 재시도 전용 컷신 및 재시도 횟수 제한·꼼수 방지)
- `migrateBundle(raw)` 버전 스위처 (v0.1.0 → v0.2.0 무손실 업그레이드)
