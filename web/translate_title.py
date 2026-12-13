"""folder-renamer의 Gemini 번역으로 작품 제목을 한국어로 옮기고 translation_cache.json에 저장한다.

사용: <folder-renamer>/venv/bin/python -B translate_title.py <folder-renamer 경로>
입력은 stdin JSON {"title", "ko"}. ko가 있으면 번역하지 않고 그 값을 저장한다.
출력은 마지막 줄의 JSON {"ko"}이다.
"""
import json
import sys

sys.path.insert(0, sys.argv[1])
import common  # noqa: E402
import rename_preview  # noqa: E402

request = json.load(sys.stdin)
title = request["title"]
try:
    ko = request.get("ko") or rename_preview._translate_title_gemini(title)
except SystemExit:
    sys.exit("folder-renamer의 .env에 GEMINI_API_KEY가 없습니다.")
if ko == title:  # 실패하면 원문이 돌아온다
    sys.exit("번역 결과를 받지 못했습니다.")
common.update_json(common.TRANSLATION_CACHE_FILE, lambda cache: cache.__setitem__(title, ko))
print(json.dumps({"ko": ko}, ensure_ascii=False))
