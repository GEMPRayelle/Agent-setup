#!/usr/bin/env bash
# Claude Code Status Line
#
# Line 1 (항상): 🤖 Model | ⚡ effort | 📂 wt/Dir | 🔀 Branch | 🎫 Tokens (Context%)
#   - 모든 항목이 아이콘 앵커를 갖고 | 로 균일하게 구분된다
#   - effort / wt / branch 는 해당 값이 있을 때만 칸이 생긴다
#   - 🎫 는 항상 자리를 지킨다 (값이 없으면 흐린 --)
# Line 2 (RL_THRESHOLD 이상일 때): ⏱ 5h ███████░░░ 남은XX% | 📅 7d ... (5h rst - Xh Ym, 7d rst - Xd Yh)
#
# stdin으로 세션 상태 JSON을 받는다 (settings.json 의 statusLine.command).

input=$(cat)

# ── 필드 추출 ────────────────────────────────────────────
model=$(echo "$input" | jq -r '.model.display_name // "Unknown"')

# Effort (reasoning effort 지원 모델에서만 존재)
effort=$(echo "$input" | jq -r '.effort.level // empty')

workspace_dir=$(echo "$input" | jq -r '.workspace.current_dir // .cwd // empty')
workspace_name=$(basename "${workspace_dir:-~}")

# 브랜치 + worktree 이름 (JSON 우선, 브랜치가 없으면 git 직접 호출)
git_worktree=$(echo "$input" | jq -r '.workspace.git_worktree // empty')
git_branch=$(echo "$input" | jq -r '.worktree.branch // empty')
if [ -z "$git_branch" ] && [ -n "$workspace_dir" ] && [ -d "$workspace_dir" ]; then
  git_branch=$(git -C "$workspace_dir" rev-parse --abbrev-ref HEAD 2>/dev/null)
fi

# 토큰 (컨텍스트에 올라간 입력 토큰 = 캐시 read/write 포함, / 모델 컨텍스트 크기)
# 세션 누적치가 아니라 "지금 컨텍스트에 들어있는 양"이다.
tok_in=$(echo "$input" | jq -r '.context_window.total_input_tokens // empty')
tok_max=$(echo "$input" | jq -r '.context_window.context_window_size // empty')

# 컨텍스트 사용률. JSON 값(정수로 반올림되어 옴)을 폴백으로 두고,
# 토큰이 둘 다 있으면 소수점 1자리까지 직접 계산한다.
context_pct=$(echo "$input" | jq -r '.context_window.used_percentage // empty' | cut -d. -f1)
pct_exact=""
if [ -n "$tok_in" ] && [ -n "$tok_max" ] && [ "$tok_max" -gt 0 ] 2>/dev/null; then
  pct_exact=$(awk -v a="$tok_in" -v b="$tok_max" 'BEGIN{ printf "%.1f", a * 100 / b }')
  context_pct=${pct_exact%.*}   # 색상 판정용 정수부
fi

# 57832 -> 57,832
commafy() {
  awk -v n="$1" 'BEGIN{
    s = sprintf("%d", n); out = "";
    while (length(s) > 3) {
      out = "," substr(s, length(s) - 2) out;
      s = substr(s, 1, length(s) - 3);
    }
    printf "%s%s", s, out;
  }'
}

# 🎫 는 두 조각으로 나눠 만든다. 색이 갈릴 수 있기 때문 (아래 PCT_COLOR 참고).
# 예) token_num="57,832/1,000,000"  token_pct="(5.8%)"
token_num="--"
token_pct=""
if [ -n "$tok_in" ]; then
  token_num="$(commafy "$tok_in")"
  [ -n "$tok_max" ] && token_num="${token_num}/$(commafy "$tok_max")"
  if   [ -n "$pct_exact" ];   then token_pct="(${pct_exact}%)"
  elif [ -n "$context_pct" ]; then token_pct="(${context_pct}%)"
  fi
fi

# Rate limits (구독 사용량. 구독자 + 첫 API 응답 이후에만 존재)
rl_5h=$(echo "$input" | jq -r '.rate_limits.five_hour.used_percentage // empty' | cut -d. -f1)
rl_7d=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty' | cut -d. -f1)

# ── 색상 (1번째 줄에만 사용) ──────────────────────────────
RESET=$'\033[0m'; BOLD=$'\033[1m'; DIM=$'\033[2m'
BLUE=$'\033[34m'; GREEN=$'\033[32m'; YELLOW=$'\033[33m'
MAGENTA=$'\033[35m'; CYAN=$'\033[36m'; RED=$'\033[31m'
ORANGE=$'\033[38;5;173m'; BRIGHT_BLUE=$'\033[38;5;39m'
TOKEN_NUM=$'\033[38;5;250m'   # 🎫 본문 전용 중립 회색

# 컨텍스트 색상: ~69% 초록 / 70~89% 노랑 / 90%+ 빨강, 값 없으면 흐리게
CTX_COLOR=$DIM
if [ -n "$context_pct" ]; then
  if   [ "$context_pct" -ge 90 ]; then CTX_COLOR=$RED
  elif [ "$context_pct" -ge 70 ]; then CTX_COLOR=$YELLOW
  else                                  CTX_COLOR=$GREEN
  fi
fi

# (%) 색: 평소엔 수치와 같은 중립 회색으로 조용히 있다가, 경고 구간(70%+)에서만
# 상태색으로 바뀐다. 아이콘은 이모지라 터미널이 전경색을 무시하므로,
# 실제로 눈에 보이는 경고 신호는 이 (%) 가 담당한다.
PCT_COLOR=$TOKEN_NUM
if [ -n "$context_pct" ] && [ "$context_pct" -ge 70 ] 2>/dev/null; then
  PCT_COLOR=$CTX_COLOR
