CREATE TABLE IF NOT EXISTS "배우정보" (
    ja TEXT PRIMARY KEY NOT NULL DEFAULT '',
    ko TEXT NOT NULL DEFAULT '',
    sizes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    updated TEXT NOT NULL DEFAULT '',
    main TEXT NOT NULL DEFAULT '',
    생년월일 TEXT NOT NULL DEFAULT ''
);

-- ;;
CREATE TABLE IF NOT EXISTS "배우정보_변경이력" (
    id INTEGER PRIMARY KEY,
    ja TEXT NOT NULL,
    열 TEXT NOT NULL,
    "이전 값" TEXT NOT NULL,
    "새 값" TEXT NOT NULL,
    일시 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours'))
);

-- ;;
DROP TRIGGER IF EXISTS "배우정보_기록";

-- ;;
CREATE TRIGGER "배우정보_기록"
AFTER UPDATE ON "배우정보"
BEGIN
    INSERT INTO "배우정보_변경이력" (ja, 열, "이전 값", "새 값")
    SELECT NEW.ja, 'ko', OLD.ko, NEW.ko
    WHERE OLD.ko <> '' AND OLD.ko <> NEW.ko;
    INSERT INTO "배우정보_변경이력" (ja, 열, "이전 값", "새 값")
    SELECT NEW.ja, 'sizes', OLD.sizes, NEW.sizes
    WHERE OLD.sizes <> '' AND OLD.sizes <> NEW.sizes;
END;

-- ;;
-- 동기화: 배우 정보
CREATE INDEX IF NOT EXISTS "배우정보_대표검색" ON "배우 정보" (ja, used);

-- ;;
DROP TRIGGER IF EXISTS "배우정보_추가";

-- ;;
-- 동기화: 배우 정보
CREATE TRIGGER "배우정보_추가"
AFTER INSERT ON "배우 정보"
BEGIN
    INSERT INTO "배우정보" (ja, ko, sizes, source, updated, main, 생년월일)
    SELECT coalesce(ja, ''), coalesce(ko, ''), coalesce(sizes, ''), coalesce(source, ''), coalesce(updated, ''), coalesce(main, ''), coalesce(생년월일, '')
    FROM "배우 정보" AS r
    WHERE r.ja = NEW.ja
        AND trim(r.ja) <> ''
        -- 대표가 없을 때는 새 키만 채운다.
        AND (r.used = 'true' OR NOT EXISTS (SELECT 1 FROM "배우정보" WHERE ja = r.ja))
        AND r._r = (
            SELECT _r FROM "배우 정보" WHERE ja = r.ja
            ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1
        )
    ON CONFLICT (ja) DO UPDATE SET
        ko = coalesce(nullif(excluded.ko, ''), ko),
        sizes = coalesce(nullif(excluded.sizes, ''), sizes),
        source = coalesce(nullif(excluded.source, ''), source),
        updated = coalesce(nullif(excluded.updated, ''), updated),
        main = coalesce(nullif(excluded.main, ''), main),
        생년월일 = coalesce(nullif(excluded.생년월일, ''), 생년월일);
END;

-- ;;
DROP TRIGGER IF EXISTS "배우정보_수정";

-- ;;
-- 동기화: 배우 정보
CREATE TRIGGER "배우정보_수정"
AFTER UPDATE ON "배우 정보"
BEGIN
    INSERT INTO "배우정보" (ja, ko, sizes, source, updated, main, 생년월일)
    SELECT coalesce(ja, ''), coalesce(ko, ''), coalesce(sizes, ''), coalesce(source, ''), coalesce(updated, ''), coalesce(main, ''), coalesce(생년월일, '')
    FROM "배우 정보" AS r
    WHERE r.ja IN (OLD.ja, NEW.ja)
        AND trim(r.ja) <> ''
        -- 대표가 없을 때는 새 키만 채운다.
        AND (r.used = 'true' OR NOT EXISTS (SELECT 1 FROM "배우정보" WHERE ja = r.ja))
        AND r._r = (
            SELECT _r FROM "배우 정보" WHERE ja = r.ja
            ORDER BY coalesce(used, '') = 'true' DESC, _r LIMIT 1
        )
    ON CONFLICT (ja) DO UPDATE SET
        ko = coalesce(nullif(excluded.ko, ''), ko),
        sizes = coalesce(nullif(excluded.sizes, ''), sizes),
        source = coalesce(nullif(excluded.source, ''), source),
        updated = coalesce(nullif(excluded.updated, ''), updated),
        main = coalesce(nullif(excluded.main, ''), main),
        생년월일 = coalesce(nullif(excluded.생년월일, ''), 생년월일);
    -- 빈 값은 위에서 무시하므로, 대표를 바꾸거나 묶음을 풀어 main을 비운 것은 따로 반영한다.
    UPDATE "배우정보" SET main = ''
    WHERE ja = NEW.ja AND main <> '' AND coalesce(OLD.main, '') <> '' AND coalesce(NEW.main, '') = ''
        AND NOT EXISTS (SELECT 1 FROM "배우 정보" WHERE ja = NEW.ja AND coalesce(main, '') <> '');
END;

