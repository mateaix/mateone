import { guideURL } from './routes';

export const languages = {
  'zh-CN': '简体中文',
  en: 'English',
  ja: '日本語',
  es: 'Español',
  ko: '한국어',
};

export const labels = {
  'zh-CN':
    '文档中心|搜索文档|快速入门|日常使用|使用帮助|本页目录|上一页|下一页|外观|暗黑|浅色|跟随系统|复制|已复制|没有找到相关内容|关闭|展开导航|语言|放大截图|返回顶部|示例界面|复制失败，请手动复制|模型配置|源代码仓库|工程指南',
  en: 'Docs|Search docs|Get started|Workspace|Help|On this page|Previous|Next|Appearance|Dark|Light|System|Copy|Copied|No results|Close|Open navigation|Language|Enlarge image|Back to top|Example screen|Select and copy manually|Model setup|Source repository|Engineering',
  ja: 'ドキュメント|ドキュメントを検索|はじめに|ワークスペース|ヘルプ|このページの内容|前へ|次へ|外観|ダーク|ライト|システム|コピー|コピーしました|該当する記事はありません|閉じる|メニュー|言語|画像を拡大|トップへ|画面例|手動でコピーしてください|モデル設定|ソースコード|開発ガイド',
  es: 'Documentación|Buscar en la guía|Primeros pasos|Espacio de trabajo|Ayuda|En esta página|Anterior|Siguiente|Apariencia|Oscuro|Claro|Sistema|Copiar|Copiado|Sin resultados|Cerrar|Abrir menú|Idioma|Ampliar imagen|Volver arriba|Pantalla de ejemplo|Copia el texto manualmente|Configurar modelos|Repositorio de código|Guía técnica',
  ko: '문서|문서 검색|시작하기|작업 공간|도움말|이 페이지에서|이전|다음|화면 설정|다크|라이트|시스템|복사|복사됨|검색 결과 없음|닫기|메뉴 열기|언어|이미지 확대|맨 위로|화면 예시|직접 복사하세요|모델 설정|소스 저장소|개발 가이드',
};

export const productMenus = { en: 'Meet MateOne', ja: '製品紹介', es: 'Conoce MateOne', ko: '제품 소개' };
export const homeMenus = { en: 'Home', ja: 'ホーム', es: 'Inicio', ko: '홈' };

export const topicsMeta = [
  ['home', 'start', '首页'],
  ['product', 'start', '产品介绍'],
  ['intro', 'start', '初次使用'],
  ['compare', 'start', '工具选型'],
  ['install', 'start', '安装启动'],
  ['desktop', 'start', '桌面应用'],
  ['settings', 'start', '连接设置'],
  ['models', 'models', '模型接入'],
  ['provider', 'models', '接口配置'],
  ['local', 'models', '本机工具'],
  ['manage', 'models', '模型管理'],
  ['accounts', 'models', '账号管理'],
  ['chat', 'workspace', '对话技巧'],
  ['arena', 'workspace', '模型对比'],
  ['review', 'workspace', '代码审查'],
  ['orca', 'workspace', '团队分工'],
  ['agents', 'workspace', '定时任务'],
  ['workflow', 'workspace', '流程审批'],
  ['blender-mcp', 'workspace', 'Blender 3D'],
  ['packaging', 'engineering', '桌面打包'],
  ['architecture', 'engineering', '技术架构'],
  ['storage', 'engineering', '本地数据'],
  ['help', 'support', '常见问题'],
  ['changelog', 'support', '更新日志'],
];

export const groups = { start: 2, models: 22, workspace: 3, engineering: 24, support: 4 };
export const sectionOrder = Object.values(groups);

export function topicId(id) {
  return topicsMeta.some(([key]) => key === id) ? id : 'home';
}

const bundles = import.meta.glob('./guides/guide-*.js', { import: 'default' });

function parsePage(files, lang, [id, folder, label]) {
  const path = folder + '/' + id + '.md';
  const source = files['../../content/' + lang + '/' + path];
  if (!source?.startsWith('# ')) throw Error('Missing article or title: ' + lang + '/' + path);
  const [header, ...blocks] = source.trim().split(/^## /m);
  const [title, ...lead] = header.slice(2).trim().split('\n');
  const sections = blocks.map((block) => {
    const [heading, ...lines] = block.trim().split('\n');
    return { heading, body: lines.join('\n').trim() };
  });
  return {
    id,
    path,
    group: groups[folder],
    title,
    menu:
      lang === 'zh-CN'
        ? label
        : id === 'home'
          ? homeMenus[lang]
          : id === 'product'
            ? productMenus[lang]
            : title,
    lead: lead.join('\n').trim(),
    sections,
  };
}

function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
    .replaceAll(' ', '-');
}

async function buildGuideData(lang) {
  const files = await bundles['./guides/guide-' + lang + '.js']();
  const pages = topicsMeta.map((topic) => parsePage(files, lang, topic));
  for (const page of pages) {
    const base = new URL(page.path, 'https://docs.invalid/');
    function resolve(markdown) {
      return markdown
        .replaceAll('../../../public/', './')
        .replace(/\]\(((?!https?:\/\/)[^)\s]+\.md(?:#[^)]+)?|#[^)]+)\)/g, (_, href) => {
          const url = new URL(href, base);
          const target = pages.find((p) => '/' + p.path === url.pathname);
          if (!target) throw Error('Broken article link in ' + page.path + ': ' + href);
          const route = guideURL(lang, target.id);
          if (!url.hash) return '](' + route + ')';
          const key = decodeURIComponent(url.hash.slice(1));
          const i = target.sections.findIndex((s) => slug(s.heading) === key);
          if (i < 0) throw Error('Unknown heading in ' + target.path + ': ' + key);
          return '](' + guideURL(lang, target.id, i) + ')';
        });
    }
    page.lead = resolve(page.lead);
    page.sections.forEach((section) => (section.body = resolve(section.body)));
  }
  return pages;
}

const guides = new Map();
export function loadGuideData(lang) {
  if (!guides.has(lang)) {
    guides.set(
      lang,
      buildGuideData(lang).catch((error) => {
        guides.delete(lang);
        throw error;
      }),
    );
  }
  return guides.get(lang);
}
