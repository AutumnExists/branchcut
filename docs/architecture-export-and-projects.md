# BranchCut 아키텍처 문서: 멀티 프로젝트 관리 & 범용 클린 Export 파이프라인

> 대상 버전: BranchCut v0.2+ (새 4탭·챕터 중심 에디터 + Stage 1 Web Standalone 구현 완료 · Stage 2 Godot 4 Export 설계 포함)

---

## 1. 설계 철학 및 핵심 목표

BranchCut은 **단일 게임용 프로젝트가 아니라 다작(Multi-Game) 제작용 오픈소스 프레임워크**입니다.

1. **공개 프레임워크 vs 비공개 게임의 100% 물리적 분리**
   * 프레임워크 코드(`packages/core`, `packages/player`, `packages/exporter`, `packages/editor`)는 **MIT 공개 레포**로 유지합니다.
   * 실제 게임 프로젝트들은 `branchcut/projects/<game-id>/` 아래에 게임별 독립 폴더로 관리하고, **`/projects/`와 `/exports/`를 `.gitignore`에 등록**해 공개 저장소에 비공개 스토리·에셋이 단 1바이트도 유입되지 않도록 차단합니다.
   * 추후 독립 로컬 폴더 저장이나 외부 비공개 레포 이관 시에도 `projects/<game-id>/` 폴더 하나만 그대로 복사하거나 Git 초기화하면 100% 호환됩니다.
2. **게임 폴더의 완전한 순수성 (Zero Dev Clutter)**
   * 게임 폴더 안에는 `node_modules`, `src/`, `package.json`, `vite.config.ts`, 테스트 파일이 전혀 없습니다.
   * 오직 **엔진 중립 데이터(`project.json`, `graph.json`, `scenes/*.json`)와 미디어(`assets/`)**만 존재합니다.
3. **불필요한 파일 0% — 범용 클린 Export (Asset Tree-Shaking)**
   * Export 시 개발 플랫폼(`@branchcut/editor`), 테스트, 미사용 에셋, 고아 씬(Orphan Scene), 중복 JSON을 모두 제거하고 **실제 실행에 꼭 필요한 파일만 추출·패키징**합니다.
4. **2단계 멀티플랫폼 전략 (Web Prototype + Godot 4 Native)**
   * **Stage 1 (구현 완료):** `Web Standalone` — 초경량 단일 IIFE 런타임 + `story-data.js` + 필수 에셋만 포함합니다. 웹 호스팅(itch.io, GitHub Pages, Netlify 등)뿐 아니라 `index.html` 더블클릭(`file://`)에서도 즉시 실행되어 프로토타입·플레이테스트·웹 배포에 최적화되어 있습니다.
   * **Stage 2 (아키텍처 확정 · 예정):** `Godot 4 Project` — PC(Steam Win/Mac/Linux)·모바일(iOS/Android)·콘솔(W4 Games 경유 Switch/PS5/Xbox) 정식 출시용 네이티브 타깃.

---

## 2. 전체 디렉터리 구조

