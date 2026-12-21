import type { MenuDay } from "../model/menu-calendar";

const reasons: Record<string, string> = {
  menu_unavailable: "편성할 수 있는 메뉴를 확보하지 못했습니다.",
  deadline: "출제 작업 기한이 지났습니다.",
  openai_invalid: "지정 메뉴의 설계도가 검증을 통과하지 못했습니다.",
  openai_refused: "설계도 요청이 거절됐습니다.",
  openai_incomplete: "설계도 응답이 완료되지 않았습니다.",
  openai_request: "설계도 서비스 요청에 실패했습니다.",
  visual_quality_failed: "자동 보정 후에도 대표 이미지가 품질 검수를 통과하지 못했습니다.",
  combination_prompts_invalid: "조합 이미지 검증을 통과하지 못했습니다.",
  ingredient_icons_invalid: "재료 아이콘을 검증하지 못했습니다.",
  leesfield_project: "이미지 프로젝트를 확인하지 못했습니다.",
  leesfield_request: "이미지 생성 요청에 실패했습니다.",
  leesfield_status: "이미지 진행 상태를 확인하지 못했습니다.",
  leesfield_failed: "이미지 생성에 실패했습니다.",
  leesfield_url: "이미지 주소를 검증하지 못했습니다.",
  invalid_draft: "초안이 게시 조건을 충족하지 못했습니다.",
  duplicate_menu: "메뉴가 다른 문제와 중복됩니다.",
  invalid_snapshot: "저장된 예비 문제가 검증을 통과하지 못했습니다.",
  unexpected_error: "예비 문제를 준비하는 중 오류가 발생했습니다.",
  missing: "출제가 시작되지 않았습니다.",
  pending: "출제가 진행 중이었습니다.",
  draft: "게시 등록 전이었습니다.",
  occupied: "기존 초안이 있습니다.",
  review_held: "검수 보류 중이었습니다.",
};

export function menuReason(reason: string) {
  return reasons[reason] ?? "작업 상태를 확인해 주세요.";
}

export function menuDayStatus(day: MenuDay, today: string) {
  if (day.held) return "검수 보류";
  if (day.puzzleStatus === "published") return day.date > today ? "게시 예약" : "공개";
  if (day.puzzleStatus === "draft") return "초안";
  if (day.failure) return day.jobStatus === "failed" ? "출제 실패" : "미편성";
  if (day.jobStatus === "pending") return "출제 중";
  return day.menuName ? "편성" : "미편성";
}
