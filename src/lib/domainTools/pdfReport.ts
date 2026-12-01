import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import type {
  RdapWhoisResult,
  DnsLookupResult,
  IpLookupResult,
  NameserverLookupResult,
  WebsiteCheckResult,
  SslCheckResult,
  DomainHealthDashboardResult,
} from './types';

export type AnyDomainToolResult =
  | { tool: 'whois'; data: RdapWhoisResult }
  | { tool: 'dns'; data: DnsLookupResult }
  | { tool: 'ip'; data: IpLookupResult }
  | { tool: 'nameservers'; data: NameserverLookupResult }
  | { tool: 'website'; data: WebsiteCheckResult }
  | { tool: 'ssl'; data: SslCheckResult }
  | { tool: 'health'; data: DomainHealthDashboardResult };

const TOOL_TITLES: Record<string, string> = {
  whois: 'Relatorio WHOIS / RDAP',
  dns: 'Relatorio de Registos DNS',
  ip: 'Relatorio de Endereco IP & ASN',
  nameservers: 'Relatorio de Nameservers',
  website: 'Relatorio Website / HTTP Checker',
  ssl: 'Relatorio de Certificado SSL / TLS',
  health: 'Relatorio Domain Health Dashboard',
};

/**
 * Normalizes text to WinAnsi-safe ASCII/Latin-1 characters for pdf-lib StandardFonts.
 */
function sanitizePdfText(input: unknown): string {
  if (input === null || input === undefined) return 'N/D';
  return String(input)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\xFF]/g, ' ')
    .trim();
}

function formatPdfDate(iso: string | null | undefined): string {
  if (!iso) return 'Nao disponivel';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return sanitizePdfText(iso);
  return sanitizePdfText(
    d.toLocaleString('pt-MZ', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  );
}

function wrapTextLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text) || '-';
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    // Hard-break long tokens (e.g. DKIM/TXT keys or SHA fingerprints)
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      let chunk = '';
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    } else {
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['-'];
}

class PdfReportBuilder {
  private doc!: PDFDocument;
  private page!: PDFPage;
  private font!: PDFFont;
  private boldFont!: PDFFont;
  private monoFont!: PDFFont;
  private logoImage: PDFImage | null = null;
  private y = 0;
  private readonly pageWidth = 595.28; // A4 portrait
  private readonly pageHeight = 841.89;
  private readonly margin = 42;
  private readonly bottomMargin = 54;

  async init(
    title: string,
    targetLabel: string,
    metaText: string,
    logoPngBytes?: Uint8Array | ArrayBuffer | null
  ) {
    this.doc = await PDFDocument.create();
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.boldFont = await this.doc.embedFont(StandardFonts.HelveticaBold);
    this.monoFont = await this.doc.embedFont(StandardFonts.Courier);
    if (logoPngBytes && logoPngBytes.byteLength > 0) {
      try {
        this.logoImage = await this.doc.embedPng(logoPngBytes);
      } catch {
        this.logoImage = null;
      }
    }
    this.addNewPage(true, title, targetLabel, metaText);
  }