```text
branchcut/                                  # 공개 오픈소스 프레임워크 (MIT)
├── .gitignore                              # /projects/, /exports/ 자동 제외
├── .github/workflows/
│   └── deploy-manual.yml                   # docs/manual/ GitHub Pages 자동 배포
├── docs/
│   ├── manual/                             # 공개 매뉴얼, 안내영상, 스크린샷 14장, 완성 실습 예제
│   ├── architecture-export-and-projects.md # 본 아키텍처 문서
│   └── 01_architecture_review_and_plan.md  # 코어/에디터 아키텍처 리뷰 및 구현 기록
├── conformance/                            # 엔진 중립 상태머신 적합성 테스트 (Web·Godot 공용 기준)
├── samples/demo-escape/                    # 공개 프레임워크 내장 3분 샘플
├── packages/
│   ├── core/                               # JSON 스키마(v0.2) · 상태머신 · 챕터 마이그레이션/자동 연결 · 8대 검증기(16코드) · Asset Tree-Shaking
│   ├── player/                             # 웹 런타임 UI (VN · 컷신 · 2×2 4컷 패널 · 오디오 · 디버그 HUD · 플로우차트)
│   ├── exporter/                           # ★ 멀티 프로젝트 관리 + 범용 클린 Exporter (CLI & API)
│   │   ├── runtime-web/                    # 게임 비종속 스탠드얼론 웹 런타임 소스
│   │   ├── dist/web-runtime/               # 사전 빌드된 IIFE 런타임 (runtime.js, runtime.css)
│   │   └── src/
│   │       ├── projects.ts                 # projects/<id>/ CRUD & 경로 보안 검증
│   │       ├── targets/web.ts              # Stage 1: Web Standalone 클린 Exporter
│   │       ├── targets/godot4.ts           # Stage 2: Godot 4 타깃 플러그인 계약
│   │       └── cli.ts                      # `npm run export -- <game-id> --zip`
│   └── editor/                             # 4탭·챕터 중심 React Flow 에디터 + Workspace API
│       ├── workspacePlugin.ts              # Vite 로컬 Workspace API (`/__branchcut/...`)
│       └── src/
│           ├── App.tsx                     # 최상위 4탭 (챕터 설정 / 게임 구성 / 등장 인물 / 컷신 에셋) + 한/영 언어 전환
│           ├── ChapterBoard.tsx            # 1. 챕터 설정 보드 (수동 보라 점선 / 자동 에메랄드 실선 / 보드 요약)
│           └── components/
│               ├── Toolbar.tsx             # 프로젝트·저장·내보내기·노드 추가·정렬·검증·프리뷰 툴바
│               ├── StoryNode.tsx           # 챕터 배지·외부 읽기 전용 카드·진입 배지(`← <챕터>에서 진입`)
│               ├── Inspector.tsx           # 씬/재시도 씬 타임라인·파라미터 연산·조건 분기·Stage Snapshot
│               ├── AssetLibraryModal.tsx   # 3. 등장 인물 & 4. 컷신 에셋 임베디드 탭 + 파라미터 관리 모달
│               ├── ProjectsModal.tsx       # 멀티 프로젝트 전환 · 전체 복사 · 새 게임 생성
│               └── ExportModal.tsx         # 8규칙 검증 · Tree-Shaking 미리보기 · 타깃별 내보내기
│
├── projects/                               # (.gitignore) 비공개/작업용 게임 프로젝트 — 각 폴더 100% 독립
│   ├── midnight-elevator/                  # 예시 게임 프로젝트 (순수 게임 파일만)
│   │   ├── project.json
│   │   ├── graph.json
│   │   ├── scenes/*.json
│   │   └── assets/{bg,char,cg,audio}/...
│   └── <future-game-2>/                    # 게임 #2 (완전 독립)
│
└── exports/                                # (.gitignore) 최종 배포용 클린 빌드 산출물
    └── midnight-elevator/
        ├── web/                            # 순수 웹 배포판 폴더 (불필요 파일 0개)
        │   ├── index.html
        │   ├── runtime.js
        │   ├── runtime.css
        │   ├── story-data.js
        │   └── assets/{bg,char,cg,audio}/...
        └── midnight-elevator-web.zip       # itch.io / 공유용 압축 패키지
```

---

## 3. 독립 게임 폴더 표준 규격 (`projects/<game-id>/`)

모든 BranchCut 게임 프로젝트는 아래 4개 항목만으로 완결됩니다.

