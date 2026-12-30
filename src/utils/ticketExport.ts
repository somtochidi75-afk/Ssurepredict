export interface ExportableTicketLeg {
  homeTeam: string;
  awayTeam: string;
  competition?: string;
  date?: string;
  kickoff?: string;
  marketLabel?: string;
  predictionLabel?: string;
  selectionLabel?: string;
  shortPick?: string;
  decimalOdds: number;
  probabilityPct?: number;
  estimatedProb?: number;
}

export interface ExportableTicket {
  ticketId?: string;
  ticketMode?: 'combined' | 'per-leg' | string;
  modeLabel?: string;
  generatedAt?: string;
  createdAt?: string;
  targetOdds?: number;
  actualCombinedOdds?: number;
  totalOdds?: number;
  targetSuccessRate?: number;
  minSuccessRate?: number;
  estimatedTicketSuccessPct?: number;
  combinedProbability?: number;
  averageLegSuccessPct?: number;
  minLegSuccessPct?: number;
  legCount?: number;
  stake?: number;
  legs?: ExportableTicketLeg[];
}

function getNormalizedTicketMeta(ticket: ExportableTicket) {
  const legs = Array.isArray(ticket.legs) ? ticket.legs : [];
  const ticketId = ticket.ticketId || `TKT-${Date.now().toString(36).toUpperCase()}`;
  const ticketMode: 'combined' | 'per-leg' | 'auto-surest' | 'remix' =
    ticket.ticketMode === 'per-leg' || ticket.ticketMode === 'target-odds'
      ? 'per-leg'
      : ticket.ticketMode === 'auto-surest'
        ? 'auto-surest'
        : ticket.ticketMode === 'remix'
          ? 'remix'
          : 'combined';
  const modeLabel =
    ticket.modeLabel ||
    (ticketMode === 'per-leg'
      ? 'Each-Leg Success'
      : ticketMode === 'auto-surest'
        ? 'Target Odds Only (Auto-Surest)'
        : ticketMode === 'remix'
          ? 'Remix Winning Slip'
          : 'Estimated Ticket Success');
  const combinedOdds = Number(ticket.actualCombinedOdds ?? ticket.totalOdds ?? 1);
  const targetOdds = Number(ticket.targetOdds ?? combinedOdds);
  const estCombinedSuccess = Number(
    ticket.estimatedTicketSuccessPct ?? ticket.combinedProbability ?? 0
  );
  const targetSuccess =
    ticketMode === 'auto-surest'
      ? null
      : ticket.targetSuccessRate !== undefined
        ? Number(ticket.targetSuccessRate)
        : ticket.minSuccessRate !== undefined
          ? Number(ticket.minSuccessRate)
          : null;
  const avgLegSuccess =
    ticket.averageLegSuccessPct !== undefined
      ? Number(ticket.averageLegSuccessPct)
      : legs.length > 0
        ? Math.round(
            (legs.reduce((s, l) => s + Number(l.probabilityPct ?? l.estimatedProb ?? 0), 0) /
              legs.length) *
              10
          ) / 10
        : 0;
  const timestamp = ticket.generatedAt || ticket.createdAt || new Date().toISOString();
  return {
    ticketId,
    ticketMode,
    modeLabel,
    legs,
    combinedOdds,
    targetOdds,
    estCombinedSuccess,
    targetSuccess,
    avgLegSuccess,
    legCount: ticket.legCount ?? legs.length,
    timestamp,
  };
}

