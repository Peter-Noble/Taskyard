import { describe, expect, it } from 'vitest';
import { defaultTicketRailFilter, ticketPassesRailFilter } from './ticket-rail-filter';

describe('ticket rail filters', () => {
  it('shows closed tickets and tickets with no priority by default', () => {
    expect(ticketPassesRailFilter({ type: 'bug', priority: null, status: 'closed' }, defaultTicketRailFilter()))
      .toBe(true);
  });

  it('requires a selected type, priority and status across the filter groups', () => {
    const matches = { type: 'bug', status: 'waiting_for_triage', priority: null } as const;
    const filter = defaultTicketRailFilter();
    filter.types = ['bug'];
    filter.statuses = ['waiting_for_triage', 'in_progress'];
    filter.priorities = [null];

    expect(ticketPassesRailFilter(matches, filter)).toBe(true);
    expect(ticketPassesRailFilter({ ...matches, status: 'in_progress' }, filter)).toBe(true);
    expect(ticketPassesRailFilter({ ...matches, status: 'closed' }, filter)).toBe(false);
    expect(ticketPassesRailFilter({ ...matches, type: 'feature' }, filter)).toBe(false);
    expect(ticketPassesRailFilter({ ...matches, priority: 'low' }, filter)).toBe(false);
  });
});