| 경로 | 필수 | 역할 |
| :--- | :---: | :--- |
| `project.json` | O | 프로젝트 ID·제목·로케일(`ko-KR`/`en-US`)·되감기 설정·에셋 레지스트리(캐릭터 `role`/`description`, 배경/CG/오디오 `description`)·정수 히든 파라미터 정의 |
| `graph.json` | O | 시작 노드 ID, 챕터 목록(`chapters`), 수동 기획 연결(`chapterEdges`), 및 각 노드의 `chapterId`가 지정된 전체 분기 그래프(`scene`, `branch`, `condition`, `ending`/`game_over`) |
| `scenes/*.json` | O | 각 노드와 재시도 컷신(`onRetryFromGameOver`)이 참조하는 비트 타임라인 파일 |
| `assets/**` | 선택 | 이미지(`bg/`, `char/`, `cg/`) 및 오디오(`audio/`) 실제 미디어 파일 |

> **기존 프로젝트 자동 마이그레이션:** 과거 `chapter` 문자열 태그만 사용하던 프로젝트도 `migrateBundle()` 내부의 `migrateChaptersIfNeeded()`가 챕터 카드와 `chapterId`를 자동 생성·배치하므로 수동 수정 없이 새 4탭 UI에서 즉시 열 수 있습니다.

### 폴더 ID 및 경로 보안 규칙
* 프로젝트 ID는 `/^[a-z0-9][a-z0-9_-]{0,63}$/`만 허용합니다.
* 모든 읽기·쓰기·복사·에셋 업로드·Export 경로는 `resolveSafeChildPath()`로 상위 디렉터리 탈출(`../`)을 원천 차단합니다.

---

## 4. 멀티 프로젝트 관리 흐름 (Editor + Workspace API)

에디터(`npm run dev` 또는 `npm run preview`)를 실행하면 `packages/editor/workspacePlugin.ts`가 로컬 Workspace API(`/__branchcut/...`)를 제공합니다.

| 엔드포인트 | 동작 |
| :--- | :--- |
| `GET /__branchcut/projects` | `projects/` 아래 모든 유효 게임 폴더 목록 + 등록된 Export 타깃 조회 |
| `POST /__branchcut/projects` | 새 게임 폴더 `projects/<id>/` 생성 (기본 스타터 그래프 + `assets/`) |
| `POST /__branchcut/projects/:id/copy` | 기존 프로젝트를 새 폴더 ID로 전체 복사 (`project.json`의 `id` 자동 갱신) |
| `GET /__branchcut/projects/:id` | `project.json` + `graph.json` + `scenes/*.json` + 에셋 크기 맵 로드 |
| `PUT /__branchcut/projects/:id` | 편집된 번들을 Git 친화적 2-space JSON으로 직접 저장 (삭제된 씬 파일 자동 정리) |
| `GET/PUT /__branchcut/projects/:id/assets/*` | `3. 등장 인물`·`4. 컷신 에셋` 탭에서 업로드한 이미지·오디오를 `projects/<id>/assets/`에 직접 저장·서빙 |
| `POST /__branchcut/projects/:id/export` | 최신 번들 저장 → 8대 정적 검증 → Tree-Shaking → `exports/<id>/<target>/` 및 `.zip` 생성 |
| `GET /__branchcut/exports/:id/:filename` | 생성된 배포용 `.zip` 다운로드 |

> **외부 로컬 폴더 이관 호환성:** 에디터 상단의 **[외부 폴더]**(Chromium File System Access API)와 **[불러오기] / [ZIP] / [JSON]** 포터블 백업도 그대로 유지되므로, 프로젝트를 `projects/` 밖으로 옮기거나 별도 Git 레포로 분리해도 즉시 이어서 편집할 수 있습니다.

---

## 5. 범용 클린 Export 파이프라인 (`@branchcut/exporter`)

### 5.1 공통 3단계 처리 (모든 타깃 공통)
1. **8대 정적 무결성 검증 (`validateBundle` · 16종 코드)**
   * 시작 노드 누락, 중복 ID/엔딩 코드, 막다른 길, 깨진 노드/씬/에셋/파라미터 참조, Auto-only(`scene`/`condition`) 무한 루프 등 Error가 1건이라도 있으면 Export를 차단합니다.
