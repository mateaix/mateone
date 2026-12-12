package vip.mate.mateone.ffi

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.Pointer

interface MateOneNative : Library {
    fun mateone_version(): Pointer
    fun mateone_platform_info_json(): Pointer
    fun mateone_resolve_theme_json(themeId: String?, mode: String?, systemAppearance: String?): Pointer
    fun mateone_translate_json(locale: String?, key: String?, paramsJson: String?): Pointer
    fun mateone_fuzzy_score_path(query: String, candidate: String): Int
    fun mateone_free_string(ptr: Pointer)

    companion object {
        val INSTANCE: MateOneNative = Native.load("mateone_ffi", MateOneNative::class.java)
    }
}

fun consumeJson(ptr: Pointer): String {
    return try {
        ptr.getString(0, "UTF-8")
    } finally {
        MateOneNative.INSTANCE.mateone_free_string(ptr)
    }
}

fun main() {
    val lib = MateOneNative.INSTANCE
    println("Version: ${consumeJson(lib.mateone_version())}")
    println("Platform: ${consumeJson(lib.mateone_platform_info_json())}")
    println("Theme: ${consumeJson(lib.mateone_resolve_theme_json("mateone-dark", "dark", "dark"))}")
    println("Fuzzy score: ${lib.mateone_fuzzy_score_path("dag", "WorkflowDagView.tsx")}")
}