  private addNewPage(isFirst: boolean, title = '', targetLabel = '', metaText = '') {
    this.page = this.doc.addPage([this.pageWidth, this.pageHeight]);
    if (isFirst) {
      // Dark navy brand header
      this.page.drawRectangle({
        x: 0,
        y: this.pageHeight - 108,
        width: this.pageWidth,
        height: 108,
        color: rgb(0.059, 0.09, 0.165),
      });
      this.page.drawRectangle({
        x: 0,
        y: this.pageHeight - 112,
        width: this.pageWidth,
        height: 4,
        color: rgb(0.145, 0.388, 0.922),
      });

      let textStartX = this.margin;
      if (this.logoImage) {
        const scaled = this.logoImage.scaleToFit(76, 52);
        this.page.drawImage(this.logoImage, {
          x: this.margin,
          y: this.pageHeight - 66,
          width: scaled.width,
          height: scaled.height,
        });
        textStartX = this.margin + scaled.width + 14;
      }

      this.page.drawText('WEHOSTHERE  *  DOMAIN TOOLS', {
        x: textStartX,
        y: this.pageHeight - 31,
        size: 10.5,
        font: this.boldFont,
        color: rgb(0.376, 0.647, 0.98),
      });
      this.page.drawText('DIAGNOSTICO TECNICO', {
        x: this.pageWidth - this.margin - 118,
        y: this.pageHeight - 31,
        size: 8.5,
        font: this.boldFont,
        color: rgb(0.75, 0.82, 0.92),
      });

      this.page.drawText(sanitizePdfText(title), {
        x: textStartX,
        y: this.pageHeight - 55,
        size: 16.5,
        font: this.boldFont,
        color: rgb(1, 1, 1),
      });

      this.page.drawText(sanitizePdfText(`Alvo: ${targetLabel}  |  ${metaText}`), {
        x: this.margin,
        y: this.pageHeight - 88,
        size: 9.2,
        font: this.font,
        color: rgb(0.84, 0.88, 0.94),
      });

      this.y = this.pageHeight - 134;
    } else {
      this.page.drawRectangle({
        x: 0,
        y: this.pageHeight - 28,
        width: this.pageWidth,
        height: 28,
        color: rgb(0.95, 0.96, 0.98),
      });
      this.page.drawText('WEHOSTHERE Domain Tools - Continuacao do Relatorio', {
        x: this.margin,
        y: this.pageHeight - 18,
        size: 8.5,
        font: this.boldFont,
        color: rgb(0.3, 0.35, 0.45),
      });
      this.y = this.pageHeight - 50;
    }
  }

  private ensureSpace(neededHeight: number) {
    if (this.y - neededHeight < this.bottomMargin) {
      this.addNewPage(false);
    }
  }

  drawSectionTitle(heading: string) {
    this.ensureSpace(32);
    this.y -= 6;
    this.page.drawRectangle({
      x: this.margin,
      y: this.y - 16,
      width: 3,
      height: 15,
      color: rgb(0.145, 0.388, 0.922),
    });
    this.page.drawText(sanitizePdfText(heading), {
      x: this.margin + 10,
      y: this.y - 13,
      size: 11.5,
      font: this.boldFont,
      color: rgb(0.08, 0.12, 0.2),
    });
    this.y -= 26;
  }

  drawKeyValueGrid(rows: Array<{ label: string; value: string | null | undefined; mono?: boolean }>) {
    const contentWidth = this.pageWidth - this.margin * 2;
    const labelWidth = 155;
    const valueWidth = contentWidth - labelWidth - 16;

    for (const row of rows) {
      const valueStr = row.value && String(row.value).trim() ? String(row.value) : 'Nao divulgado / N/D';
      const valFont = row.mono ? this.monoFont : this.font;
      const valLines = wrapTextLines(valueStr, valFont, 9, valueWidth);
      const rowHeight = Math.max(18, valLines.length * 12 + 7);

      this.ensureSpace(rowHeight + 2);

      this.page.drawRectangle({
        x: this.margin,
        y: this.y - rowHeight,
        width: contentWidth,
        height: rowHeight,
        color: rgb(0.975, 0.98, 0.99),
        borderColor: rgb(0.89, 0.91, 0.94),
        borderWidth: 0.6,
      });

      this.page.drawText(sanitizePdfText(row.label), {
        x: this.margin + 8,
        y: this.y - 13,
        size: 8.5,
        font: this.boldFont,
        color: rgb(0.32, 0.37, 0.45),
      });

      valLines.forEach((line, idx) => {
        this.page.drawText(line, {
          x: this.margin + labelWidth + 8,
          y: this.y - 13 - idx * 12,
          size: 9,
          font: valFont,
          color: rgb(0.08, 0.1, 0.14),
        });
      });

      this.y -= rowHeight + 2;
    }
    this.y -= 6;
  }

