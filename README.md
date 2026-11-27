# BranchCut v0.1 — 그래픽 노블·분기 스토리 오픈소스 프레임워크

> **가제:** `BranchCut` (정식 명칭 추후 확정) · **라이선스:** MIT  
> **엔진 중립 JSON 데이터 계약** + **순수 상태머신 코어** + **VN/컷신 하이브리드 웹 플레이어** + **웹 순서도 에디터**

## 왜 BranchCut인가?

1. **Single Source of Truth:** 에디터에서 그린 `graph.json` 순서도가 곧 첫 엔딩 이후 플레이어에게 열리는 **인게임 분기 지도(Flowchart UI)**가 됩니다.
2. **Macro / Micro 2계층 분리:** 순서도(`graph.json`)는 `scene` · `branch` · `ending` 흐름만 관리하고, 대사·표정·만화 패널 컷신은 각 씬 파일(`scenes/*.json`)로 분리합니다.
3. **엔진 중립 코어 (Option C):** `@branchcut/core`는 DOM/React 의존성 0%의 순수 결정론적 Command/Event 상태머신이며, JSON 적합성 테스트(`conformance/`)를 통해 향후 Godot 4·Unity 네이티브 런타임으로 1:1 이식할 수 있습니다.
4. **공개 툴 ↔ 비공개 게임 100% 분리:** 오픈소스 레포에는 엔진/에디터/3분짜리 공개 샘플만 포함되며, 상용 게임은 `@branchcut/core` + `@branchcut/player` 패키지만 소비하여 비공개 레포에서 독립 빌드합니다.

## 빠른 시작

```bash
npm install
npm test        # 코어 상태머신 · 검증기 · JSON 적합성 테스트 + 플레이어 테스트
npm run dev     # 웹 순서도 에디터 + 내장 플레이어 실행 (기본 샘플 demo-escape 자동 로드)
npm run build   # @branchcut/core -> @branchcut/player -> @branchcut/editor 전체 빌드
```

## 모노레포 구조

```text
branchcut/
├── packages/
│   ├── core/       # @branchcut/core   — Zod 스키마, JSON Schema, 순수 상태머신, 회귀, 8대 정적 검증기
│   ├── player/     # @branchcut/player — React VN/컷신 렌더러, 웹 오디오, 프리로더, 인게임 분기 지도
│   └── editor/     # @branchcut/editor — React Flow 순서도 에디터, 타임라인 인스펙터, Undo/Redo, 폴더 I/O
├── conformance/    # 엔진 중립 JSON 적합성 테스트 픽스처 (향후 Godot 4 런타임 동일 검증용)
├── samples/
│   └── demo-escape/ # 3분짜리 공개 샘플 (재난 건물 탈출 타임루프)
└── docs/
    └── 01_architecture_review_and_plan.md
```

## 비공개 게임 레포에서 소비하는 방법

비공개 게임 레포는 오픈소스 코드를 복사하지 않고 패키지로 참조합니다:

```tsx
import { BranchCutPlayer } from "@branchcut/player";
import "@branchcut/player/styles.css";

// 비공개 게임 레포의 story/ 폴더에서 project.json, graph.json, scenes/*.json 로드
<BranchCutPlayer
  bundle={myPrivateStoryBundle}
  resolveAssetUrl={(relativePath) => `/story/${relativePath}`}
/>
```

## 문서

- [아키텍처 리뷰 및 v0.1 구현 계획](docs/01_architecture_review_and_plan.md)