2. **필수 파일 추출 — Asset Tree-Shaking (`analyzeRequiredAssets` / `pruneBundleForExport`)**
   * `graph.nodes`의 `sceneRef`, `branch.stageSnapshot`, `branch.onRetryFromGameOver`, `ending.onRetryFromGameOver`에서 실제 도달 가능한 씬만 수집합니다(**고아 씬 제외**).
   * 사용된 씬의 모든 비트(`vn`, `cutscene`, `audio`)를 스캔해 실제로 참조된 배경·캐릭터 표정(캐릭터 기본 폴백 표정 자동 보존)·CG·오디오 파일 경로만 추출합니다(**미사용 등록 에셋 + 디스크 잉여 파일 100% 제외**).
   * `project.assets` 메타데이터도 사용된 항목만 남긴 `prunedBundle`을 생성합니다.
3. **타깃 플러그인 실행 (`ExportTargetId`: `"web"` | `"godot4"`)**
   * 기존 출력 디렉터리를 완전히 비운 뒤(`rmSync` → `mkdirSync`) 이번 빌드의 필수 파일만 기록해 과거 잔여 파일이 남지 않도록 보장합니다.

### 5.2 Stage 1 — `Web Standalone` 타깃 (구현 완료)

* **사전 빌드 공용 런타임:** `@branchcut/exporter` 빌드 시 `runtime-web/`(React + `@branchcut/core` + `@branchcut/player` + 범용 타이틀·엔딩 도감 껍데기, **에디터 코드 0%**)를 **IIFE 단일 번들(`runtime.js` + `runtime.css`)**로 1회 컴파일해 둡니다.
* **초고속 게임별 조립(< 200ms):** 어떤 게임을 내보내든 번들러를 다시 돌릴 필요 없이 아래 파일만 복사·생성합니다.
  ```text
  exports/<game-id>/web/
  ├── index.html          # 게임 제목 반영 + 상대 경로(./runtime.css, ./story-data.js, ./runtime.js)
  ├── runtime.js          # 공용 BranchCut IIFE 플레이어 런타임 (에디터 0%)
  ├── runtime.css         # 공용 플레이어/타이틀 스타일
  ├── story-data.js       # prunedBundle을 window.__BRANCHCUT_BUNDLE__로 직렬화
  └── assets/...          # Tree-Shaking을 통과한 필수 이미지·오디오만
  ```
* **IIFE + `story-data.js` 방식을 택한 이유:**
  * itch.io·Netlify·GitHub Pages 등 어떤 하위 경로 정적 호스트에서도 설정 없이 즉시 실행됩니다.
  * 브라우저에서 `index.html`을 직접 더블클릭(`file://`)해도 ES Module CORS 차단 없이 바로 플레이할 수 있습니다.
  * 수십~수백 개의 `scenes/*.json`이 산재하지 않고 단일 데이터 번들로 깔끔하게 패키징됩니다.

#### 실행 방법 (에디터 UI & CLI)
```bash
# 1) 워크스페이스 내 프로젝트 목록 및 Export 타깃 확인
npm run export -- --list

# 2) 특정 게임 클린 웹 배포판 + ZIP 생성
npm run export -- midnight-elevator --zip

# 3) 출력 경로 직접 지정
npm run export -- midnight-elevator --target web --out ./exports/midnight-elevator/web --zip
```
또는 `npm run dev`로 에디터를 연 뒤 상단 **[게임 내보내기]** 버튼 → **[WEB 클린 빌드 생성]** → **[배포용 ZIP 다운로드]**를 클릭합니다.

---

## 6. Stage 2 설계 청사진 — `Godot 4` 네이티브 Export 타깃

