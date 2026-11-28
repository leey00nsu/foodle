"use strict";

const slot = (name, ...options) => ({ name, options });
const dishes = {
  burger: {
    menu: "체다 치즈버거", photo: "burger", first: [0, 1, 2, 0, 1],
    slots: [
      slot("패티", "두꺼운 구운 소고기", "바삭한 치킨 패티", "통새우 패티", "납작한 버섯 패티", "결이 보이는 풀드포크"),
      slot("번", "참깨 번", "매끈한 기본 번", "까만 먹물 번", "층이 보이는 크루아상", "동그란 프레첼 번"),
      slot("치즈", "주황색 체다", "하얀 리코타", "늘어진 모차렐라", "푸른 점이 있는 블루치즈", "구운 할루미"),
      slot("채소", "주름진 녹색 상추", "보라색 양배추 채", "동그란 오이 피클", "고리 모양 적양파", "길쭉한 루콜라"),
      slot("소스", "빨간 토마토 소스", "아이보리 크림 소스", "초록색 바질 소스", "갈색 바비큐 소스", "노란 머스터드"),
    ],
  },
  pasta: {
    menu: "버섯 토마토 파스타", photo: "pasta", first: [2, 0, 1, 0, 1],
    slots: [
      slot("면 모양", "길고 둥근 스파게티", "짧은 관 모양 펜네", "납작한 리본 면", "나선형 푸실리", "조개 모양 면"),
      slot("주재료", "갈색 버섯 슬라이스", "분홍색 새우", "동그란 미트볼", "노릇한 닭고기 조각", "고리 모양 오징어"),
      slot("소스", "빨간 토마토 소스", "하얀 크림 소스", "초록색 바질 페스토", "까만 오징어먹물 소스", "주황색 단호박 소스"),
      slot("잎 토핑", "넓은 바질 잎", "잘게 다진 파슬리", "갈라진 루콜라 잎", "고리 모양 쪽파", "갈색 튀긴 세이지"),
      slot("치즈 토핑", "얇게 깎은 파르메산", "큰 흰 리코타 덩이", "둥근 모차렐라 볼", "부서진 페타 치즈", "잘게 간 주황색 체다"),
    ],
  },
  bingsu: {
    menu: "딸기 우유 빙수", photo: "bingsu", first: [0, 1, 0, 2, 1],
    slots: [
      slot("얼음 베이스", "하얀 우유 얼음", "초록 말차 얼음", "갈색 초콜릿 얼음", "보라색 자색고구마 얼음", "주황 망고 얼음"),
      slot("과일", "반으로 자른 딸기", "주황색 망고 큐브", "동그란 블루베리", "얇은 복숭아 조각", "초록색 키위 반달"),
      slot("가루·조각", "검은 초콜릿 크럼블", "연한 콩가루", "하얀 코코넛 채", "아몬드 슬라이스", "노란 콘플레이크"),
      slot("떡·토핑", "둥근 흰 찹쌀떡", "갈색 인절미 큐브", "초록 말차 떡 조각", "분홍색 별 모양 모찌", "검은 타피오카 펄"),
      slot("시럽", "붉은 딸기 시럽", "갈색 초콜릿 시럽", "하얀 연유 줄무늬", "초록 말차 소스", "황금색 캐러멜"),
    ],
  },
};

const descriptions = {
  a: "시도표가 화면 중심에 있고, 활성 칸의 후보만 펼쳐집니다.",
  b: "다섯 슬롯의 후보를 한 번에 봅니다. 넓은 화면은 사진과 선택지를 나란히 놓습니다.",
  c: "후보를 한 그룹씩 고릅니다. 위의 슬롯 버튼으로 언제든 다른 그룹에 돌아갈 수 있습니다.",
  d: "푸들 셰프가 시작과 조리를 안내합니다. 큰 목표 사진에서 출발해 비교 사진과 레시피로 마무리합니다.",
};
const game = document.querySelector("#game");
const dishSelect = document.querySelector("#dish-select");
const stageSelect = document.querySelector("#stage-select");
const themeSelect = document.querySelector("#theme-select");
const variants = document.querySelector("#variants");
const events = document.querySelector("#announcement");
document.documentElement.style.setProperty("--demo-dishes", 'url("' + DEMO_DISHES_URL + '")');

