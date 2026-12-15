"""구글 시트 '배우 정보'의 내용을 actress_sizes.csv에 합친다. 값이 다르면 CSV를 따른다.

사용: python3 merge_sheet_actresses.py <folder-renamer 경로>  (표준 입력: 시트의 줄 [[제목...], [값...], ...] JSON)
- CSV에 없는 배우의 줄은 모두 추가한다.
- 있는 배우는 같은 이름 안에서 순서대로 짝지어, CSV에서 빈 칸만 시트 값으로 채운다(시트에만 있는 열 포함).
  CSV보다 많은 시트의 줄은 추가하지 않는다.
folder-renamer의 common.py로 잠그고 저장하므로 그쪽 프로그램과 동시에 써도 안전하다.
"""
import json
import sys

folder = sys.argv[1]
sys.dont_write_bytecode = True
sys.path.insert(0, folder)
import common  # noqa: E402

header, *values = json.load(sys.stdin)
sheet = [dict(zip(header, row)) for row in values if row and row[0]]
added = filled = 0

with common.file_lock(common.ACTRESS_SIZES_CSV):
    rows = common.read_csv_rows()
    groups = {}
    for r in rows:
        groups.setdefault(r["ja"], []).append(r)
    seen = {}
    for s in sheet:
        n = seen[s["ja"]] = seen.get(s["ja"], -1) + 1
        if s["ja"] not in groups:
            rows.append(dict(s))
            added += 1
        elif n < len(groups[s["ja"]]):
            r = groups[s["ja"]][n]
            for k, v in s.items():
                if k and v and not (r.get(k) or ""):
                    r[k] = v
                    filled += 1
    if added or filled:
        common.write_csv_rows(rows)

print(json.dumps({"added": added, "filled": filled}))