-- ;;
-- 동기화: 배우 정보
-- 처음에는 키마다 첫 줄만 넣는다.
INSERT OR IGNORE INTO "배우정보" (ja, ko, sizes, source, updated, main, 생년월일)
SELECT coalesce(ja, ''), coalesce(ko, ''), coalesce(sizes, ''), coalesce(source, ''), coalesce(updated, ''), coalesce(main, ''), coalesce(생년월일, '')
FROM "배우 정보"
WHERE trim(coalesce(ja, '')) <> ''
ORDER BY coalesce(used, '') = 'true' DESC, _r;

-- ;;
CREATE TABLE IF NOT EXISTS "작품정보" (
    품번 TEXT PRIMARY KEY NOT NULL DEFAULT '',
    "한국어 제목" TEXT NOT NULL DEFAULT '',
    "일본어 제목" TEXT NOT NULL DEFAULT '',
    배우 TEXT NOT NULL DEFAULT '',
    발매일 TEXT NOT NULL DEFAULT '',
    쓰리사이즈 TEXT NOT NULL DEFAULT ''
);

-- ;;
CREATE TABLE IF NOT EXISTS "작품정보_변경이력" (
    id INTEGER PRIMARY KEY,
    품번 TEXT NOT NULL,
    열 TEXT NOT NULL,
    "이전 값" TEXT NOT NULL,
    "새 값" TEXT NOT NULL,
    일시 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now', '+9 hours'))
);

-- ;;
DROP TRIGGER IF EXISTS "작품정보_기록";

-- ;;
CREATE TRIGGER "작품정보_기록"
AFTER UPDATE ON "작품정보"
BEGIN
    INSERT INTO "작품정보_변경이력" (품번, 열, "이전 값", "새 값")
    SELECT NEW.품번, '한국어 제목', OLD."한국어 제목", NEW."한국어 제목"
    WHERE OLD."한국어 제목" <> '' AND OLD."한국어 제목" <> NEW."한국어 제목";
    INSERT INTO "작품정보_변경이력" (품번, 열, "이전 값", "새 값")
    SELECT NEW.품번, '일본어 제목', OLD."일본어 제목", NEW."일본어 제목"
    WHERE OLD."일본어 제목" <> '' AND OLD."일본어 제목" <> NEW."일본어 제목";
    INSERT INTO "작품정보_변경이력" (품번, 열, "이전 값", "새 값")
    SELECT NEW.품번, '배우', OLD.배우, NEW.배우
    WHERE OLD.배우 <> '' AND OLD.배우 <> NEW.배우;
END;

-- ;;
DROP TRIGGER IF EXISTS "작품정보_추가";

-- ;;
-- 동기화: 작품 목록
CREATE TRIGGER "작품정보_추가"
AFTER INSERT ON "작품 목록"
WHEN trim(coalesce(NEW.품번, '')) <> ''
BEGIN
    INSERT INTO "작품정보" (품번, "한국어 제목", "일본어 제목", 배우, 발매일, 쓰리사이즈)
    VALUES (coalesce(NEW.품번, ''), coalesce(NEW."한국어 제목", ''), coalesce(NEW."일본어 제목", ''), coalesce(NEW.배우, ''), coalesce(NEW.발매일, ''), coalesce(NEW.쓰리사이즈, ''))
    ON CONFLICT (품번) DO UPDATE SET
        "한국어 제목" = coalesce(nullif(excluded."한국어 제목", ''), "한국어 제목"),
        "일본어 제목" = coalesce(nullif(excluded."일본어 제목", ''), "일본어 제목"),
        배우 = coalesce(nullif(excluded.배우, ''), 배우),
        발매일 = coalesce(nullif(excluded.발매일, ''), 발매일),
        쓰리사이즈 = coalesce(nullif(excluded.쓰리사이즈, ''), 쓰리사이즈);
END;

-- ;;
DROP TRIGGER IF EXISTS "작품정보_수정";

-- ;;
-- 동기화: 작품 목록
CREATE TRIGGER "작품정보_수정"
AFTER UPDATE ON "작품 목록"
WHEN trim(coalesce(NEW.품번, '')) <> ''
BEGIN
    INSERT INTO "작품정보" (품번, "한국어 제목", "일본어 제목", 배우, 발매일, 쓰리사이즈)
    VALUES (coalesce(NEW.품번, ''), coalesce(NEW."한국어 제목", ''), coalesce(NEW."일본어 제목", ''), coalesce(NEW.배우, ''), coalesce(NEW.발매일, ''), coalesce(NEW.쓰리사이즈, ''))
    ON CONFLICT (품번) DO UPDATE SET
        "한국어 제목" = coalesce(nullif(excluded."한국어 제목", ''), "한국어 제목"),
        "일본어 제목" = coalesce(nullif(excluded."일본어 제목", ''), "일본어 제목"),
        배우 = coalesce(nullif(excluded.배우, ''), 배우),
        발매일 = coalesce(nullif(excluded.발매일, ''), 발매일),
        쓰리사이즈 = coalesce(nullif(excluded.쓰리사이즈, ''), 쓰리사이즈);
END;

-- ;;
-- 동기화: 작품 목록
-- 처음에는 키마다 첫 줄만 넣는다.
INSERT OR IGNORE INTO "작품정보" (품번, "한국어 제목", "일본어 제목", 배우, 발매일, 쓰리사이즈)
SELECT coalesce(품번, ''), coalesce("한국어 제목", ''), coalesce("일본어 제목", ''), coalesce(배우, ''), coalesce(발매일, ''), coalesce(쓰리사이즈, '')
FROM "작품 목록"
WHERE trim(coalesce(품번, '')) <> ''
ORDER BY _r DESC;