let mode = new URLSearchParams(location.search).get("variant") || "a";
if (!Object.hasOwn(descriptions, mode)) mode = "a";
let state;
let timer;

function dish() {
  return dishes[dishSelect.value];
}

function grade(choices, image) {
  return { choices, correct: choices.map((choice) => choice === 0), image };
}

function reset(stage = "start") {
  clearTimeout(timer);
  const current = dish();
  state = { choices: Array(5).fill(null), locked: Array(5).fill(false), rows: [], active: 0, screen: "play", modal: null };
  if (stage === "start" && mode === "d") state.screen = "intro";
  if (["graded", "cooking", "result", "failed"].includes(stage)) {
    applyGrade(grade(current.first, current.photo === "burger" ? "test-burger" : null));
    if (stage === "cooking") state.modal = "cooking";
    if (stage === "result") applyGrade(grade([0, 0, 0, 0, 0], current.photo));
    if (stage === "failed") {
      for (const n of [2, 3]) applyGrade(grade(current.first.map((choice) => choice === 0 ? 0 : n)));
    }
  }
  render();
}

function applyGrade(result) {
  state.rows.push(result);
  state.locked = state.locked.map((locked, i) => locked || result.correct[i]);
  state.choices = state.locked.map((locked) => locked ? 0 : null);
  state.active = state.locked.indexOf(false);
  if (state.locked.every(Boolean) || state.rows.length === 3) state.modal = "result";
}

function complete() {
  return state.locked.every(Boolean) || state.rows.length >= 3;
}

function stars() {
  return state.locked.every(Boolean) ? 4 - state.rows.length : 0;
}

function announce(message) {
  events.textContent = message;
}

function photo(key, label) {
  return key
    ? '<div class="photo" data-photo="' + key + '" role="img" aria-label="' + label + '"></div>'
    : '<div class="empty-cook">이 조합의 예제 사진은 준비되지 않았어요.</div>';
}

function attemptImages(attempt) {
  return '<div class="photo-pair"><figure>' + photo(dish().photo, "목표 요리 사진") + '<figcaption>목표 요리</figcaption></figure><figure>'
    + photo(attempt?.image, "내 요리 사진") + '<figcaption>내 요리</figcaption></figure></div>';
}

function previewHeader() {
  return '<header class="game-header"><span class="game-brand">푸들 Foodle</span><div class="game-tail">'
    + (mode === "d" ? '<span>연속 성공 3일</span>' : "")
    + '<span>오늘의 요리 #12</span><button class="btn soft tiny" data-action="help">게임 방법</button></div></header>';
}

function hero() {
  return '<div class="hero">' + photo(dish().photo, "목표 요리 사진")
    + '<div class="hero-details"><div><h2>오늘의 목표 요리</h2><p class="muted">사진에서 보이는 단서 다섯 가지를 찾아보세요.</p></div>'
    + (mode === "d" ? '<img class="inline-chef" src="assets/foodle-chef.webp" alt="">' : "") + '</div></div>';
}

function badge(correct, label) {
  return '<span class="tile" data-tone="' + (correct ? "correct" : "wrong") + '"><span class="tile-symbol" aria-hidden="true">'
    + (correct ? "✓" : "×") + '</span><span class="sr-only">' + (correct ? "맞힘 " : "틀림 ") + '</span>'
    + '<span class="tile-word">' + label + '</span></span>';
}

