package local.javer.portal

import java.io.File
import java.io.IOException
import java.text.Normalizer

const val DATA_FILE = "_portal/portal.json"

// 화면에 내줄 파일 종류. 여기 없는 확장자는 /img/로 읽지 못한다.
private val MEDIA = mapOf(
    "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "png" to "image/png", "webp" to "image/webp",
    "gif" to "image/gif", "avif" to "image/avif", "bmp" to "image/bmp", "mp4" to "video/mp4",
)

fun mediaType(path: String): String? = MEDIA[path.substringAfterLast('.', "").lowercase()]

// 기준 경로 안의 파일만 찾는다. 「..」나 심볼릭 링크로 밖을 가리키면 null. 파일은 읽기만 한다.
fun findFile(base: String, relative: String): File? = try {
    val root = File(base).canonicalFile
    // 맥에서 온 한글·일본어 이름은 글자 모양이 같아도 NFD일 수 있어, 적힌 그대로 없으면 NFC로 한 번 더 찾는다.
    setOf(relative, Normalizer.normalize(relative, Normalizer.Form.NFC))
        .map { File(root, it).canonicalFile }
        .firstOrNull { it.path.startsWith(root.path + File.separator) && it.isFile && it.canRead() }
} catch (_: IOException) {
    null
}

// Range 머리글(bytes=시작-끝) → 파일 안의 범위. 모르는 모양이거나 범위가 파일 밖이면 null
fun rangeOf(header: String, size: Long): LongRange? {
    val (from, to) = Regex("""bytes=(\d*)-(\d*)""").matchEntire(header.trim())?.destructured ?: return null
    val last = size - 1
    val range = if (from.isEmpty()) {
        maxOf(0L, size - (to.toLongOrNull() ?: return null))..last
    } else {
        (from.toLongOrNull() ?: return null)..minOf(to.toLongOrNull() ?: last, last)
    }
    return range.takeUnless { it.isEmpty() }
}
