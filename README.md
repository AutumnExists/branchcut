# BranchCut v0.2 — 그래픽 노블·분기 스토리 오픈소스 프레임워크

> **라이선스:** MIT · **스키마:** `0.2.0`  
> **엔진 중립 JSON 데이터 계약** + **순수 상태머신 코어** + **VN/컷신 하이브리드 플레이어** + **4탭·챕터 중심 순서도 에디터** + **범용 클린 Export 파이프라인**

---

## 핵심 아키텍처 & 새 4탭·챕터 중심 워크플로

1. **4탭·챕터 중심 에디터 (`@branchcut/editor`)**
   - **`1. 챕터 설정` (+ `챕터 디테일` 드릴다운):** 챕터 박스(제목·요약·강조색·노드/선택지/엔딩 카운트)를 배치하고 **수동 연결(보라 점선 · 기획 흐름)**과 **자동 연결(에메랄드 실선 · 실제 노드 연결 수)**을 좌→우 핸들로 분리 표시합니다. 챕터를 더블클릭하거나 `[디테일 열기]`를 누르면 **챕터 디테일**로 진입해 소속 노드만 집중 편집하며, 외부 챕터로 나가는 참조는 **읽기 전용 카드(출력 엣지 숨김, 더블클릭 시 해당 챕터 이동)**로, 들어오는 외부 참조는 노드 상단 **`← <챕터명>에서 진입`** 배지로 표시합니다.
   - **`2. 게임 구성`:** 전체 챕터 통합 순서도에서 노드 챕터 배지, 4종 노드(`scene`, `branch`, `condition`, `ending`/`game_over`), 씬 타임라인 4종 비트(`vn`, `cutscene` 풀스크린 CG / 2×2 4컷 `panel_sequence`, `audio`, `wait`), 재시도 컷신(`[본편 씬]`/`[↺ 재시도 씬]` 직접 편집), 정수 히든 파라미터, 8대 정적 검증기(16종 코드), 자동 정렬, `[처음부터]`/`[선택 노드부터]` 실시간 프리뷰(디버그 HUD 포함)를 한 화면에서 다룹니다.
   - **`3. 등장 인물`:** 캐릭터 표시 이름·역할(`role`)·설명/설정 메모(`description`)·이름표 색상·크기/높이 보정 7:10 미니 스테이지·표정 슬롯(`default` 필수 + 프리셋 5종 + 커스텀, 파일명 기반 일괄 드래그 매핑)과 참조 무결성 3단 방어(사용처 점프·ID 일괄 치환·안전 삭제)를 제공합니다.
   - **`4. 컷신 에셋`:** `전체 · 배경 · 컷신 CG · 오디오` 통합 필터, 태그/검색/미사용 필터, 오디오 미리듣기(`synth:*` 포함), 용도/연출 메모(`description`), 참조 무결성 3단 방어를 최상위 탭에서 바로 조작합니다.
   - **한/영 UI 언어 전환 & 무손실 챕터 마이그레이션:** 상단 언어 선택기(`한국어`/`English`)를 지원하며, 기존 `chapter` 태그만 있는 프로젝트도 `migrateChaptersIfNeeded()`로 챕터 구조로 자동 업그레이드됩니다.
2. **Single Source of Truth:** 에디터에서 설계한 `graph.json` 순서도가 곧 첫 엔딩 이후 플레이어에게 해금되는 **인게임 분기 지도(Flowchart UI, `???` 미탐색 마스킹)**가 됩니다.
3. **공개 프레임워크 ↔ 비공개 게임 100% 물리적 분리:** 오픈소스 레포는 엔진·에디터·범용 Exporter·공개 샘플·공개 매뉴얼만 추적합니다. 실제 게임 프로젝트는 `projects/<game-id>/` 아래 독립 폴더로 관리되며, **`/projects/`와 `/exports/`는 `.gitignore`로 자동 제외**됩니다.
4. **범용 클린 Export (`@branchcut/exporter`):** 8대 정적 검증(16종 코드) + **Asset Tree-Shaking(미사용 에셋·고아 씬 자동 제거)**을 거쳐 실행에 꼭 필요한 파일만 배포판으로 조립합니다.
   - **Stage 1 (구현 완료):** `Web Standalone` (`index.html`, `runtime.js`, `runtime.css`, `story-data.js`, 필수 `assets/`만 — itch.io·정적 웹 호스팅·`file://` 더블클릭 즉시 실행).
   - **Stage 2 (예정):** `Godot 4 Project` (PC/Steam · 모바일 · 콘솔 정식 출시용 네이티브 타깃).

---

## 공개 매뉴얼 · 안내영상 · 완성 실습 예제

BranchCut을 처음부터 끝까지 따라 할 수 있는 공식 공개 매뉴얼 패키지(`docs/manual/`)를 제공합니다.

