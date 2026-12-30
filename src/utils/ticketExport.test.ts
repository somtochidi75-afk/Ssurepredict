import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTicketPdfBytes } from './ticketExport.ts';

describe('ticketExport PDF generator', () => {
  it('builds a valid PDF-1.4 document preserving target and estimated combined success rates', () => {
    const bytes = buildTicketPdfBytes({
      ticketId: 'TKT-TEST80',
      generatedAt: '2026-12-16T08:00:00.000Z',
      targetOdds: 1.5,
      actualCombinedOdds: 1.46,
      targetSuccessRate: 80,
      estimatedTicketSuccessPct: 79.4,
      averageLegSuccessPct: 89.1,
      legCount: 2,
      legs: [
        {
          homeTeam: 'Arsenal',
          awayTeam: 'Chelsea',
          competition: 'English Premier League',
          date: '2026-12-16',
          kickoff: '20:00',
          marketLabel: 'Double Chance',
          predictionLabel: 'Arsenal or Draw (1X)',
          decimalOdds: 1.21,
          probabilityPct: 89.0,
        },
        {
          homeTeam: 'Barcelona',
          awayTeam: 'Sevilla',
          competition: 'Spanish LALIGA',
          date: '2026-12-16',
          kickoff: '21:00',
          marketLabel: 'Over / Under Goals',
          predictionLabel: 'Over 1.5 Goals',
          decimalOdds: 1.21,
          probabilityPct: 89.2,
        },
      ],
    });

    const text = Buffer.from(bytes).toString('latin1');
    assert.ok(text.startsWith('%PDF-1.4'), 'PDF should begin with %PDF-1.4 header');
    assert.ok(text.includes('%%EOF'), 'PDF should terminate with %%EOF');
    assert.ok(text.includes('xref'), 'PDF should include xref table');
    assert.ok(text.includes('TKT-TEST80'), 'PDF should include Ticket ID');
    assert.ok(text.includes('80%'), 'PDF should preserve target success rate');
    assert.ok(text.includes('79.4%'), 'PDF should preserve estimated combined success rate');
    assert.ok(text.includes('Arsenal vs Chelsea'), 'PDF should include fixture leg details');
  });

  it('preserves Each-Leg Success mode label and per-leg minimum threshold in PDF exports', () => {
    const bytes = buildTicketPdfBytes({
      ticketId: 'TKT-PERLEG',
      ticketMode: 'per-leg',
      modeLabel: 'Each-Leg Success',
      generatedAt: '2026-12-16T08:00:00.000Z',
      targetOdds: 3.0,
      actualCombinedOdds: 2.55,
      targetSuccessRate: 80,
      minLegSuccessPct: 82,
      estimatedTicketSuccessPct: 55.2,
      averageLegSuccessPct: 85.0,
      legCount: 2,
      legs: [
        {
          homeTeam: 'Real Madrid',
          awayTeam: 'Valencia',
          competition: 'Spanish LALIGA',
          date: '2026-12-16',
          kickoff: '20:00',
          marketLabel: 'Double Chance',
          predictionLabel: 'Real Madrid or Draw (1X)',
          decimalOdds: 1.5,
          probabilityPct: 82.0,
        },
      ],
    });

    const text = Buffer.from(bytes).toString('latin1');
    assert.ok(text.includes('Each-Leg Success'), 'PDF should preserve Each-Leg Success mode label');
    assert.ok(text.includes('PER-LEG MIN'), 'PDF should include PER-LEG MIN metric header');
    assert.ok(text.includes('Leg: 82%'), 'PDF should display individual Leg %');
  });
});

