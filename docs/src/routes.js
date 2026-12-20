// Keep the original hash URLs in development and accept them in published builds.
export function guideURL(lang, id, section = '') {
  if (import.meta.env.DEV && !import.meta.env.SSR) {
    return '#' + lang + '/' + id + (section === '' ? '' : '/' + section);
  }
  return './' + lang + '-' + id + '.html' + (section === '' ? '' : '#part-' + section);
}
