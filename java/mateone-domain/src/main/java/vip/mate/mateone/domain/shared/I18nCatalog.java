package vip.mate.mateone.domain.shared;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

public final class I18nCatalog {

    private static final Map<String, Map<LocaleCode, String>> MESSAGES = new LinkedHashMap<>();

    static {
        register("app.tagline",
                "MateOne — Multi-platform AI Agent Workspace",
                "MateOne —— 多端 AI Agent 工作空间",
                "MateOne — マルチプラットフォーム AI エージェントワークスペース",
                "MateOne — Espacio de trabajo de agentes IA multiplataforma",
                "MateOne — 멀티 플랫폼 AI 에이전트 워크스페이스");
        register("auth.welcome",
                "Welcome back, {name}",
                "欢迎回来，{name}",
                "おかえりなさい、{name}",
                "Bienvenido de nuevo, {name}",
                "다시 오신 것을 환영합니다, {name}님");
        register("auth.invalid_credentials",
                "Invalid username or password",
                "用户名或密码错误",
                "ユーザー名またはパスワードが正しくありません",
                "Usuario o contraseña inválidos",
                "사용자 이름 또는 비밀번호가 올바르지 않습니다");
        register("auth.username_taken",
                "Username or email is already registered",
                "用户名或邮箱已被注册",
                "ユーザー名またはメールアドレスは既に登録されています",
                "El usuario o correo ya está registrado",
                "이미 등록된 사용자 이름 또는 이메일입니다");
        register("auth.unauthorized",
                "Authentication required",
                "需要登录认证",
                "認証が必要です",
                "Se requiere autenticación",
                "로그인이 필요합니다");
        register("auth.local_skip_label",
                "Continue locally without account (Skip Login)",
                "跳过登录（使用本机模式）",
                "ログインをスキップ（ローカルモード）",
                "Continuar localmente sin cuenta (Omitir inicio)",
                "로그인 건너뛰기 (로컬 모드)");
        register("theme.dark_mode", "Dark Mode", "暗黑模式", "ダークモード", "Modo oscuro", "다크 모드");
        register("theme.light_mode", "Light Mode", "浅色模式", "ライトモード", "Modo claro", "라이트 모드");
        register("theme.system_mode", "Follow System", "跟随系统", "システムに合わせる", "Seguir al sistema", "시스템 설정 따름");
        register("inbox.section.inbox", "Inbox", "待处理", "受信トレイ", "Bandeja", "받은함");
        register("inbox.section.working", "Working", "进行中", "作業中", "En curso", "진행 중");
        register("inbox.section.snoozed", "Snoozed", "稍后处理", "スヌーズ中", "Pospuesto", "다시 알림");
        register("inbox.section.archived", "Archived", "已归档", "アーカイブ済み", "Archivado", "보관됨");
        register("error.ok", "OK", "成功", "成功", "Aceptar", "성공");
        register("error.bad_request",
                "Invalid request payload",
                "请求参数无效",
                "リクエストの形式が無効です",
                "Solicitud no válida",
                "잘못된 요청 형식입니다");
        register("error.forbidden",
                "Permission denied",
                "无权访问该资源",
                "アクセス権限がありません",
                "Permiso denegado",
                "접근 권한이 없습니다");
        register("error.not_found",
                "Requested resource was not found",
                "请求的资源不存在",
                "指定されたリソースが見つかりません",
                "No se encontró el recurso solicitado",
                "요청한 리소스를 찾을 수 없습니다");
        register("error.conflict",
                "Resource state conflict",
                "资源状态冲突",
                "リソース状態の競合",
                "Conflicto de estado del recurso",
                "리소스 상태 충돌이 발생했습니다");
        register("error.rate_limited",
                "Rate limit exceeded, please retry shortly",
                "请求过于频繁，请稍后重试",
                "レート制限を超えました。しばらくしてから再試行してください",
                "Límite de velocidad excedido, inténtelo pronto",
                "요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요");
        register("error.internal",
                "Internal server error",
                "服务器内部错误",
                "サーバー内部エラー",
                "Error interno del servidor",
                "내부 서버 오류가 발생했습니다");
        register("error.upstream",
                "Upstream runtime service unavailable",
                "上游运行时服务暂不可用",
                "上流ランタイムサービスが利用できません",
                "Servicio upstream no disponible",
                "업스트림 런타임 서비스를 사용할 수 없습니다");
    }

    private I18nCatalog() {
    }

    private static void register(String key, String en, String zhCn, String ja, String es, String ko) {
        Map<LocaleCode, String> row = new LinkedHashMap<>();
        row.put(LocaleCode.EN, en);
        row.put(LocaleCode.ZH_CN, zhCn);
        row.put(LocaleCode.JA, ja);
        row.put(LocaleCode.ES, es);
        row.put(LocaleCode.KO, ko);
        MESSAGES.put(key, Collections.unmodifiableMap(row));
    }

    public static String translate(LocaleCode locale, String key, Map<String, String> params) {
        LocaleCode resolved = locale == null ? LocaleCode.EN : locale;
        Map<LocaleCode, String> row = MESSAGES.get(key);
        String template = key;
        if (row != null) {
            String candidate = row.get(resolved);
            if (candidate == null || candidate.isBlank()) {
                candidate = row.get(LocaleCode.EN);
            }
            if (candidate != null) {
                template = candidate;
            }
        }
        if (params != null && !params.isEmpty()) {
            for (Map.Entry<String, String> e : params.entrySet()) {
                template = template.replace("{" + e.getKey() + "}", e.getValue());
            }
        }
        return template;
    }

    public static String translate(LocaleCode locale, String key) {
        return translate(locale, key, Map.of());
    }

    public static Map<String, String> bundle(LocaleCode locale) {
        Map<String, String> out = new LinkedHashMap<>();
        for (String key : MESSAGES.keySet()) {
            out.put(key, translate(locale, key));
        }
        return Collections.unmodifiableMap(out);
    }
}