function toAsciiSafe(text: string): string {
  return String(text || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(text: string): string {
  return toAsciiSafe(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = toAsciiSafe(text);
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildTicketPdfBytes(ticket: ExportableTicket): Uint8Array {
  const meta = getNormalizedTicketMeta(ticket);
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 44;

  const pagesContent: string[] = [];
  let cmds: string[] = [];
  let y = pageHeight - 48;

  const flushPage = () => {
    if (cmds.length > 0) {
      pagesContent.push(cmds.join('\n'));
      cmds = [];
    }
    y = pageHeight - 48;
  };

  const drawText = (
    x: number,
    yPos: number,
    size: number,
    font: 'F1' | 'F2',
    colorRgb: string,
    text: string
  ) => {
    cmds.push(`BT /${font} ${size} Tf ${colorRgb} rg 1 0 0 1 ${x} ${yPos} Tm (${escapePdfText(text)}) Tj ET`);
  };

  const drawRect = (x: number, yPos: number, w: number, h: number, fillRgb: string) => {
    cmds.push(`${fillRgb} rg ${x} ${yPos} ${w} ${h} re f`);
  };

  // Header banner
  drawRect(marginX, y - 48, pageWidth - marginX * 2, 56, '0.06 0.14 0.12');
  drawText(
    marginX + 14,
    y - 12,
    12,
    'F2',
    '0.20 0.83 0.60',
    `GLOBAL FOOTBALL INTELLIGENCE - ${meta.modeLabel.toUpperCase()}`
  );
  drawText(
    marginX + 14,
    y - 32,
    9,
    'F1',
    '0.85 0.90 0.92',
    `Ticket ID: ${meta.ticketId}  |  Mode: ${meta.modeLabel}  |  Generated: ${new Date(meta.timestamp).toUTCString()}`
  );
  y -= 66;

  // Summary box
  drawRect(marginX, y - 58, pageWidth - marginX * 2, 58, '0.95 0.97 0.98');
  const colW = Math.floor((pageWidth - marginX * 2) / 4);
  const targetRateText =
    meta.ticketMode === 'auto-surest'
      ? 'Auto-Surest'
      : meta.ticketMode === 'remix'
        ? '72%+ Locked'
        : meta.targetSuccess !== null
          ? `${meta.targetSuccess}%${meta.ticketMode === 'per-leg' ? '+' : ''}`
          : 'Custom';
  const cards = [
    { label: 'TARGET ODDS', val: `${meta.targetOdds.toFixed(2)}x` },
    { label: 'COMBINED ODDS', val: `${meta.combinedOdds.toFixed(2)}x` },
    {
      label:
        meta.ticketMode === 'per-leg'
          ? 'PER-LEG MIN RATE'
          : meta.ticketMode === 'auto-surest'
            ? 'SELECTION MODE'
            : meta.ticketMode === 'remix'
              ? 'REMIX CONFIDENCE'
              : 'TARGET TICKET RATE',
      val: targetRateText,
    },
    { label: 'EST. COMBINED TICKET', val: `${meta.estCombinedSuccess}%` },
  ];
  cards.forEach((c, idx) => {
    const cx = marginX + 10 + idx * colW;
    drawText(cx, y - 18, 7.5, 'F2', '0.35 0.40 0.45', c.label);
    drawText(cx, y - 38, 12, 'F2', '0.05 0.35 0.25', c.val);
  });
  y -= 74;

  drawText(
    marginX,
    y,
    9.5,
    'F2',
    '0.15 0.18 0.22',
    `Selections (${meta.legCount} ${meta.legCount === 1 ? 'Leg' : 'Legs'} | Avg Leg Est. Success: ${meta.avgLegSuccess}%)`
  );
  y -= 18;

  meta.legs.forEach((leg, idx) => {
    const pick = leg.predictionLabel || leg.selectionLabel || leg.shortPick || 'Selection';
    const prob = leg.probabilityPct ?? leg.estimatedProb ?? 0;
    const matchLines = wrapText(`${idx + 1}. ${leg.homeTeam} vs ${leg.awayTeam}`, 54);
    const neededHeight = 38 + matchLines.length * 13;

    if (y - neededHeight < 72) {
      flushPage();
      drawText(marginX, y, 10, 'F2', '0.15 0.18 0.22', `Ticket ${meta.ticketId} (Continued)`);
      y -= 22;
    }

    drawRect(marginX, y - neededHeight + 8, pageWidth - marginX * 2, neededHeight - 4, '0.97 0.98 0.99');
    let ly = y - 8;
    const compLine = [leg.competition, leg.date, leg.kickoff].filter(Boolean).join(' * ');
    if (compLine) {
      drawText(marginX + 10, ly, 7.5, 'F1', '0.40 0.45 0.50', compLine);
      ly -= 12;
    }
    matchLines.forEach((line) => {
      drawText(marginX + 10, ly, 10, 'F2', '0.08 0.10 0.13', line);
      ly -= 13;
    });
    drawText(
      marginX + 10,
      ly,
      9,
      'F1',
      '0.05 0.42 0.28',
      `${leg.marketLabel ? `${leg.marketLabel}: ` : ''}${pick}`
    );
    drawText(
      pageWidth - marginX - 135,
      y - 22,
      9.5,
      'F2',
      '0.08 0.10 0.13',
      `${Number(leg.decimalOdds).toFixed(2)}x  |  Leg: ${prob}%`
    );
    y -= neededHeight + 6;
  });

  if (y < 64) flushPage();
  drawText(
    marginX,
    Math.max(36, y - 10),
    7.5,
    'F1',
    '0.42 0.46 0.52',
    'Statistical estimate based on match probabilities and odds - not a guaranteed outcome. For informational use only.'
  );
  flushPage();

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  const pageCount = pagesContent.length;
  const pageObjStart = 5;
  const pageRefs = Array.from({ length: pageCount }, (_, i) => `${pageObjStart + i * 2} 0 R`).join(' ');

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [ ${pageRefs} ] /Count ${pageCount} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  pagesContent.forEach((stream, i) => {
    const pageId = pageObjStart + i * 2;
    const contentId = pageId + 1;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`
    );
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function exportTicketAsPdf(ticket: ExportableTicket): void {
  const meta = getNormalizedTicketMeta(ticket);
  const bytes = buildTicketPdfBytes(ticket);
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${meta.ticketId}.pdf`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export type PngExportResult = 'shared' | 'downloaded' | 'cancelled';

function isMobileOrStandaloneApp(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileUa = /android|iphone|ipad|ipod|wv|webview/i.test(ua);
  const isStandalone =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  return isMobileUa || isStandalone;
}

export async function exportTicketAsPng(ticket: ExportableTicket): Promise<PngExportResult> {
  const meta = getNormalizedTicketMeta(ticket);
  const width = 880;
  const padding = 36;
  const rowHeight = 76;
  const headerHeight = 205;
  const footerHeight = 64;
  const height = headerHeight + Math.max(1, meta.legs.length) * (rowHeight + 10) + footerHeight;

  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for PNG export.');

  ctx.scale(scale, scale);

  // Dark background
  ctx.fillStyle = '#09090b';
  ctx.fillRect(0, 0, width, height);

  // Top Header Card
  ctx.fillStyle =
    meta.ticketMode === 'per-leg'
      ? '#131836'
      : meta.ticketMode === 'auto-surest'
        ? '#082734'
        : meta.ticketMode === 'remix'
          ? '#2c1038'
          : '#06281f';
  ctx.strokeStyle =
    meta.ticketMode === 'per-leg'
      ? '#818cf8'
      : meta.ticketMode === 'auto-surest'
        ? '#06b6d4'
        : meta.ticketMode === 'remix'
          ? '#d946ef'
          : '#10b981';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(padding, 24, width - padding * 2, 74, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle =
    meta.ticketMode === 'per-leg'
      ? '#a5b4fc'
      : meta.ticketMode === 'auto-surest'
        ? '#67e8f9'
        : meta.ticketMode === 'remix'
          ? '#f0abfc'
          : '#34d399';
  ctx.font = 'bold 18px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.fillText(`GLOBAL FOOTBALL INTELLIGENCE • ${meta.modeLabel.toUpperCase()}`, padding + 20, 54);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `${meta.ticketId}  •  ${new Date(meta.timestamp).toLocaleString('en-GB', {
      timeZone: 'Africa/Lagos',
      dateStyle: 'medium',
      timeStyle: 'short',
    })} WAT`,
    padding + 20,
    80
  );

  // 4 Summary Cards
  const cardGap = 12;
  const cardW = (width - padding * 2 - cardGap * 3) / 4;
  const targetRateValue =
    meta.ticketMode === 'auto-surest'
      ? 'Auto-Surest'
      : meta.ticketMode === 'remix'
        ? '72%+ Locked'
        : meta.targetSuccess !== null
          ? `${meta.targetSuccess}%${meta.ticketMode === 'per-leg' ? '+' : ''}`
          : 'Custom';
  const summaryCards = [
    { label: 'TARGET ODDS', value: `${meta.targetOdds.toFixed(2)}x`, color: '#e4e4e7' },
    { label: 'COMBINED ODDS', value: `${meta.combinedOdds.toFixed(2)}x`, color: '#34d399' },
    {
      label:
        meta.ticketMode === 'per-leg'
          ? 'PER-LEG MIN TARGET'
          : meta.ticketMode === 'auto-surest'
            ? 'SELECTION MODE'
            : meta.ticketMode === 'remix'
              ? 'REMIX CONFIDENCE'
              : 'TARGET TICKET',
      value: targetRateValue,
      color:
        meta.ticketMode === 'per-leg'
          ? '#a5b4fc'
          : meta.ticketMode === 'auto-surest'
            ? '#67e8f9'
            : meta.ticketMode === 'remix'
              ? '#f0abfc'
              : '#a1a1aa',
    },
    { label: 'EST. COMBINED', value: `${meta.estCombinedSuccess}%`, color: '#22d3ee' },
  ];

  summaryCards.forEach((c, idx) => {
    const cx = padding + idx * (cardW + cardGap);
    ctx.fillStyle = '#18181b';
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cx, 114, cardW, 68, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a1a1aa';
    ctx.font = 'bold 10.5px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(c.label, cx + 14, 138);

    ctx.fillStyle = c.color;
    ctx.font = 'bold 21px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(c.value, cx + 14, 166);
  });

  // Legs List
  let y = headerHeight;
  meta.legs.forEach((leg, idx) => {
    ctx.fillStyle = '#111114';
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(padding, y, width - padding * 2, rowHeight, 12);
    ctx.fill();
    ctx.stroke();

    const sub = [leg.competition, leg.date, leg.kickoff].filter(Boolean).join(' • ');
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`#${idx + 1}  ${sub}`, padding + 16, y + 22);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`${leg.homeTeam} vs ${leg.awayTeam}`, padding + 16, y + 43);

    const pick = leg.predictionLabel || leg.selectionLabel || leg.shortPick || 'Selection';
    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(`${leg.marketLabel ? `${leg.marketLabel}: ` : ''}${pick}`, padding + 16, y + 63);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${Number(leg.decimalOdds).toFixed(2)}`, width - padding - 16, y + 36);

    const prob = leg.probabilityPct ?? leg.estimatedProb ?? 0;
    ctx.fillStyle = meta.ticketMode === 'per-leg' ? '#a5b4fc' : '#22d3ee';
    ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`Leg Success: ${prob}%`, width - padding - 16, y + 57);
    ctx.textAlign = 'left';

    y += rowHeight + 10;
  });

  // Disclaimer Footer
  ctx.fillStyle = '#71717a';
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText(
    `${meta.modeLabel} • ${meta.legCount} Legs (Avg Pick ${meta.avgLegSuccess}%) • Statistical estimate based on match probabilities/odds, not a guaranteed outcome.`,
    padding,
    height - 24
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to render PNG image.'))), 'image/png');
  });
  const fileName = `${meta.ticketId}.png`;

  if (
    isMobileOrStandaloneApp() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const file = new File([blob], fileName, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: `SurePredict Ticket ${meta.ticketId}`,
          text: `${meta.ticketId} • ${meta.combinedOdds.toFixed(2)}x (${meta.modeLabel})`,
        });
        return 'shared';
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to safe anchor download below if share sheet fails or is unsupported
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
