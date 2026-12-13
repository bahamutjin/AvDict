"""같은 배우의 다른 이름을 대표 이름에 묶거나 푼다(folder-renamer의 actress_sizes.csv main 열).

사용: python3 link_actress.py <folder-renamer 경로> <일본어명> <대표 일본어명 | 빈 문자열>
대표를 주면 묶고, 빈 문자열이면 푼다. 다른 이름이던 배우를 대표로 주면 대표를 서로 바꾼다.
"""
import sys
from datetime import datetime

folder, ja, main = sys.argv[1:]
sys.dont_write_bytecode = True
sys.path.insert(0, folder)
import common  # noqa: E402

if "main" not in common.CSV_FIELDS:
    sys.exit("folder-renamer를 최신 버전으로 업데이트하세요.")

with common.file_lock(common.ACTRESS_SIZES_CSV):
    rows = common.read_csv_rows()
    mains = {r["ja"]: r.get("main") or "" for r in rows}
    if not main:
        # 묶을 때 이름만 새로 만든 행은 남길 정보가 없으므로 지운다.
        rows = [r for r in rows if r["ja"] != ja or r["ko"] or r["sizes"]]
        mains[ja] = ""
    else:
        if main == ja:
            sys.exit("같은 이름끼리는 묶을 수 없습니다.")
        if main not in mains:
            sys.exit(f"대표 이름 {main}이(가) 배우 정보에 없습니다.")
        if mains[main] != ja:
            main = mains[main] or main      # 대표는 항상 한 단계로 유지한다.
        if ja not in mains:
            rows.append({"ja": ja, "ko": "", "sizes": "", "used": "true",
                         "source": "(AvDict)", "original": "(AvDict)",
                         "updated": datetime.now().strftime("%Y-%m-%d %H:%M")})
        mains = {name: main if name == ja or old == ja else old for name, old in {**mains, ja: ""}.items()}
        mains[main] = ""
    for r in rows:
        r["main"] = mains[r["ja"]]
    common.write_csv_rows(rows)