function board() {
  const slots = dish().slots;
  let board = '<section aria-label="추리판"><div class="board-title"><h3>추리판</h3><p class="muted">남은 시도 ' + (3 - state.rows.length) + '회</p></div>'
    + '<div class="board"><div class="board-row"><span></span>' + slots.map((s) => '<span class="board-slot">' + s.name + '</span>').join("") + '</div>';
  for (let row = 0; row < 3; row++) {
    const scored = state.rows[row];
    const current = row === state.rows.length && !complete();
    board += '<div class="board-row">' + (scored
      ? '<button class="row-label row-label-button" data-action="attempt" data-index="' + row + '" aria-label="' + (row + 1) + '차 사진 비교">' + (row + 1) + '차</button>'
      : '<span class="row-label">' + (row + 1) + '차</span>');
    board += slots.map((s, i) => {
      if (scored) return badge(scored.correct[i], scored.correct[i] ? "맞힘" : "틀림");
      if (!current) return '<span class="tile" aria-label="미제출">·</span>';
      if (state.locked[i]) return badge(true, "고정");
      if (mode !== "a") return '<span class="tile" aria-label="' + s.name + '">' + (state.choices[i] === null ? "·" : '<span class="tile-word">' + s.options[state.choices[i]] + '</span>') + '</span>';
      const label = state.choices[i] === null ? "" : s.options[state.choices[i]];
      return '<button aria-label="' + s.name + ': ' + (label || "선택") + '" class="tile ' + (state.active === i ? "active" : "") + '" data-action="slot" data-index="' + i + '"><span class="tile-word">' + (label || "+") + '</span></button>';
    }).join("") + '</div>';
  }
  return board + '</div><p class="legend">✓ 맞힘 · × 틀림 · 맞힌 선택은 다음 시도에 자동 고정</p></section>';
}

function options(i) {
  const s = dish().slots[i];
  const choices = s.options.map((label, k) => '<button class="option" data-action="pick" data-slot="' + i + '" data-index="' + k + '" aria-pressed="' + (state.choices[i] === k) + '"'
    + (state.locked[i] ? " disabled" : "") + '>' + label + '</button>').join("");
  return '<section class="option-panel" aria-label="' + s.name + ' 후보"><h3>' + s.name + (state.locked[i] ? ' <small>✓ 맞힘 · 고정</small>' : (mode === "c" ? ' <small>' + (i + 1) + ' / 5</small>' : "")) + '</h3>'
    + '<div class="options">' + choices + '</div></section>';
}

function slotButtons() {
  return '<div class="slot-tabs" role="group" aria-label="선택할 슬롯">' + dish().slots.map((s, i) =>
    '<button class="btn tiny slot-tab" aria-pressed="' + (state.active === i) + '" data-action="slot" data-index="' + i + '">' + s.name + (state.choices[i] === null ? "" : " ✓") + '</button>').join("") + '</div>';
}

function chefSelects() {
  return '<div class="chef-selects">' + dish().slots.map((s, i) =>
    '<label for="pick-' + i + '"><strong>' + s.name + (state.locked[i] ? " ✓" : "") + '</strong><select id="pick-' + i + '" data-pick-select="' + i + '"' + (state.locked[i] ? " disabled" : "") + '>'
    + '<option value=""' + (state.choices[i] === null ? " selected" : "") + ' disabled>고르기</option>'
    + s.options.map((o, j) => '<option value="' + j + '"' + (state.choices[i] === j ? " selected" : "") + '>' + o + '</option>').join("") + '</select></label>').join("") + '</div>';
}

function entry() {
  if (complete()) return '<div class="entry"><button class="btn primary" data-action="result">결과 보기</button></div>';
  const picked = state.choices.filter((choice) => choice !== null).length;
  let selector;
  if (mode === "b") selector = dish().slots.map((_, i) => options(i)).join("");
  else if (mode === "c") selector = slotButtons() + options(state.active);
  else if (mode === "d") selector = chefSelects();
  else selector = options(state.active);
  return '<section class="entry" aria-label="재료 고르기">' + selector + '<div class="assign"><button class="btn primary" data-action="cook"'
    + (picked < 5 || state.modal === "cooking" ? " disabled" : "") + '>요리하기</button><small>' + picked + ' / 5 선택</small></div></section>';
}

function intro() {
  return '<section class="intro">' + photo(dish().photo, "오늘의 목표 요리 사진")
    + '<div class="intro-copy"><img src="assets/foodle-chef.webp" alt=""><h2>오늘의 주방을 열어요</h2><p>목표 사진의 다섯 단서를 모아 세 번 안에 요리를 완성하세요.</p><button class="btn primary" data-action="begin">오늘의 요리 시작하기</button></div></section>';
}

function dialog(title, content, options = {}) {
  const centered = options.centered;
  return '<dialog aria-labelledby="dialog-title"><div class="dialog-content">'
    + (centered ? '<h2 id="dialog-title">' + title + '</h2>' : '<header class="dialog-head"><h2 id="dialog-title">' + title + '</h2><form method="dialog"><button class="btn soft tiny" aria-label="닫기">닫기</button></form></header>')
    + content + '</div></dialog>';
}