fi

SEP=" ${DIM}${CYAN}|${RESET} "

# ── Line 1 ───────────────────────────────────────────────
# 색 문법: 그룹마다 한 색 — 모델 주황 / effort 밝은 파랑 / 위치군 마젠타.
#          그룹 안에서 주 값은 볼드, 부 값은 볼드 없음.
#          시안은 구분자 전용, 노랑/빨강은 컨텍스트 경고 전용.
#          🎫 본문은 평소 중립 회색, 70% 넘을 때만 (%) 가 경고색으로 튄다.
line1="${ORANGE}${BOLD}🤖 ${model}${RESET}"
[ -n "$effort" ] && line1+="${SEP}${BRIGHT_BLUE}⚡ ${effort}${RESET}"

# 워크트리 하위 디렉토리에 있을 때만 "워크트리/" 를 앞에 붙인다 (부 값이라 볼드 없음).
# 워크트리 루트에 있으면 두 이름이 같으므로 생략.
line1+="${SEP}${MAGENTA}📂 "
[ -n "$git_worktree" ] && [ "$git_worktree" != "$workspace_name" ] && line1+="${git_worktree}/"
line1+="${BOLD}${workspace_name}${RESET}"

[ -n "$git_branch" ] && line1+="${SEP}${MAGENTA}🔀 ${git_branch}${RESET}"

line1+="${SEP}${CTX_COLOR}🎫 ${RESET}"
if [ -n "$tok_in" ]; then
  line1+="${TOKEN_NUM}${BOLD}${token_num}${RESET}"
  [ -n "$token_pct" ] && line1+="${PCT_COLOR}${BOLD} ${token_pct}${RESET}"
else
  # 값이 없을 때의 -- 는 자리표시자라 중립색을 쓰지 않고 흐리게 둔다.
  line1+="${CTX_COLOR}${BOLD}${token_num}${RESET}"
fi

echo -e "$line1"

# ── Line 2 (임계값 넘을 때만, claude-hud 스타일) ──────────
# 예) ⏱ 5h ████████░░ 75% | 📅 7d ██░░░░░░░░ 15% (5h rst - 1h 30m, 7d rst - 2d 2h)  ← 남은 양

# resets_at(epoch 초) -> "1h 30m" / "2d 2h" / "45m". 없거나 지났으면 빈 값.
fmt_left() {
  [ -z "$1" ] && return
  local rem=$(( ${1%.*} - $(date +%s) ))
  [ "$rem" -le 0 ] && return
  local mins=$(( (rem + 59) / 60 )) h m d
  if [ "$mins" -lt 60 ]; then echo "${mins}m"; return; fi
  h=$(( mins / 60 )); m=$(( mins % 60 ))
  if [ "$h" -ge 24 ]; then
    d=$(( h / 24 )); h=$(( h % 24 ))
    [ "$h" -gt 0 ] && echo "${d}d ${h}h" || echo "${d}d"
  else
    [ "$m" -gt 0 ] && echo "${h}h ${m}m" || echo "${h}h"
  fi
}

# $1=라벨 $2=사용한 정수 %. 표시는 남은 양(100 - 사용량): 100%에서 시작해 줄어든다.
# 색: 남은 26%+ 파랑 / 11~25% 마젠타 / 10% 이하 빨강 (claude-hud 와 같은 구간)
usage_part() {
  local pct=$2 rem color filled bar_on="" bar_off="" i
  rem=$(( 100 - pct )); [ "$rem" -lt 0 ] && rem=0
  if   [ "$pct" -ge 90 ]; then color=$RED
  elif [ "$pct" -ge 75 ]; then color=$'\033[95m'
  else                         color=$'\033[94m'
  fi
  filled=$(( (rem * 10 + 50) / 100 )); [ "$filled" -gt 10 ] && filled=10
  for ((i = 0; i < 10; i++)); do
    if [ "$i" -lt "$filled" ]; then bar_on+="█"; else bar_off+="░"; fi
  done
  printf '%s' "$1 ${color}${bar_on}${RESET}${DIM}${bar_off}${RESET} ${color}${rem}%${RESET}"
}

rl_5h_reset=$(echo "$input" | jq -r '.rate_limits.five_hour.resets_at // empty')
rl_7d_reset=$(echo "$input" | jq -r '.rate_limits.seven_day.resets_at // empty')

RL_THRESHOLD=0
show_line2=0
[ -n "$rl_5h" ] && [ "$rl_5h" -ge "$RL_THRESHOLD" ] && show_line2=1
[ -n "$rl_7d" ] && [ "$rl_7d" -ge "$RL_THRESHOLD" ] && show_line2=1

if [ "$show_line2" -eq 1 ]; then
  line2=""
  [ -n "$rl_5h" ] && line2=$(usage_part "⏱ 5h" "$rl_5h")
  if [ -n "$rl_7d" ]; then
    [ -n "$line2" ] && line2+="$SEP"
    line2+=$(usage_part "📅 7d" "$rl_7d")
  fi
  # 리셋 시간은 맨 오른쪽에 모아서: (5h rst - 1h 30m, 7d rst - 2d 2h)
  rst=""
  left=$(fmt_left "$rl_5h_reset"); [ -n "$rl_5h" ] && [ -n "$left" ] && rst="5h rst - ${left}"
  left=$(fmt_left "$rl_7d_reset"); [ -n "$rl_7d" ] && [ -n "$left" ] && rst+="${rst:+, }7d rst - ${left}"
  [ -n "$rst" ] && line2+=" ${DIM}(${rst})${RESET}"
  echo "$line2"
fi
