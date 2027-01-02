export interface MdastNodeLike {
  type?: string;
  value?: string;
  children?: MdastNodeLike[];
  [key: string]: unknown;
}

const PURE_BR_HTML_RE = /^(?:<br\s*\/?>\s*)+$/i;
const BR_TAG_RE = /<br\s*\/?>/gi;
const SKIP_CHILD_TYPES = new Set(['code', 'inlineCode']);

/**
 * Safely convert standalone `<br>` / `<br/>` / `<br />` HTML nodes into mdast `break` nodes.
 * Leaves code spans, code blocks, and all other HTML tags untouched (zero XSS surface).
 */
export function transformBreakHtmlNodes<T extends MdastNodeLike>(node: T): T {
  if (!node || typeof node !== 'object') return node;
  if (node.type && SKIP_CHILD_TYPES.has(node.type)) return node;
  if (!Array.isArray(node.children)) return node;

  const nextChildren: MdastNodeLike[] = [];
  let mutated = false;

  for (const child of node.children) {
    if (
      child &&
      child.type === 'html' &&
      typeof child.value === 'string' &&
      PURE_BR_HTML_RE.test(child.value.trim())
    ) {
      const matches = child.value.match(BR_TAG_RE);
      const count = matches ? Math.max(1, matches.length) : 1;
      for (let i = 0; i < count; i += 1) {
        nextChildren.push({ type: 'break' });
      }
      mutated = true;
      continue;
    }
    const transformed = transformBreakHtmlNodes(child);
    if (transformed !== child) mutated = true;
    nextChildren.push(transformed);
  }

  if (mutated) {
    node.children = nextChildren;
  }
  return node;
}

/**
 * Lightweight remark plugin that turns raw `<br>` / `<br/>` tags (frequently emitted
 * inside Markdown table cells) into real line-break nodes without enabling full rehypeRaw.
 */
export function remarkTableBreakTags() {
  return (tree: unknown) => {
    if (tree && typeof tree === 'object') {
      transformBreakHtmlNodes(tree as MdastNodeLike);
    }
  };
}