function resultDialog() {
  const title = stars() ? state.rows.length + "회 만에 성공!" : "오늘의 도전 종료";
  const latest = state.rows.at(-1);
  const matrix = '<div class="result-grid" aria-label="시도별 결과">' + state.rows.map((row, i) =>
    '<div aria-label="' + (i + 1) + '차">' + row.correct.map((ok) => badge(ok, "")).join("") + '</div>').join("") + '</div>';
  const chef = mode === "d" ? '<img class="inline-chef" src="assets/foodle-chef.webp" alt="">' : "";
  return dialog(title, '<div class="result-summary">' + chef + '<p class="result-stars" aria-label="별점 ' + stars() + '점">'
    + "★".repeat(stars()) + "☆".repeat(3 - stars()) + '</p>' + matrix + '</div>'
    + attemptImages(latest) + '<h3>정답 레시피</h3><dl class="answer-list">' + dish().slots.map((s) => '<dt>' + s.name + '</dt><dd>' + s.options[0] + '</dd>').join("") + '</dl>'
    + '<div class="action-row"><button class="btn primary" data-action="copy">결과 복사</button><button class="btn" data-action="save"'
    + (latest?.image ? "" : " disabled") + '>비교 이미지 저장</button></div><p class="share-note" role="status"></p>');
}

function modalHtml() {
  if (state.modal === "cooking") {
    return dialog("요리를 만들고 있어요", (mode === "d" ? '<img class="chef-loading" src="assets/foodle-chef.webp" alt="">' : "")
      + '<p class="dialog-progress" role="status"><span class="spinner" aria-hidden="true"></span> 선택한 태그로 요리를 만드는 중</p>'
      + '<button class="btn" data-action="demo-finish">예시 채점 보기</button>', { centered: true });
  }
  if (state.modal === "result") return resultDialog();
  if (state.modal === "help") return dialog("게임 방법", '<p>목표 사진을 살펴보고 슬롯마다 후보 하나를 고르세요. 다섯 가지를 고르면 요리하기를 누를 수 있습니다.</p><p>✓는 맞힘, ×는 틀림입니다. 이미 맞힌 항목은 다음 시도에 자동으로 들어갑니다. 기회는 총 3회입니다.</p>');
  if (Number.isInteger(state.modal)) {
    const attempt = state.rows[state.modal];
    return dialog((state.modal + 1) + "차 요리 비교", attemptImages(attempt)
      + '<dl class="answer-list">' + dish().slots.map((s, i) => '<dt>' + s.name + '</dt><dd>' + (attempt.correct[i] ? "✓ " : "× ") + s.options[attempt.choices[i]] + '</dd>').join("") + '</dl>');
  }
  return "";
}

function render() {
  game.dataset.mode = mode;
  document.querySelector("#variant-note").textContent = descriptions[mode];
  variants.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", button.dataset.variant === mode));
  game.innerHTML = previewHeader() + (state.screen === "intro" ? intro() : '<div class="game-cols"><div class="play-context">'
    + hero() + board() + '</div>' + entry() + '</div>') + modalHtml();
  const open = game.querySelector("dialog");
  if (open) {
    open.addEventListener("close", () => { state.modal = null; });
    open.addEventListener("cancel", (event) => { if (state.modal === "cooking") event.preventDefault(); });
    open.showModal();
  }
}

function setSlot(i) {
  state.active = i;
  render();
  game.querySelector('[data-slot="' + i + '"]:not([disabled])')?.focus();
}

function pick(i, value, moveFocus = true) {
  state.choices[i] = value;
  if (mode === "a" || mode === "c") {
    const nextBlank = [...state.choices.keys()].slice(i + 1).concat([...state.choices.keys()].slice(0, i))
      .find((j) => state.choices[j] === null);
    state.active = nextBlank ?? i;
  }
  announce(dish().slots[i].options[value] + " 선택");
  render();
  if (!moveFocus) {
    game.querySelector('[data-pick-select="' + i + '"]')?.focus();
  } else if ((mode === "a" || mode === "c") && state.active !== i) {
    game.querySelector('[data-slot="' + state.active + '"]:not([disabled])')?.focus();
  } else {
    game.querySelector('[data-slot="' + i + '"][data-index="' + value + '"]')?.focus();
  }
}