  drawTable(headers: Array<{ label: string; width: number }>, bodyRows: string[][]) {
    const totalWidth = headers.reduce((acc, h) => acc + h.width, 0);
    const headerHeight = 20;

    const drawHeader = () => {
      this.ensureSpace(headerHeight + 20);
      this.page.drawRectangle({
        x: this.margin,
        y: this.y - headerHeight,
        width: totalWidth,
        height: headerHeight,
        color: rgb(0.114, 0.227, 0.541),
      });
      let cursorX = this.margin;
      for (const h of headers) {
        this.page.drawText(sanitizePdfText(h.label), {
          x: cursorX + 5,
          y: this.y - 13,
          size: 8,
          font: this.boldFont,
          color: rgb(1, 1, 1),
        });
        cursorX += h.width;
      }
      this.y -= headerHeight;
    };

    drawHeader();

    if (bodyRows.length === 0) {
      this.ensureSpace(22);
      this.page.drawText('Nenhum registo encontrado.', {
        x: this.margin + 6,
        y: this.y - 14,
        size: 8.5,
        font: this.font,
        color: rgb(0.45, 0.48, 0.54),
      });
      this.y -= 24;
      return;
    }

    for (let rIdx = 0; rIdx < bodyRows.length; rIdx++) {
      const row = bodyRows[rIdx];
      const wrappedCells = row.map((cell, cIdx) =>
        wrapTextLines(cell || '-', this.monoFont, 7.8, Math.max(20, headers[cIdx].width - 10))
      );
      const maxLines = Math.max(...wrappedCells.map((l) => l.length), 1);
      const rowHeight = Math.max(17, maxLines * 10.5 + 6);

      if (this.y - rowHeight < this.bottomMargin) {
        this.addNewPage(false);
        drawHeader();
      }

      this.page.drawRectangle({
        x: this.margin,
        y: this.y - rowHeight,
        width: totalWidth,
        height: rowHeight,
        color: rIdx % 2 === 0 ? rgb(1, 1, 1) : rgb(0.97, 0.98, 0.995),
        borderColor: rgb(0.88, 0.9, 0.94),
        borderWidth: 0.5,
      });

      let cursorX = this.margin;
      wrappedCells.forEach((lines, cIdx) => {
        lines.forEach((line, lIdx) => {
          this.page.drawText(line, {
            x: cursorX + 5,
            y: this.y - 11 - lIdx * 10.5,
            size: 7.8,
            font: this.monoFont,
            color: rgb(0.1, 0.13, 0.2),
          });
        });
        cursorX += headers[cIdx].width;
      });

      this.y -= rowHeight;
    }
    this.y -= 10;
  }

  drawBulletList(title: string, items: string[]) {
    this.drawSectionTitle(title);
    const maxW = this.pageWidth - this.margin * 2 - 14;
    if (items.length === 0) {
      this.ensureSpace(18);
      this.page.drawText('Nenhum item registado.', {
        x: this.margin + 6,
        y: this.y - 11,
        size: 9,
        font: this.font,
        color: rgb(0.45, 0.5, 0.55),
      });
      this.y -= 20;
      return;
    }

    for (const item of items) {
      const lines = wrapTextLines(`* ${item}`, this.monoFont, 8.5, maxW);
      const blockH = lines.length * 12 + 3;
      this.ensureSpace(blockH);
      lines.forEach((line, idx) => {
        this.page.drawText(line, {
          x: this.margin + 6,
          y: this.y - 10 - idx * 12,
          size: 8.5,
          font: this.monoFont,
          color: rgb(0.12, 0.16, 0.24),
        });
      });
      this.y -= blockH;
    }
    this.y -= 6;
  }

  async finalize(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    const totalPages = pages.length;
    const footerDate = formatPdfDate(new Date().toISOString());

    pages.forEach((pg, index) => {
      pg.drawLine({
        start: { x: this.margin, y: 36 },
        end: { x: this.pageWidth - this.margin, y: 36 },
        thickness: 0.6,
        color: rgb(0.85, 0.87, 0.91),
      });
      pg.drawText(`WEHOSTHERE (https://www.wehosthere.com/tools)  |  Gerado em ${footerDate}`, {
        x: this.margin,
        y: 22,
        size: 7.5,
        font: this.font,
        color: rgb(0.45, 0.48, 0.55),
      });
      pg.drawText(`Pagina ${index + 1} de ${totalPages}`, {
        x: this.pageWidth - this.margin - 58,
        y: 22,
        size: 7.5,
        font: this.boldFont,
        color: rgb(0.35, 0.38, 0.45),
      });
    });

    return this.doc.save();
  }
}

