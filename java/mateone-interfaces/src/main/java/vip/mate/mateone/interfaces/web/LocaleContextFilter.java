package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import vip.mate.mateone.domain.shared.LocaleCode;

import java.io.IOException;

@Component
@Order(1)
public class LocaleContextFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        try {
            String queryLocale = request.getParameter("locale");
            LocaleCode locale = (queryLocale != null && !queryLocale.isBlank())
                    ? LocaleCode.fromCode(queryLocale)
                    : LocaleCode.fromAcceptLanguage(request.getHeader("Accept-Language"));
            LocaleContext.set(locale);
            response.setHeader("Content-Language", locale.code());
            filterChain.doFilter(request, response);
        } finally {
            LocaleContext.clear();
        }
    }
}
