export interface AiFormattedBlock {
  type: 'heading' | 'bullet' | 'numbered' | 'paragraph';
  text: string;
  label?: string;
  numberPrefix?: string;
}

function stripInlineMarkdown(input: string): string {
  let out = input;

  // Links markdown [texto](url) -> texto (url)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, '$1 ($2)');

  // Negrito / itálico / código inline repetidos (até 3 passagens para aninhamento)
  for (let i = 0; i < 3; i += 1) {
    out = out
      .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
      .replace(/__([^_\n]+?)__/g, '$1')
      .replace(/`([^`\n]+?)`/g, '$1')
      .replace(/\*([^*\n]+?)\*/g, '$1');
  }

  // Remover quaisquer asteriscos ou crases soltos e normalizar travessões para hífen simples
  out = out.replace(/\*+/g, '').replace(/`+/g, '').replace(/[\u2014\u2013]/g, '-');

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?::?-{2,}:?\s*\|?)?$/.test(trimmed);
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => stripInlineMarkdown(cell.trim()));
}

/**
 * Converte respostas com Markdown bruto (tabelas, **, *, ###, ---, `) em texto limpo e estruturado.
 */
export function formatPlainAiText(raw: string): string {
  const normalized = String(raw || '')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!normalized) return '';

  const lines = normalized.split('\n');
  const outputLines: string[] = [];
  let activeTableHeaders: string[] | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      activeTableHeaders = null;
      if (outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      continue;
    }

    // Regras horizontais (---, ***, ___)
    if (/^[-*_]{3,}$/.test(trimmed)) {
      activeTableHeaders = null;
      if (outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
      continue;
    }

    // Separador de tabela markdown (|------|------|)
    if (isMarkdownTableSeparator(trimmed)) {
      continue;
    }

    // Linha de tabela markdown (| col1 | col2 |)
    if (trimmed.startsWith('|') && trimmed.includes('|', 1)) {
      const cells = splitTableCells(trimmed);
      const nextTrimmed = (lines[i + 1] || '').trim();

      if (isMarkdownTableSeparator(nextTrimmed)) {
        activeTableHeaders = cells;
        continue;
      }

      const nonEmptyCells = cells.filter(Boolean);
      if (nonEmptyCells.length === 0) continue;

      if (nonEmptyCells.length >= 2) {
        const title = nonEmptyCells[0];
        const details: string[] = [];
        for (let c = 1; c < cells.length; c += 1) {
          const val = cells[c];
          if (!val) continue;
          const hdr = activeTableHeaders?.[c];
          details.push(hdr && !hdr.toLowerCase().includes('área') ? `${hdr}: ${val}` : val);
        }
        outputLines.push(`- ${title}: ${details.join(' | ')}`);
      } else {
        outputLines.push(`- ${nonEmptyCells[0]}`);
      }
      continue;
    }

    activeTableHeaders = null;

    // Cabeçalhos (#, ##, ###)
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      const cleanHeading = stripInlineMarkdown(headingMatch[1]).replace(/[:]+$/, '');
      if (cleanHeading) {
        if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
          outputLines.push('');
        }
        outputLines.push(`${cleanHeading}:`);
      }
      continue;
    }

    // Bullets com *, • ou -
    const bulletMatch = trimmed.match(/^(?:\*+|•|-)\s+(.+)$/);
    if (bulletMatch) {
      const cleanItem = stripInlineMarkdown(bulletMatch[1]);
      if (cleanItem) {
        outputLines.push(`- ${cleanItem}`);
      }
      continue;
    }

    // Listas numeradas (1. texto ou 1) texto)
    const numMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (numMatch) {
      const cleanItem = stripInlineMarkdown(numMatch[2]);
      if (cleanItem) {
        outputLines.push(`${numMatch[1]}. ${cleanItem}`);
      }
      continue;
    }

    const cleanParagraph = stripInlineMarkdown(trimmed);
    if (cleanParagraph) {
      outputLines.push(cleanParagraph);
    }
  }

  return outputLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitLeadLabel(content: string): { label?: string; text: string } {
  // Ex.: "DNS incompleto - sem registo..." ou "Resumo: algo" (parar no primeiro delimitador)
  const match = content.match(/^([^:\u2014\u2013\n-]{2,55}?)(?::|\s+[\u2014\u2013-])\s+(.+)$/);
  if (match) {
    return { label: match[1].trim(), text: match[2].trim() };
  }
  return { text: content };
}

/**
 * Converte texto já limpo em blocos tipográficos para renderização limpa no UI.
 */
export function parseAiResponseBlocks(raw: string): AiFormattedBlock[] {
  const clean = formatPlainAiText(raw);
  if (!clean) return [];

  const blocks: AiFormattedBlock[] = [];
  const lines = clean.split('\n');

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx].trim();
    if (!line) continue;

    if (line.startsWith('- ')) {
      const { label, text } = splitLeadLabel(line.slice(2).trim());
      blocks.push({ type: 'bullet', label, text });
      continue;
    }

    const numMatch = line.match(/^(\d+)\.\s+(.+)$/);
    if (numMatch) {
      const { label, text } = splitLeadLabel(numMatch[2].trim());
      blocks.push({ type: 'numbered', numberPrefix: numMatch[1], label, text });
      continue;
    }

    const isShortTitle =
      line.length <= 75 &&
      (line.endsWith(':') || (idx === 0 && !line.endsWith('.')));

    if (isShortTitle) {
      blocks.push({ type: 'heading', text: line.replace(/:$/, '') });
      continue;
    }

    blocks.push({ type: 'paragraph', text: line });
  }

  return blocks;
}
