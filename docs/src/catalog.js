import { guideURL } from './routes';
import {
  Scale,
  House,
  Layers,
  Users,
  Compass,
  Download,
  Monitor,
  SlidersHorizontal,
  Boxes,
  KeyRound,
  Laptop,
  Settings2,
  Wallet,
  SquareTerminal,
  Columns2,
  GitPullRequest,
  Workflow,
  Box,
  Package,
  Network,
  Database,
  LifeBuoy,
  History,
} from 'lucide-react';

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
const productMenus = { en: 'Meet MateOne', ja: '製品紹介', es: 'Conoce MateOne', ko: '제품 소개' };
const homeMenus = { en: 'Home', ja: 'ホーム', es: 'Inicio', ko: '홈' };
const topics = [
  ['home', House, 'start', '首页'],
  ['product', Layers, 'start', '产品介绍'],
  ['intro', Compass, 'start', '初次使用'],
  ['compare', Scale, 'start', '工具选型'],
  ['install', Download, 'start', '安装启动'],
  ['desktop', Monitor, 'start', '桌面应用'],
  ['settings', SlidersHorizontal, 'start', '连接设置'],
  ['models', Boxes, 'models', '模型接入'],
  ['provider', KeyRound, 'models', '接口配置'],
  ['local', Laptop, 'models', '本机工具'],
  ['manage', Settings2, 'models', '模型管理'],
  ['accounts', Wallet, 'models', '账号管理'],
  ['chat', SquareTerminal, 'workspace', '对话技巧'],
  ['arena', Columns2, 'workspace', '模型对比'],
  ['review', GitPullRequest, 'workspace', '代码审查'],
  ['orca', Network, 'workspace', '团队分工'],
  ['agents', Users, 'workspace', '定时任务'],
  ['workflow', Workflow, 'workspace', '流程审批'],
  ['blender-mcp', Box, 'workspace', 'Blender 3D'],
  ['packaging', Package, 'engineering', '桌面打包'],
  ['architecture', Network, 'engineering', '技术架构'],
  ['storage', Database, 'engineering', '本地数据'],
  ['help', LifeBuoy, 'support', '常见问题'],
  ['changelog', History, 'support', '更新日志'],
];
// Validate old share links without downloading the entire language bundle.
export function topicId(id) {
  return topics.some(([key]) => key === id) ? id : 'home';
}

// The static homepage only needs navigation labels and its own content.
export function homeGuide(pages) {
  return pages.map(({ id, title, menu, lead, sections, copy, script }) =>
    id === 'home' ? { id, title, menu, lead, sections, copy, script } : { id, title, menu },
  );
}

export function restoreHome(entries) {
  return entries.map((entry) => {
    const [, Icon, folder] = topics.find(([id]) => id === entry.id);
    return { ...entry, Icon, group: groups[folder] };
  });
}

const groups = { start: 2, models: 22, workspace: 3, engineering: 24, support: 4 };
export const sectionOrder = Object.values(groups);
// A single dynamic entry per language avoids one loader request per article.
const bundles = import.meta.glob('./guides/guide-*.js', { import: 'default' });

function parsePage(files, lang, [id, Icon, folder, label]) {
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
    Icon,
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

// Relative Markdown links also work when browsing the repository directly.
async function buildGuide(lang) {
  const files = await bundles['./guides/guide-' + lang + '.js']();
  const pages = topics.map((topic) => parsePage(files, lang, topic));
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
export function loadGuide(lang) {
  if (!guides.has(lang)) {
    guides.set(
      lang,
      buildGuide(lang).catch((error) => {
        guides.delete(lang);
        throw error;
      }),
    );
  }
  return guides.get(lang);
}
