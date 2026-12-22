import type { FlowchartNodeView } from "@branchcut/core";

export interface PlayerCopy {
  titleMenuAria: string;
  confirmNewRunOverContinue: string;
  unlockAfterFirstEnding: string;
  confirmResetAll: string;
  resetRecords: string;
  closePlayerAria: string;
  retryCutsceneBadge: string;
  debugHudToggleTitle: string;
  debugHudLabel: string;
  debugHudAria: string;
  noVariablesDefined: string;
  decreaseParam: (label: string) => string;
  paramValue: (label: string) => string;
  increaseParam: (label: string) => string;
  flowchartOpenTitle: string;
  flowchartLockedTitle: string;
  flowchartLabel: string;
  flowchartUnlockedToast: string;
  restartTitle: string;
  restartLabel: string;
  unmuteAria: string;
  muteAria: string;
  clickToContinue: string;
  panelProgress: (current: number, total: number) => string;
  panelNextHint: string;
  clickImmediate: string;
  clickSpaceHint: string;
  debugSoftLockWarn: string;
  lockedTag: string;
  selectedTag: string;
  gameOverDesc: string;
  retryLastBranch: string;
  openFlowchart: string;
  unlockedEndingsPrefix: string;
  unlockedEndingsSuffix: string;
  playAgainFromStart: string;
  nodeInfoAria: string;
  noNode: string;
  flowchartAria: string;
  flowchartTitle: string;
  seenEndingsLabel: string;
  legendBranch: string;
  legendEnding: string;
  legendGameOver: string;
  legendMasked: string;
  zoomOutAria: string;
  zoomInAria: string;
  closeAria: string;
  startNodeLabel: string;
  flowchartHint: string;
  maskedNodeHint: string;
  choicesTakenHint: (taken: number, total: number) => string;
  gameOverNoReplayHint: string;
  restartFromBeginning: string;
  restartHere: string;
  replayEnding: string;
  languageAria: string;
  settingsTitle: string;
  settingsLanguageLabel: string;
  settingsClose: string;
  kindBadge: Record<FlowchartNodeView["kind"], string>;
}

const KO_COPY: PlayerCopy = {
  titleMenuAria: "타이틀 메뉴",
  confirmNewRunOverContinue:
    "이어하기 기록이 있습니다. 새로 시작하면 이어하기 위치가 사라집니다. 계속할까요?",
  unlockAfterFirstEnding: "첫 엔딩 후 해금",
  confirmResetAll:
    "엔딩, 분기 지도, 이어하기 기록을 모두 지울까요? 되돌릴 수 없습니다.",
  resetRecords: "기록 초기화",
  closePlayerAria: "플레이어 닫기",
  retryCutsceneBadge: "↺ 재시도 컷신",
  debugHudToggleTitle:
    "디버그 HUD 토글 (히든 파라미터 · 현재 노드 정보) · Backspace: 이전 단계로",
  debugHudLabel: "디버그 HUD",
  debugHudAria: "히든 파라미터 디버그 HUD",
  noVariablesDefined:
    "정의된 히든 파라미터 없음 (에셋 라이브러리 → 파라미터 탭에서 추가)",
  decreaseParam: (label) => `${label} 감소`,
  paramValue: (label) => `${label} 값`,
  increaseParam: (label) => `${label} 증가`,
  flowchartOpenTitle: "분기 지도 열기 (F)",
  flowchartLockedTitle: "첫 엔딩을 달성하면 분기 지도가 해금됩니다",
  flowchartLabel: "분기 지도",
  flowchartUnlockedToast: "분기 지도(Flowchart)가 해금되었습니다!",
  restartTitle: "처음부터 다시 플레이",
  restartLabel: "처음부터",
  unmuteAria: "음소거 해제",
  muteAria: "음소거",
  clickToContinue: "클릭하여 계속 ▸",
  panelProgress: (current, total) => `패널 ${current} / ${total}`,
  panelNextHint: "클릭 또는 Space로 다음 컷 ▸",
  clickImmediate: "클릭하여 즉시 표시",
  clickSpaceHint: "클릭 / Space ▸",
  debugSoftLockWarn:
    "[디버그] 모든 선택지가 조건 미충족 상태여서 소프트락 방어 폴백이 활성화되었습니다.",
  lockedTag: "잠김",
  selectedTag: "선택함",
  gameOverDesc:
    "치명적인 함정에 걸렸습니다. 직전 분기점으로 즉시 되돌아가 다른 선택을 시도할 수 있습니다.",
  retryLastBranch: "직전 분기점으로 돌아가기",
  openFlowchart: "분기 지도 열기",
  unlockedEndingsPrefix: "달성한 엔딩: ",
  unlockedEndingsSuffix:
    "개 · 이제 분기 지도에서 지나온 선택지로 돌아가 숨겨진 결말을 찾거나, 본 엔딩을 다시 볼 수 있습니다.",
  playAgainFromStart: "처음부터 다시 플레이",
  nodeInfoAria: "현재 노드 정보",
  noNode: "노드 없음",
  flowchartAria: "분기 지도",
  flowchartTitle: "분기 지도",
  seenEndingsLabel: "발견한 엔딩",
  legendBranch: "선택지",
  legendEnding: "엔딩",
  legendGameOver: "게임오버",
  legendMasked: "미발견",
  zoomOutAria: "축소",
  zoomInAria: "확대",
  closeAria: "닫기",
  startNodeLabel: "처음부터",
  flowchartHint:
    "지나온 선택지를 눌러 그 지점부터 다시 시작하거나, 본 엔딩을 다시 볼 수 있습니다.",
  maskedNodeHint: "아직 도달하지 못한 곳입니다.",
  choicesTakenHint: (taken, total) => `고른 선택지 ${taken} / ${total}`,
  gameOverNoReplayHint: "게임오버는 다시 볼 수 없습니다.",
  restartFromBeginning: "처음부터 다시 시작",
  restartHere: "여기서 다시 시작",
  replayEnding: "엔딩 다시 보기",
  languageAria: "언어 선택",
  settingsTitle: "설정",
  settingsLanguageLabel: "언어",
  settingsClose: "닫기",
  kindBadge: {
    start: "START",
    branch: "선택지",
    ending: "ENDING",
    game_over: "GAME OVER"
  }
};