### 6.1 엔진 선정 근거 요약 (Godot 4 vs 대안 플랫폼)
* **Godot 4 (채택 — 정식 멀티플랫폼 타깃):**
  * MIT 라이선스, 네이티브 UI(`Control`, `RichTextLabel`), 동적 한글 HarfBuzz 셰이핑, 게임패드 포커스, 네이티브 `Steam Overlay`(`GodotSteam`), PC/iOS/Android 공식 무료 Export, 상용 콘솔(Switch/PS5/Xbox) W4 Games 검증 경로 보유.
  * 모든 프로젝트 설정(`project.godot`, `export_presets.cfg`, `.tscn`, `.gd`)이 **순수 텍스트 파일**이라 BranchCut이 Godot 없이도 정식 프로젝트를 100% 자동 조립 가능.
  * 웹 배포는 경량 Stage 1 `Web Standalone`, PC·모바일·콘솔 정식 출시는 Stage 2 `Godot 4` 투트랙 전략을 채택.
* **LÖVE / Defold / Tauri·Electron:** UI 위젯 공수, 한글 동적 폰트, Steam Overlay 및 콘솔 스토어 출시 제약으로 인해 정식 멀티플랫폼 타깃에서는 Godot 4를 우선 채택.

### 6.2 Stage 2 `targets/godot4.ts` 조립 구조 (구현 예정 명세)

```text
exports/<game-id>/godot4/
├── project.godot            # 자동 생성: config/name, 1280×720 stretch=canvas_items, 메인 씬, 아이콘
├── export_presets.cfg       # 자동 생성: Win/Mac/Linux/Android/iOS 프리셋 + include_filter="*.json"
├── icon.svg                 # 게임 아이콘
├── runtime/                 # BranchCut 공용 GDScript 런타임 (전 게임 재사용)
│   ├── branchcut_engine.gd  # @branchcut/core와 동일 스펙 (int Math.trunc, 데자뷔, 세이브 user://saves/)
│   ├── main.tscn / main.gd  # 타이틀 · 엔딩 도감 · VN · 컷신 · 2×2 4컷 패널 · 오디오 · 플로우차트
│   └── test_conformance.gd  # conformance/*.json 자동 실행기 (Web ↔ Godot 100% 동작 일치 검증)
├── fonts/                   # 한글 폰트 (Noto Sans KR 등)
└── story/                   # Tree-Shaking된 필수 JSON + 필수 에셋만 복사
    ├── project.json
    ├── graph.json
    ├── scenes/*.json
    └── assets/...
```

### 6.3 Stage 2 최종 실행파일 출력 2가지 모드
1. **모드 A (Godot 에디터에서 Export — 기본):** Godot 4에서 `exports/<game-id>/godot4/project.godot`를 열고 `[Project] → [Export]` 실행.
2. **모드 B (CLI 헤드리스 빌드 — 고급):**
   ```bash
   godot --headless --path exports/<game-id>/godot4 --import
   godot --headless --path exports/<game-id>/godot4 --export-release "Windows Desktop" exports/<game-id>/win/<game-id>.exe
   ```

### 6.4 Stage 2 사전 차단 항목
* **`include_filter="*.json"` 자동 삽입:** Godot `.pck` 패킹 시 `.json` 파일이 누락되는 문제를 `export_presets.cfg` 생성 단계에서 원천 차단.
* **Conformance 100% 교차 검증:** `conformance/v0.1-basic-flow.conformance.json`과 `conformance/v0.2-params-and-loops.conformance.json`을 웹 런타임과 Godot 런타임 양쪽에서 동일 실행해 로직 패리티를 유지.

---

## 7. 검증 체크리스트

```bash
# 1. 전체 워크스페이스 빌드 (core → player → exporter + web-runtime → editor)
npm run build

# 2. 전체 TypeScript 타입 체크 (0 errors)
npm run typecheck

# 3. 전체 자동 테스트 (core + player + exporter + editor)
npm test

# 4. 게임 프로젝트 CLI Export 및 산출물 확인
npm run export -- --list
npm run export -- <game-id> --zip

# 5. 공개 레포 오염 여부 확인 (projects/, exports/ 0건 노출)
git status --short
```
