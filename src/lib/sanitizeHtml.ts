/**
 * Sanitizes untrusted HTML (such as incoming email bodies) before rendering with dangerouslySetInnerHTML.
 * Removes executable tags, inline event handlers, and dangerous URI schemes.
 */
export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  let html = rawHtml;

  // 1. Remove dangerous container tags and their contents
  const blockedPairedTags = [
    'script',
    'iframe',
    'object',
    'embed',
    'applet',
    'noscript',
    'template',
    'svg',
    'math',
    'form',
  ];
  for (const tag of blockedPairedTags) {
    const pairRegex = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    html = html.replace(pairRegex, '');
    const selfRegex = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    html = html.replace(selfRegex, '');
  }

  // 2. Remove dangerous standalone tags
  html = html.replace(/<\/?(meta|base|link|frame|frameset)\b[^>]*>/gi, '');

  // 3. Remove HTML comments that could hide conditional/obfuscated payloads
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // 4. Strip inline event handlers (on*) with double quotes, single quotes, or unquoted values
  html = html.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // 5. Strip srcdoc attributes
  html = html.replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // 6. Neutralize javascript:, vbscript:, and dangerous data: URIs in href/src/action/formaction/poster/background
  html = html.replace(
    /(\b(?:href|src|action|formaction|poster|background)\s*=\s*)(["']?)([\s\S]*?)\2(?=\s|>|\/)/gi,
    (full, prefix, quote, rawVal) => {
      const normalized = String(rawVal)
        .replace(/[\u0000-\u001f\u007f\s]+/g, '')
        .toLowerCase();
      if (
        normalized.startsWith('javascript:') ||
        normalized.startsWith('vbscript:') ||
        (normalized.startsWith('data:') && !normalized.startsWith('data:image/'))
      ) {
        return `${prefix}${quote}#${quote}`;
      }
      return full;
    }
  );

  // 7. Neutralize CSS expression() and url(javascript:...) inside style attributes or <style> blocks
  html = html.replace(/expression\s*\([^)]*\)/gi, 'none');
  html = html.replace(/url\s*\(\s*(['"]?)\s*(?:javascript|vbscript):[^)]*\)/gi, 'none');

  return html;
}
