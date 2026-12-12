#ifndef MATEONE_FFI_H
#define MATEONE_FFI_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

char *mateone_version(void);
char *mateone_platform_info_json(void);
char *mateone_resolve_theme_json(const char *theme_id, const char *mode, const char *system_appearance);
char *mateone_translate_json(const char *locale, const char *key, const char *params_json);
char *mateone_eval_inbox_section_json(const char *task_json, const char *signals_json, int64_t now_ms);
char *mateone_validate_ghost_manifest_json(const char *manifest_json);
int32_t mateone_fuzzy_score_path(const char *query, const char *candidate);
char *mateone_compact_tool_result_json(const char *raw, uintptr_t max_bytes);
void mateone_free_string(char *ptr);

#ifdef __cplusplus
}
#endif

#endif /* MATEONE_FFI_H */
