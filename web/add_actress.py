"""folder-renamer에 없는 배우를 actress_sizes.csv에 '이름만' 행으로 추가한다.

사용: python3 add_actress.py <folder-renamer 경로> <일본어명> <한국어명>
folder-renamer의 common.py로 잠그고 저장하므로 그쪽 프로그램과 동시에 써도 안전하다.
사이즈를 모르는 배우는 actresses.json이 아니라 CSV에만 두는 것이 folder-renamer의 규칙이다.
"""
import sys
from datetime import datetime

folder, ja, ko = sys.argv[1:]
sys.dont_write_bytecode = True
sys.path.insert(0, folder)
import common  # noqa: E402

with common.file_lock(common.ACTRESS_SIZES_CSV):
    rows = common.read_csv_rows()
    if ja not in {r["ja"] for r in rows} and ja not in common.load_json(common.ACTRESS_DB_FILE):
        rows.append({"ja": ja, "ko": ko, "sizes": "", "used": "true",
                     "source": "(AvDict)", "original": "(AvDict)",
                     "updated": datetime.now().strftime("%Y-%m-%d %H:%M")})
        common.write_csv_rows(rows)