- **[공식 완전판 매뉴얼 (Markdown — GitHub 바로 읽기)](docs/manual/MANUAL.md)** — 새 4탭 UI 기준 14장 실제 스크린샷, Mermaid 흐름도, 15분 따라하기, 8대 검증기(16코드) 해결표, CLI/단축키 치트시트
- **[올인원 인터랙티브 매뉴얼 (`docs/manual/index.html`)](docs/manual/index.html)** — 다크/라이트 모드, 클릭형 UI 핫스팟 핀, 내장 6챕터 모션 투어, 미니 플레이어 시뮬레이터, 정수 파라미터 조건식 실험실 포함 (GitHub Pages 자동 배포 및 로컬 `file://` 오프라인 실행 100% 호환)
- **[실제 앱 조작 녹화 안내영상 (`branchcut-guide-video.webm`)](docs/manual/branchcut-guide-video.webm)** — 새 4탭 워크플로 전체 시연 영상 (인터랙티브 매뉴얼 페이지에서 바로 재생 가능)
- **[완성 실습 예제 《자정의 엘리베이터》 (`docs/manual/example-project/`)](docs/manual/example-project/)** — 새 4탭 스키마(3챕터·수동/자동 챕터 연결·9노드·4종 노드·4컷 패널·데자뷔 재시도 컷신·정수 파라미터 2종·자체 SVG 11종) 100% 준수, `validateBundle()` 오류 0·경고 0 검증 완료
- **[매뉴얼 디렉터리 진입 안내](docs/manual/README.md)**

> **로컬에서 인터랙티브 매뉴얼 열기:** `docs/manual/index.html` 파일을 브라우저로 직접 열거나(`file://`), `npx serve docs/manual` 등으로 정적 서버를 띄워 확인하세요.

---

## 빠른 시작

```bash
npm install
npm run build   # core -> player -> exporter(+web-runtime) -> editor 전체 빌드
npm test        # core + player + exporter + editor 자동 테스트
npm run dev     # 웹 순서도 에디터 실행 (projects/ 아래 게임 자동 로드 및 관리)
```

## 범용 게임 내보내기 (CLI & 에디터)

```bash
# 1. projects/ 아래 게임 목록 및 Export 타깃 확인
npm run export -- --list

# 2. 특정 게임의 클린 웹 배포판 + ZIP 생성 (exports/<game-id>/web/)
npm run export -- <game-id> --zip
```

에디터(`npm run dev`) 상단의 **[프로젝트]** 버튼으로 여러 게임을 생성·복사·전환하고, **[게임 내보내기]** 버튼으로 클릭 한 번에 클린 배포판과 `.zip`을 생성할 수 있습니다.

---

## 모노레포 구조

```text
branchcut/
├── packages/
│   ├── core/       # @branchcut/core     — 스키마(v0.2), 상태머신, 챕터 마이그레이션/자동 연결, 히든 파라미터, 데자뷔, 8대 검증기(16코드), Tree-Shaking
│   ├── player/     # @branchcut/player   — React VN/컷신/2×2 4컷 패널 렌더러, 웹 오디오(synth:* 포함), 디버그 HUD, 인게임 분기 지도
│   ├── exporter/   # @branchcut/exporter — 멀티 프로젝트 관리, 사전 빌드 웹 런타임(IIFE), 범용 클린 Exporter + CLI
│   └── editor/     # @branchcut/editor   — 4탭·챕터 중심 React Flow 에디터, ChapterBoard, Workspace API, Projects/Export 모달
├── conformance/    # 엔진 중립 JSON 적합성 테스트 (Web ↔ 향후 Godot 4 런타임 100% 일치 기준)
├── samples/
│   └── demo-escape/ # 3분짜리 내장 공개 샘플 (03:17 — 3층 비상등)
├── projects/       # (.gitignore) 각 게임의 독립 폴더 (project.json, graph.json, scenes/, assets/)
├── exports/        # (.gitignore) 생성된 클린 배포 산출물
├── .github/workflows/
│   └── deploy-manual.yml # docs/manual/ GitHub Pages 자동 배포 워크플로
└── docs/
    ├── manual/     # 공개 매뉴얼 (index.html, MANUAL.md, 안내영상, 스크린샷 14장, 완성 예제)
    ├── architecture-export-and-projects.md
    └── 01_architecture_review_and_plan.md
```

## 문서

- [공개 매뉴얼 (Markdown 완전판)](docs/manual/MANUAL.md)
- [공개 매뉴얼 진입 안내 & GitHub Pages 가이드](docs/manual/README.md)
- [아키텍처 문서: 멀티 프로젝트 관리 & 범용 클린 Export 파이프라인 (Web + Stage 2 Godot 4)](docs/architecture-export-and-projects.md)
- [아키텍처 리뷰 및 코어·에디터 구현 기록](docs/01_architecture_review_and_plan.md)
