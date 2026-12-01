const nicknameKey = "foodle:leaderboard-nickname:v1";

export function readLeaderboardNickname() {
  try {
    return window.localStorage.getItem(nicknameKey)?.trim() || null;
  } catch {
    return null;
  }
}

export function saveLeaderboardNickname(nickname: string) {
  try {
    window.localStorage.setItem(nicknameKey, nickname);
  } catch {
    // The server has already saved the registration.
  }
}