function finish() {
  clearTimeout(timer);
  state.modal = null;
  if (state.choices.some((x) => x === null)) {
    applyGrade(grade([0, 0, 0, 0, 0], dish().photo));
  } else {
    const selected = [...state.choices];
    const correct = selected.every((x) => x === 0);
    const image = correct ? dish().photo : (dish().photo === "burger" && selected.every((x, i) => x === dish().first[i]) ? "test-burger" : null);
    applyGrade(grade(selected, image));
  }
  stageSelect.value = complete() ? (stars() ? "result" : "failed") : "graded";
  announce(complete() ? "도전이 끝났어요." : state.rows.length + "차 채점이 끝났어요.");
  render();
}

function shareText() {
  const headline = "🍳 Foodle #12 · " + (stars() ? state.rows.length + "회 성공 " + "⭐".repeat(stars()) : "도전 종료");
  return [headline, ...state.rows.map((row) => row.correct.map((correct) => correct ? "🟩" : "🟥").join(""))].join("\n");
}

async function copy() {
  const note = game.querySelector(".share-note");
  try {
    await navigator.clipboard.writeText(shareText());
    note.textContent = "결과를 복사했어요.";
  } catch {
    note.textContent = "결과 텍스트를 선택해 복사해 주세요.";
    if (game.querySelector(".share-fallback")) return;
    const field = document.createElement("textarea");
    field.className = "share-fallback";
    field.readOnly = true;
    field.setAttribute("aria-label", "공유할 결과 텍스트");
    field.value = shareText();
    note.after(field);
    field.select();
  }
}

async function save() {
  const latest = state.rows.at(-1);
  const note = game.querySelector(".share-note");
  try {
    const image = new Image();
    image.src = DEMO_DISHES_URL;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 554;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = getComputedStyle(document.body).color;
    ctx.font = "bold 28px Pretendard Variable, sans-serif";
    ctx.fillText("Foodle #12", 30, 43);
    for (const [i, key] of [dish().photo, latest.image].entries()) {
      const xy = { burger: [0, 0], "test-burger": [1, 0], pasta: [0, 1], bingsu: [1, 1] }[key];
      const size = image.naturalWidth / 2;
      const x = 30 + 465 * i;
      ctx.fillText(i === 0 ? "목표 요리" : "내 요리", x, 83);
      ctx.drawImage(image, xy[0] * size, xy[1] * size, size, size, x, 100, 435, 435);
    }
    const link = document.createElement("a");
    link.download = "foodle-demo.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    note.textContent = "비교 이미지 다운로드를 시작했어요.";
  } catch {
    note.textContent = "이 브라우저에서 예제 이미지를 저장하지 못했어요.";
  }
}

game.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  switch (button.dataset.action) {
    case "begin": state.screen = "play"; render(); break;
    case "slot": setSlot(Number(button.dataset.index)); break;
    case "pick": pick(Number(button.dataset.slot), Number(button.dataset.index)); break;
    case "cook": state.modal = "cooking"; render(); timer = setTimeout(finish, 1100); break;
    case "demo-finish": finish(); break;
    case "result": state.modal = "result"; render(); break;
    case "help": state.modal = "help"; render(); break;
    case "attempt": state.modal = Number(button.dataset.index); render(); break;
    case "copy": void copy(); break;
    case "save": void save(); break;
  }
});
game.addEventListener("change", (event) => {
  if (event.target.matches("[data-pick-select]")) pick(Number(event.target.dataset.pickSelect), Number(event.target.value), false);
});
variants.addEventListener("click", (event) => {
  const button = event.target.closest("[data-variant]");
  if (!button) return;
  mode = button.dataset.variant;
  reset(stageSelect.value);
});
dishSelect.addEventListener("change", () => reset(stageSelect.value));
stageSelect.addEventListener("change", () => reset(stageSelect.value));
themeSelect.addEventListener("change", () => { document.documentElement.dataset.lmTheme = themeSelect.value; });
reset();
