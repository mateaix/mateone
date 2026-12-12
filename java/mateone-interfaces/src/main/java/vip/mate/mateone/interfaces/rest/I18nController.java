package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.domain.shared.I18nCatalog;
import vip.mate.mateone.domain.shared.LocaleCode;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.LocaleContext;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/i18n")
public class I18nController {

    public record LocaleDto(String code, String displayName, boolean primary) {
    }

    public record MessagesBundleDto(String locale, String primaryLocale, Map<String, String> messages) {
    }

    @GetMapping("/locales")
    public ApiResponse<List<LocaleDto>> listLocales() {
        List<LocaleDto> list = Arrays.stream(LocaleCode.supported())
                .map(l -> new LocaleDto(l.code(), l.displayName(), l.isPrimary()))
                .toList();
        return ApiResponse.ok(list);
    }

    @GetMapping("/messages")
    public ApiResponse<MessagesBundleDto> getMessages(@RequestParam(required = false) String locale) {
        LocaleCode resolved = (locale != null && !locale.isBlank())
                ? LocaleCode.fromCode(locale)
                : LocaleContext.get();
        return ApiResponse.ok(new MessagesBundleDto(
                resolved.code(),
                LocaleCode.EN.code(),
                I18nCatalog.bundle(resolved)
        ));
    }
}