export async function generateDomainToolPdfBytes(
  payload: AnyDomainToolResult,
  meta?: { cached?: boolean; durationMs?: number } | null,
  logoPngBytes?: Uint8Array | ArrayBuffer | null
): Promise<{ bytes: Uint8Array; filename: string }> {
  const builder = new PdfReportBuilder();
  const title = TOOL_TITLES[payload.tool];
  const metaText = `${meta?.cached ? 'Cache' : 'Tempo real'} (${meta?.durationMs ?? 0} ms) | ${formatPdfDate(
    payload.data.checkedAt
  )}`;

  let target = 'consulta';
  if (payload.tool === 'whois') target = payload.data.domain;
  else if (payload.tool === 'dns') target = payload.data.domain;
  else if (payload.tool === 'ip') target = payload.data.ip;
  else if (payload.tool === 'nameservers') target = payload.data.domain;
  else if (payload.tool === 'website') target = payload.data.finalUrl || payload.data.inputUrl;
  else if (payload.tool === 'ssl') target = payload.data.hostname;
  else if (payload.tool === 'health') target = payload.data.domain;

  await builder.init(title, target, metaText, logoPngBytes);

  switch (payload.tool) {
    case 'whois': {
      const d = payload.data;
      builder.drawSectionTitle('Resumo do Registo (WHOIS / RDAP)');
      builder.drawKeyValueGrid([
        { label: 'Dominio', value: d.domain, mono: true },
        { label: 'Protocolo / Fonte', value: `${d.queryType.toUpperCase()}${d.fallbackUsed ? ' (Fallback)' : ''}` },
        {
          label: 'Estado de Registo',
          value: d.registered === true ? 'Registado' : d.registered === false ? 'Sem registo detetado' : 'Indeterminado',
        },
        { label: 'Registrar Responsavel', value: d.registrar },
        { label: 'ID do Dominio (Handle)', value: d.domainId, mono: true },
        { label: 'Data de Registo', value: formatPdfDate(d.createdAt) },
        { label: 'Ultima Atualizacao', value: formatPdfDate(d.updatedAt) },
        { label: 'Data de Expiracao', value: formatPdfDate(d.expiresAt) },
        { label: 'Servidor RDAP / WHOIS', value: d.rdapServer || d.whoisServer, mono: true },
        {
          label: 'Privacidade WHOIS',
          value:
            d.privacyProtected === true
              ? 'Ativa / Dados Redactados'
              : d.privacyProtected === false
                ? 'Dados Publicos'
                : 'Nao especificado',
        },
        { label: 'Link Fonte Original', value: d.sourceUrl, mono: true },
      ]);

      builder.drawBulletList('Estados do Dominio (EPP / RDAP)', d.statuses);
      builder.drawBulletList('Nameservers Registados', d.nameservers);

      if (d.contacts.length > 0) {
        builder.drawSectionTitle('Contactos Publicos');
        builder.drawTable(
          [
            { label: 'Funcao', width: 95 },
            { label: 'Nome / Org', width: 170 },
            { label: 'E-mail / Tel', width: 175 },
            { label: 'Privacidade', width: 71 },
          ],
          d.contacts.map((c) => [
            c.role,
            [c.name, c.organization, c.country].filter(Boolean).join(' - ') || '-',
            [c.email, c.phone].filter(Boolean).join(' / ') || '-',
            c.redacted ? 'Redactado' : 'Publico',
          ])
        );
      }
      break;
    }

    case 'dns': {
      const d = payload.data;
      builder.drawSectionTitle('Resumo da Consulta DNS');
      builder.drawKeyValueGrid([
        { label: 'Dominio', value: d.domain, mono: true },
        { label: 'Tipo Consultado', value: d.recordType, mono: true },
        { label: 'Total de Registos', value: String(d.records.length) },
        { label: 'Provedor DNS', value: d.provider },
        { label: 'Verificado em', value: formatPdfDate(d.checkedAt) },
      ]);

      builder.drawSectionTitle('Tabela de Registos DNS');
      builder.drawTable(
        [
          { label: 'Host', width: 120 },
          { label: 'Type', width: 46 },
          { label: 'Value', width: 245 },
          { label: 'TTL', width: 50 },
          { label: 'Prio', width: 50 },
        ],
        d.records.map((r) => [
          r.host,
          r.type,
          r.value,
          r.ttl !== null ? `${r.ttl}s` : '-',
          r.priority !== undefined && r.priority !== null ? String(r.priority) : '-',
        ])
      );
      break;
    }

    case 'ip': {
      const d = payload.data;
      builder.drawSectionTitle('Detalhes de Rede & Geolocalizacao IP');
      builder.drawKeyValueGrid([
        { label: 'Endereco IP', value: `${d.ip} (IPv${d.version})`, mono: true },
        { label: 'Escopo', value: d.isPublic ? 'Publico' : 'Privado / Reservado' },
        { label: 'Pais & Regiao', value: [d.country, d.region, d.city].filter(Boolean).join(', ') || d.countryCode },
        { label: 'Organizacao', value: d.organization },
        { label: 'ISP', value: d.isp },
        { label: 'ASN', value: d.asn, mono: true },
        { label: 'Rede & Prefixo (CIDR)', value: d.networkCidr, mono: true },
        { label: 'Nome da Rede', value: d.networkName, mono: true },
        { label: 'RIR / Handle', value: [d.rir, d.handle].filter(Boolean).join(' - '), mono: true },
        { label: 'Registo Publico', value: formatPdfDate(d.registrationDates.registered) },
        { label: 'Contactos Abuse', value: d.abuseEmails.join(', ') || null, mono: true },
        { label: 'Fonte / RDAP', value: d.sourceUrl || d.provider, mono: true },
      ]);
      break;
    }

    case 'nameservers': {
      const d = payload.data;
      builder.drawSectionTitle('Servidores Nameserver Encontrados');
      builder.drawTable(
        [
          { label: 'Nameserver', width: 170 },
          { label: 'Enderecos IP (IPv4 / IPv6)', width: 185 },
          { label: 'Estado', width: 96 },
          { label: 'Latencia', width: 60 },
        ],
        d.nameservers.map((ns) => [
          ns.nameserver,
          [...ns.ipv4, ...ns.ipv6].join(', ') || 'Sem IP resolvido',
          ns.resolutionStatus,
          ns.responseTimeMs !== null ? `${ns.responseTimeMs} ms` : '-',
        ])
      );

      builder.drawSectionTitle('Registos DNS Relacionados');
      builder.drawKeyValueGrid([
        { label: 'Registos A / AAAA', value: [...d.relatedRecords.a, ...d.relatedRecords.aaaa].join(', ') || null, mono: true },
        {
          label: 'Registos MX',
          value: d.relatedRecords.mx.map((m) => `${m.exchange} (${m.priority})`).join(', ') || null,
          mono: true,
        },
        { label: 'Registo SOA', value: d.relatedRecords.soa, mono: true },
      ]);
      break;
    }

    case 'website': {
      const d = payload.data;
      builder.drawSectionTitle('Resultado da Verificacao HTTP / HTTPS');
      builder.drawKeyValueGrid([
        { label: 'Estado Geral', value: d.reachable ? 'Acessivel Online' : 'Inacessivel / Erro' },
        { label: 'Codigo HTTP', value: d.statusCode ? `${d.statusCode} ${d.statusText || ''}` : 'Sem resposta' },
        { label: 'Tempo de Resposta', value: d.responseTimeMs !== null ? `${d.responseTimeMs} ms` : null, mono: true },
        { label: 'URL Inicial', value: d.inputUrl, mono: true },
        { label: 'URL Final', value: d.finalUrl, mono: true },
        { label: 'IP Publico Resolvido', value: d.resolvedIp, mono: true },
        { label: 'Servidor (Header Server)', value: d.serverHeader, mono: true },
        { label: 'Content-Type', value: d.contentType, mono: true },
        { label: 'Verificado em', value: formatPdfDate(d.checkedAt) },
        ...(d.error ? [{ label: 'Erro Reportado', value: d.error }] : []),
      ]);

      if (d.redirects.length > 0) {
        builder.drawSectionTitle('Cadeia de Redirecionamentos');
        builder.drawTable(
          [
            { label: 'HTTP', width: 55 },
            { label: 'URL Origem', width: 228 },
            { label: 'Destino (Location)', width: 228 },
          ],
          d.redirects.map((h) => [String(h.statusCode), h.url, h.location || '-'])
        );
      }
      break;
    }

    case 'ssl': {
      const d = payload.data;
      builder.drawSectionTitle('Inspecao de Certificado SSL / TLS');
      builder.drawKeyValueGrid([
        { label: 'Dominio / Porta', value: `${d.hostname}:${d.port}`, mono: true },
        { label: 'Estado de Validade', value: d.valid ? 'Valido e Ativo' : `Invalido - ${d.validReason}` },
        { label: 'Emissor (Issuer)', value: d.issuerOrg || d.issuer },
        { label: 'Subject / CN', value: d.subject },
        { label: 'Protocolo TLS', value: d.protocol, mono: true },
        { label: 'Data de Emissao', value: formatPdfDate(d.validFrom) },
        { label: 'Data de Expiracao', value: formatPdfDate(d.validTo) },
        { label: 'Dias Restantes', value: d.daysRemaining !== null ? `${d.daysRemaining} dia(s)` : null },
        { label: 'IP Resolvido', value: d.resolvedIp, mono: true },
        { label: 'Numero de Serie', value: d.serialNumber, mono: true },
        { label: 'Fingerprint SHA-256', value: d.fingerprint256, mono: true },
      ]);

      builder.drawBulletList('Dominios Protegidos (SANs)', d.protectedDomains);
      break;
    }

    case 'health': {
      const d = payload.data;
      builder.drawSectionTitle('Pontuacao Geral de Saude do Dominio');
      builder.drawKeyValueGrid([
        { label: 'Dominio Analisado', value: d.domain, mono: true },
        { label: 'Domain Health Score', value: `${d.score} / 100 (Nota ${d.grade})` },
        { label: 'Certificado SSL', value: d.snapshot.sslValid ? `Valido (${d.snapshot.sslDaysRemaining ?? '?'} dias)` : 'Invalido / Ausente' },
        { label: 'Score de Email', value: `${d.snapshot.emailScore} / 100` },
        { label: 'HTTP / Headers', value: `HTTP ${d.snapshot.httpStatus ?? 'N/D'} (${d.snapshot.securityHeadersScore}/100)` },
        { label: 'DNSSEC Ativo', value: d.snapshot.dnssecEnabled ? 'Sim' : 'Nao' },
        { label: 'Data da Auditoria', value: formatPdfDate(d.checkedAt) },
      ]);

      builder.drawSectionTitle('Resultados por Verificacao');
      builder.drawTable(
        [
          { label: 'Categoria', width: 90 },
          { label: 'Verificacao', width: 170 },
          { label: 'Estado', width: 65 },
          { label: 'Pontos', width: 55 },
          { label: 'Resumo', width: 131 },
        ],
        d.checks.map((c) => [
          c.category,
          c.label,
          c.status.toUpperCase(),
          `${c.earnedPoints}/${c.weight}`,
          c.summary,
        ])
      );

      if (d.issues.length > 0) {
        builder.drawSectionTitle('Problemas Identificados & Recomendacoes');
        builder.drawTable(
          [
            { label: 'Gravidade', width: 68 },
            { label: 'Problema', width: 180 },
            { label: 'Recomendacao Tecnica', width: 263 },
          ],
          d.issues.map((i) => [i.severity.toUpperCase(), i.title, i.recommendation])
        );
      }
      break;
    }
  }

  const safeTargetSlug = target
    .replace(/^https?:\/\//i, '')
    .replace(/[^a-z0-9.-]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 50);

  const bytes = await builder.finalize();
  return {
    bytes,
    filename: `wehosthere-${payload.tool}-${safeTargetSlug || 'relatorio'}.pdf`,
  };
}

let cachedLogoBytes: ArrayBuffer | null = null;

async function fetchWeHostHereLogoBytes(): Promise<ArrayBuffer | null> {
  if (cachedLogoBytes) return cachedLogoBytes;
  if (typeof window === 'undefined') return null;

  const candidates = [
    encodeURI('/Logo de Nuvem WeHosThere em Gradiente.png'),
    '/mascote-transparent.png',
    '/icon-192.png',
  ];

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        cachedLogoBytes = await res.arrayBuffer();
        return cachedLogoBytes;
      }
    } catch {
      // Try next fallback logo
    }
  }
  return null;
}

export async function downloadDomainToolPdfReport(
  payload: AnyDomainToolResult,
  meta?: { cached?: boolean; durationMs?: number } | null
): Promise<string> {
  const logoBytes = await fetchWeHostHereLogoBytes();
  const { bytes, filename } = await generateDomainToolPdfBytes(payload, meta, logoBytes);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  return filename;
}
