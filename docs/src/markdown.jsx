import { memo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const plugins = [remarkGfm];
export const Markdown = memo(function Markdown(props) {
  return <ReactMarkdown {...props} remarkPlugins={plugins} />;
});
