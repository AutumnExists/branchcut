# BranchCut 공식 공개 매뉴얼 패키지 (`docs/manual/`)

BranchCut v0.2의 **새 4탭·챕터 중심 UI**(`1. 챕터 설정` + `챕터 디테일` / `2. 게임 구성` / `3. 등장 인물` / `4. 컷신 에셋`)를 기준으로 작성된 공식 공개 매뉴얼, 실제 녹화 안내영상, 14장 고해상도 스크린샷, 완성 실습 예제 패키지입니다.

## 구성 파일

| 경로 | 설명 |
| :--- | :--- |
| [`MANUAL.md`](./MANUAL.md) | GitHub 저장소 웹 뷰어에서 바로 읽는 완전판 Markdown 매뉴얼 (14장 스크린샷, Mermaid 다이어그램, 15분 따라하기, 8대 검증기 16코드 해결표, CLI/단축키 치트시트) |
| [`index.html`](./index.html) | 올인원 인터랙티브 웹 매뉴얼 (실제 녹화 영상, 6챕터 모션 투어, 클릭형 UI 핫스팟 핀 + 라이트박스, 미니 플레이어 시뮬레이터, 정수 파라미터 실험실, 다크/라이트 모드, 오프라인 `file://` 및 GitHub Pages 100% 호환) |
| [`branchcut-guide-video.webm`](./branchcut-guide-video.webm) | 새 4탭 UI 전체 워크플로 실제 조작 녹화 안내영상 (1280×720, 한국어 자막 및 챕터 배너 포함) |
| [`screenshots/`](./screenshots/) | 새 4탭 에디터·플레이어·내보내기 실제 화면 14장 (`1440×900` PNG) |
| [`example-project/`](./example-project/) | 완성 미니 게임 예제 **《자정의 엘리베이터 (Midnight Elevator)》** (3챕터, 수동/자동 챕터 연결, 9노드·4종 노드, 7씬·2×2 4컷 패널·데자뷔 재시도 컷신, 정수 파라미터 2종, 자체 SVG 11종, `validateBundle()` 오류 0·경고 0) |

## 열람 방법

1. **GitHub에서 바로 읽기:** [`MANUAL.md`](./MANUAL.md)를 클릭해 전체 매뉴얼과 14장 스크린샷을 즉시 확인합니다.
2. **GitHub Pages로 인터랙티브 매뉴얼 배포:** 저장소의 **Settings → Pages → Source: GitHub Actions**를 활성화하면 `.github/workflows/deploy-manual.yml`이 `docs/manual/`을 자동 배포하여 웹에서 안내영상과 체험 위젯을 바로 사용할 수 있습니다.
3. **로컬 오프라인 실행:** `docs/manual/index.html` 파일을 브라우저로 직접 열거나(`file://`), 로컬 정적 서버로 띄웁니다:
   ```bash
   npx serve docs/manual
   ```
4. **완성 실습 예제 에디터에서 열어 보기:**
   ```bash
   # example-project를 작업용 projects/ 폴더로 복사 (projects/는 .gitignore 제외)
   cp -r docs/manual/example-project projects/midnight-elevator
   npm run dev
   ```
   에디터 상단 **[프로젝트]**에서 `midnight-elevator`를 선택하면 3챕터 보드부터 4종 비트, 데자뷔 회귀, 클린 웹 내보내기까지 그대로 실습할 수 있습니다.
