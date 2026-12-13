import {
  Users,
  Compass,
  Download,
  SlidersHorizontal,
  Boxes,
  SquareTerminal,
  Columns2,
  GitPullRequest,
  Workflow,
  LifeBuoy,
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
    '文档|搜索文档|入门|使用工作台|帮助|本页目录|上一页|下一页|外观|暗黑|浅色|跟随系统|复制|已复制|没有找到相关内容|关闭|展开导航|语言|放大截图|返回顶部|本地模式实拍|复制失败，请手动复制',
  en: 'Docs|Search docs|Get started|Workspace|Help|On this page|Previous|Next|Appearance|Dark|Light|System|Copy|Copied|No results|Close|Open navigation|Language|Enlarge image|Back to top|Local mode screenshot|Select and copy manually',
  ja: 'ドキュメント|ドキュメントを検索|はじめに|ワークスペース|ヘルプ|このページの内容|前へ|次へ|外観|ダーク|ライト|システム|コピー|コピーしました|該当する記事はありません|閉じる|メニュー|言語|画像を拡大|トップへ|ローカルモードの画面|手動でコピーしてください',
  es: 'Documentación|Buscar en la guía|Primeros pasos|Espacio de trabajo|Ayuda|En esta página|Anterior|Siguiente|Apariencia|Oscuro|Claro|Sistema|Copiar|Copiado|Sin resultados|Cerrar|Abrir menú|Idioma|Ampliar imagen|Volver arriba|Captura del modo local|Copia el texto manualmente',
  ko: '문서|문서 검색|시작하기|작업 공간|도움말|이 페이지에서|이전|다음|화면 설정|다크|라이트|시스템|복사|복사됨|검색 결과 없음|닫기|메뉴 열기|언어|이미지 확대|맨 위로|로컬 모드 화면|직접 복사하세요',
};
const topics = [
  ['intro', Compass, 2],
  ['install', Download, 2],
  ['settings', SlidersHorizontal, 2],
  ['models', Boxes, 3],
  ['chat', SquareTerminal, 3],
  ['arena', Columns2, 3],
  ['review', GitPullRequest, 3],
  ['agents', Users, 3],
  ['workflow', Workflow, 3],
  ['help', LifeBuoy, 4],
];
const files = import.meta.glob('../content/*.md', { query: '?raw', import: 'default', eager: true });
export const guides = Object.fromEntries(
  Object.keys(languages).map((lang) => {
    const pages = files['../content/' + lang + '.md'].trim().split(/^# /m).slice(1);
    if (pages.length !== topics.length) throw Error('Incomplete guide: ' + lang);
    const topicsForLanguage = topics.map(([id, Icon, group], index) => {
      const [header, ...blocks] = pages[index].trim().split(/^## /m);
      const [title, ...lead] = header.trim().split('\n');
      const sections = blocks.map((block) => {
        const [heading, ...lines] = block.trim().split('\n');
        return { heading, body: lines.join('\n').trim() };
      });
      return { id, Icon, group, title, lead: lead.join('\n').trim(), sections };
    });
    // Keep ordinary Markdown links usable both in the repository and in the app.
    const anchors = new Map();
    function register(title, route) {
      const key = title
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-');
      anchors.set(key, route);
    }
    for (const page of topicsForLanguage) {
      const route = '#' + lang + '/' + page.id;
      register(page.title, route);
      page.sections.forEach(({ heading }, i) => register(heading, route + '/' + i));
    }
    function resolve(markdown) {
      return markdown
        .replaceAll('../public/screens/', './screens/')
        .replace(/\]\(#([^)]+)\)/g, (_, key) => {
          if (!anchors.has(key)) throw Error('Unknown section: ' + key);
          return '](' + anchors.get(key) + ')';
        });
    }
    for (const page of topicsForLanguage) {
      page.lead = resolve(page.lead);
      page.sections.forEach((section) => (section.body = resolve(section.body)));
    }
    return [lang, topicsForLanguage];
  }),
);
