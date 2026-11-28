# BranchCut v0.2 — 그래픽 노블·분기 스토리 오픈소스 프레임워크

> **가제:** `BranchCut` (정식 명칭 추후 확정) · **라이선스:** MIT  
> **엔진 중립 JSON 데이터 계약** + **순수 상태머신 코어** + **VN/컷신 하이브리드 플레이어** + **멀티 프로젝트 순서도 에디터** + **범용 클린 Export 파이프라인**

## 핵심 아키텍처

1. **Single Source of Truth:** 에디터에서 그린 `graph.json` 순서도가 곧 첫 엔딩 이후 플레이어에게 열리는 **인게임 분기 지도(Flowchart UI)**가 됩니다.
2. **공개 프레임워크 ↔ 비공개 게임 100% 분리:** 오픈소스 레포는 엔진/에디터/범용 Exporter/3분 공개 샘플만 추적합니다. 실제 게임 프로젝트들은 `projects/<game-id>/` 아래에 독립 폴더로 관리되며, **`/projects/`와 `/exports/`는 `.gitignore`로 완전히 제외**됩니다.
3. **범용 클린 Export (`@branchcut/exporter`):** 8규칙 검증 + **Asset Tree-Shaking(미사용 에셋·고아 씬 자동 제거)**을 거쳐, 개발 파일·에디터·중복 JSON 없이 **실행에 꼭 필요한 파일만** 배포판으로 생성합니다.
   * **Stage 1 (구현 완료):** `Web Standalone` (`index.html`, `runtime.js`, `runtime.css`, `story-data.js`, 필수 `assets/`만 — itch.io·웹 호스팅·`file://` 더블클릭 모두 즉시 실행).
   * **Stage 2 (예정):** `Godot 4 Project` (PC/Steam · 모바일 · 콘솔 정식 출시용 네이티브 타깃).

## 빠른 시작

```bash
npm install
npm run build   # core -> player -> exporter(+web-runtime) -> editor 전체 빌드
npm test        # core + player + exporter 자동 검증
npm run dev     # 웹 순서도 에디터 실행 (projects/ 아래 게임 자동 로드 및 관리)
```

## 범용 게임 내보내기 (CLI & 에디터)

```bash
# 1. projects/ 아래 게임 목록 및 Export 타깃 확인
npm run export -- --list

# 2. 특정 게임의 클린 웹 배포판 + ZIP 생성 (exports/<game-id>/web/)
npm run export -- <game-id> --zip
```

에디터(`npm run dev`) 상단의 **[프로젝트]** 버튼으로 여러 게임을 전환·생성하고, **[게임 내보내기]** 버튼으로 클릭 한 번에 클린 배포판과 `.zip`을 생성할 수 있습니다.

## 모노레포 구조

```text
branchcut/
├── packages/
│   ├── core/       # @branchcut/core     — 스키마, 상태머신, 히든 파라미터, 데자뷔, 8규칙 검증, Tree-Shaking
│   ├── player/     # @branchcut/player   — React VN/컷신/4컷 패널 렌더러, 웹 오디오, 인게임 분기 지도
│   ├── exporter/   # @branchcut/exporter — 멀티 프로젝트 관리, 사전 빌드 웹 런타임, 범용 클린 Exporter + CLI
│   └── editor/     # @branchcut/editor   — React Flow 에디터, Workspace API, 통합 에셋 라이브러리, Export 모달
├── conformance/    # 엔진 중립 JSON 적합성 테스트 (Web ↔ 향후 Godot 4 런타임 100% 일치 기준)
├── samples/
│   └── demo-escape/ # 3분짜리 공개 샘플
├── projects/       # (.gitignore) 각 게임의 독립 폴더 (project.json, graph.json, scenes/, assets/만)
├── exports/        # (.gitignore) 생성된 클린 배포 산출물
└── docs/
    ├── 01_architecture_review_and_plan.md
    └── architecture-export-and-projects.md
```

## 문서

- [아키텍처 문서: 멀티 프로젝트 관리 & 범용 클린 Export 파이프라인 (Web + Stage 2 Godot 4)](docs/architecture-export-and-projects.md)
- [초기 아키텍처 리뷰 및 v0.1 구현 계획](docs/01_architecture_review_and_plan.md)