const EN_COPY: PlayerCopy = {
  titleMenuAria: "Title Menu",
  confirmNewRunOverContinue:
    "You have saved progress. Starting a new game will overwrite your Continue slot. Continue?",
  unlockAfterFirstEnding: "Unlocks after 1st ending",
  confirmResetAll:
    "Erase all endings, branch map progress, and saved runs? This cannot be undone.",
  resetRecords: "Reset Progress",
  closePlayerAria: "Close Player",
  retryCutsceneBadge: "↺ Retry Cutscene",
  debugHudToggleTitle:
    "Toggle Debug HUD (Hidden Parameters · Current Node) · Backspace: Step back",
  debugHudLabel: "Debug HUD",
  debugHudAria: "Hidden Parameter Debug HUD",
  noVariablesDefined:
    "No hidden parameters defined (add them in Asset Library → Parameters)",
  decreaseParam: (label) => `Decrease ${label}`,
  paramValue: (label) => `${label} value`,
  increaseParam: (label) => `Increase ${label}`,
  flowchartOpenTitle: "Open Branch Map (F)",
  flowchartLockedTitle: "Reach your first ending to unlock the branch map",
  flowchartLabel: "Branch Map",
  flowchartUnlockedToast: "Branch Map (Flowchart) unlocked!",
  restartTitle: "Play again from the beginning",
  restartLabel: "Restart",
  unmuteAria: "Unmute",
  muteAria: "Mute",
  clickToContinue: "Click to continue ▸",
  panelProgress: (current, total) => `Panel ${current} / ${total}`,
  panelNextHint: "Click or press Space for next panel ▸",
  clickImmediate: "Click to reveal",
  clickSpaceHint: "Click / Space ▸",
  debugSoftLockWarn:
    "[Debug] All choices failed their conditions; soft-lock fallback is active.",
  lockedTag: "Locked",
  selectedTag: "Chosen",
  gameOverDesc:
    "You fell into a fatal trap. Return directly to the previous branch and try another choice.",
  retryLastBranch: "Return to Last Branch",
  openFlowchart: "Open Branch Map",
  unlockedEndingsPrefix: "Endings unlocked: ",
  unlockedEndingsSuffix:
    " · Return to any visited branch on the Branch Map to uncover hidden endings, or replay endings you have seen.",
  playAgainFromStart: "Play Again from Start",
  nodeInfoAria: "Current Node Info",
  noNode: "No node",
  flowchartAria: "Branch Map",
  flowchartTitle: "Branch Map",
  seenEndingsLabel: "Endings Discovered",
  legendBranch: "Choice",
  legendEnding: "Ending",
  legendGameOver: "Game Over",
  legendMasked: "Undiscovered",
  zoomOutAria: "Zoom out",
  zoomInAria: "Zoom in",
  closeAria: "Close",
  startNodeLabel: "Start",
  flowchartHint:
    "Select a visited branch to restart from there, or select a discovered ending to replay it.",
  maskedNodeHint: "You have not reached this node yet.",
  choicesTakenHint: (taken, total) => `Choices taken: ${taken} / ${total}`,
  gameOverNoReplayHint: "Game Overs cannot be replayed.",
  restartFromBeginning: "Restart from Beginning",
  restartHere: "Restart Here",
  replayEnding: "Replay Ending",
  languageAria: "Language",
  settingsTitle: "Settings",
  settingsLanguageLabel: "Language",
  settingsClose: "Close",
  kindBadge: {
    start: "START",
    branch: "CHOICE",
    ending: "ENDING",
    game_over: "GAME OVER"
  }
};

export function getPlayerCopy(locale?: string): PlayerCopy {
  return locale?.toLowerCase().startsWith("en") ? EN_COPY : KO_COPY;
}
