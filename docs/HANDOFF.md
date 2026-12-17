# 다른 PC에 넘기는 할 일

맥과 윈도우의 Claude가 주고받는 파일입니다. 자기 PC 몫만 하고, 끝난 일은 지워서 `main`에 커밋·푸시합니다. 모두 끝나면 파일을 지웁니다. 토큰과 `.env` 내용은 적지 않습니다.

## 윈도우가 할 일

이 PC는 보기 전용이므로 수집은 하지 않습니다(`docs/windows-viewer.md`). `<AvDict 저장소>`는 윈도우의 AvDict 폴더로 바꿔 씁니다.

### 1. 새 코드 받고 서버 다시 켜기

```powershell
cd "<AvDict 저장소>"
git status --short
git checkout main
git pull
.\start-web.cmd
```

- 커밋하지 않은 변경이 나오면 `git pull` 전에 확인합니다. 서버가 이미 켜져 있으면 `start-web.cmd`가 끄고 새로 켭니다.
- 바뀐 점
  - JAV 포털에 **가슴** 메뉴가 생겼습니다.
  - 가슴 사진 경로가 `data/feed/actors/<배우 일본어명>/breast/{chest,face,gallery/<품번>}/`로 바뀌었습니다.
  - 작품 사진 일부가 `data/feed/works/<품번>/pictures/`에 추가되었습니다.
- DB(Turso)는 맥과 함께 쓰므로 따로 할 일이 없습니다.
- 확인: 서버 창에 "보기 전용 PC" 줄이 나오고, 포털 왼쪽 메뉴에 **가슴**이 있다.

### 2. 이미지 동기화 확인(Syncthing, 맥 → 윈도우)

사용자는 양쪽에 설정해 두었다고 했지만, 윈도우 쪽 상태는 맥에서 확인하지 못했습니다. 프로그램 설치와 기기 승인은 사용자가 직접 합니다.

Syncthing 화면(보통 http://127.0.0.1:8384)에서 사용자와 함께 확인합니다.

| 항목 | 맞는 값 |
|---|---|
| 윈도우 폴더 경로 | `<AvDict 저장소>\data\feed` |
| 윈도우 폴더 종류 | 받기만(Receive Only) |
| 맥 폴더 경로 | `~/Projects/macAvDict/data/feed` |
| 맥 폴더 종류 | 보내기만(Send Only) |

`data\feed` 바로 아래에 `kone.gg`, `actors`, `works`가 있어야 합니다. `data\feed\feed`처럼 겹치면 경로 설정이 잘못된 것입니다.

```powershell
cd "<AvDict 저장소>"
Get-ChildItem data\feed -Directory | Select-Object Name
Test-Path data\feed\feed   # False여야 함
$f = Get-ChildItem data\feed -Recurse -File | Where-Object FullName -notlike '*\.stfolder\*' | Measure-Object Length -Sum
"{0}개, {1:N2} GiB" -f $f.Count, ($f.Sum / 1GB)
```

맥 기준(2026-12-18 01:04): **7,951개, 3.59 GiB**(`.stfolder` 제외, `du -sh`로는 3.6G). 맥이 수집하면 늘어나므로 이보다 조금 많아도 정상입니다.

주의:

- 새 파일은 두 PC가 함께 켜져 있을 때만 넘어옵니다. 수가 모자라면 먼저 맥이 켜져 있는지와 Syncthing 진행률을 봅니다.
- 이미지 폴더를 git이나 클라우드에 올리지 않습니다. GitHub 정책 위반으로 계정이 정지될 수 있습니다.
- `data/image-backup`은 같은 이미지의 사본이라 공유하지 않습니다.
- 윈도우 서버는 화면에 띄울 파일이 없으면 DB `이미지` 표의 원본 주소에서 받아 `data\feed`에 저장합니다. 그래서 Syncthing에 "로컬 변경"이 보일 수 있지만, 맥 원본에는 영향이 없습니다.
- 가슴 사진은 `이미지` 표가 아니라 `가슴_이미지` 표에 있어 이렇게 채워지지 않습니다. 동기화로만 옵니다.

### 3. 화면에서 이미지 확인

2번 동기화가 끝난 뒤 JAV 포털에서 글(홈 피드·탐색), **배우**, **가슴** 화면을 열어 이미지가 나오는지 봅니다. 가슴은 배우 한 명을 눌러 상세 사진까지 봅니다.

빈 이미지가 있으면 주소(`/feed/...`)와 그 파일이 있는지를 아래 `## 맥이 할 일`에 적어 넘깁니다. 주소에 `%E3...`처럼 바뀐 글자가 있어도 아래 명령이 풀어 줍니다.

```powershell
cd "<AvDict 저장소>"
$u = '/feed/...'   # 빈 이미지의 주소
Test-Path -LiteralPath ('data' + [uri]::UnescapeDataString($u).Replace('/', '\'))
```

## 맥이 할 일

### 1. `SHEETS_URL`을 지울지 사용자에게 묻기

- 때: 윈도우가 보기 전용으로 바꾼 날(2026-12-17)부터 며칠 써 본 뒤
- 내용과 먼저 할 일: `docs/turso-migration-plan.md` 6장 표의 I
