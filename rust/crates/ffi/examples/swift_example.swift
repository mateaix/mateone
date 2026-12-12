import Foundation

// Bridging Header includes: #include "mateone.h"
// Link with: libmateone_ffi.a (macOS / iOS XCFramework)

func consumeCString(_ ptr: UnsafeMutablePointer<CChar>?) -> String {
    guard let ptr else { return "" }
    defer { mateone_free_string(ptr) }
    return String(cString: ptr)
}

let version = consumeCString(mateone_version())
let platformInfo = consumeCString(mateone_platform_info_json())
let resolvedTheme = consumeCString(
    mateone_resolve_theme_json("mateone-dark", "dark", "dark")
)
let greeting = consumeCString(
    mateone_translate_json("en", "app.tagline", nil)
)

print("MateOne Core Version: \(version)")
print("Platform Info: \(platformInfo)")
print("Theme CSS JSON: \(resolvedTheme)")
print("Greeting: \(greeting)")
