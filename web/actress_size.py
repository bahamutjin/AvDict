"""folder-renamer의 코드로 쓰리사이즈 조회 사이트를 나열하고, 결과를 해석해 등록한다.

사용: <folder-renamer>/venv/bin/python -B actress_size.py <folder-renamer 경로> <sites|save|choose>
입력은 stdin JSON, 출력은 마지막 줄의 JSON이다.
- sites  {ja}             Chrome으로 읽을 사이트 [{name, url, follow}]
- save   {ja, ko, pages}  pages=[{name, html}]. 조회 결과를 기록하고 등록.
                          사이트 값이 다르면 3곳 이상 일치한 값, 없으면 PRIORITY 순서로 고른다
- choose {ja, ko, site}   기록된 결과 중 site의 값으로 바꿔 등록
"""
import json
import sys

folder, command = sys.argv[1:]
sys.path.insert(0, folder)
from bs4 import BeautifulSoup  # noqa: E402
import common  # noqa: E402
from lookup_actress_size import parse_site_text  # noqa: E402
from rename_preview import SiteUnreachable, build_search_url, fetch_actress_info, load_sites  # noqa: E402
from web_runner import load_actress_index, update_actress  # noqa: E402


# 값이 3곳 이상 일치하지 않을 때 저장할 순서(앞이 1순위). 목록에 없는 사이트는 맨 뒤.
PRIORITY = ["avwikidb.com", "erodougazo.com", "www.minnano-av.com", "ja.wikipedia.org", "av-kenkyukai.com"]


def register(ja, ko, sizes, site):
    result = update_actress(ja, ja, ko, sizes, site=site)
    if not result["ok"]:
        raise RuntimeError(result["error"])


def pick(found):
    """저장할 (사이트, 사이즈). 3곳 이상 일치한 값을 먼저 쓰고, 없으면 PRIORITY 순서. 값이 없으면 None."""
    ranked = sorted(((s, v) for s, v in found.items() if v),
                    key=lambda c: PRIORITY.index(c[0]) if c[0] in PRIORITY else len(PRIORITY))
    for candidate in ranked:
        same = [c for c in ranked if common.consensus_size([candidate, c])]
        if len(same) >= 3 and common.consensus_size(same):
            return next((c for c in same if "컵" in c[1]), same[0])  # 컵까지 있는 값을 우선
    return ranked[0] if ranked else None


def save(ja, ko, pages):
    found = {}
    for site in SITES:
        if site["browser"]:
            html = next((p["html"] for p in pages if p["name"] == site["name"]), None)
            if html is None:  # 접속 실패: 기록하지 않아 기존 값을 보존
                continue
            soup = BeautifulSoup(html, "html.parser")
            for tag in soup(["script", "style"]):
                tag.decompose()
            text = soup.get_text(" ")
            found[site["name"]] = parse_site_text(site["url"], text, ja) if ja in text else None
        else:
            try:
                info = fetch_actress_info(build_search_url(site["url"], ja), ja)
                found[site["name"]] = info["sizes"] if info else None
            except SiteUnreachable:
                pass
    common.record_size_lookup(ja, found)
    agreed = common.consensus_size(list(found.items()))
    picked = pick(found)
    # 그 사이 사이즈가 등록된 배우는 덮어쓰지 않는다.
    if picked and not any(e["ja"] == ja and e["sizes"] for e in load_actress_index()):
        site, sizes = (agreed["site"], agreed["sizes"]) if agreed else picked
        register(ja, ko, sizes, site)
    return {"differs": bool(picked) and not agreed,
            "failed": [s["name"] for s in SITES if s["name"] not in found]}


def choose(ja, ko, site):
    sizes = common.load_json(common.SIZE_LOOKUPS_FILE).get(ja, {}).get("sites", {}).get(site)
    if not sizes:
        raise RuntimeError("조회 기록에 없는 값입니다.")
    register(ja, ko, sizes, site)
    return {}


# 구글은 자동 조회를 막으므로 제외한다.
SITES = [s for s in load_sites()
         if s["group"] == "actress" and s["search_template"] and "google." not in s["name"]]
args = json.load(sys.stdin)
if command == "sites":
    output = [{"name": s["name"], "url": build_search_url(s["url"], args["ja"]), "follow": s["follow"]}
              for s in SITES if s["browser"]]
else:
    output = {"save": save, "choose": choose}[command](**args)
print(json.dumps(output, ensure_ascii=False))
