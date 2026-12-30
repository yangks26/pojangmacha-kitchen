#!/usr/bin/env bash
# 🍢 포장마차 주방 — GitHub 공개 저장소 푸시 · GitHub Pages 활성화 · 라이브 검증까지 한 번에
#   사용자님이 https://github.com/new 에서 빈 공개 저장소 `pojangmacha-kitchen` 을 만들어 두셨다고 가정한다.
#   사용법:  bash tests/publish_pages.sh
set -uo pipefail
cd "$(dirname "$0")/.."
REPO="yangks26/pojangmacha-kitchen"
URL="https://yangks26.github.io/pojangmacha-kitchen/"

if ! gh repo view "$REPO" >/dev/null 2>&1; then
  echo "✗ $REPO 저장소가 아직 없습니다. https://github.com/new 에서 빈 Public 저장소(README 체크 없이)를 먼저 만들어 주세요."
  exit 1
fi

git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$REPO.git"
echo "→ 푸시: $(git remote get-url origin) (main)"
git push -u origin main || exit 1

echo "→ GitHub Pages 활성화 시도 (main / 루트)"
gh api -X POST "repos/$REPO/pages" -f 'source[branch]=main' -f 'source[path]=/' >/dev/null 2>&1 \
  && echo "  Pages 생성 요청 완료" \
  || echo "  (이미 켜져 있거나 API 권한이 없습니다 — 저장소 Settings → Pages → Deploy from a branch: main / (root) 로 켜 주세요)"

echo "→ Pages 빌드 대기"
for i in $(seq 1 36); do
  st=$(gh api "repos/$REPO/pages" --jq '.status' 2>/dev/null || echo "none")
  echo "  [$i] status=$st"
  [ "$st" = "built" ] && break
  sleep 10
done

echo "→ 라이브 E2E + 스크린샷 (docs/screenshots)"
python3 tests/e2e_pojangmacha.py --live --shots docs/screenshots || exit 1

if [ -n "$(git status --porcelain docs/screenshots)" ]; then
  git add docs/screenshots
  git commit -q -m "docs: GitHub Pages 라이브 검증 스크린샷"
  git push -q origin main
  echo "→ 라이브 스크린샷 커밋·푸시 완료"
fi
echo "✓ 완료: $URL"
git status --short
