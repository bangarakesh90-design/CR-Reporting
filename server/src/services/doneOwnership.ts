// Who owned the development of a ticket that has since been handed over (assigned to QA, or Done under someone else)?
//
// Rule: the owner is the assignee when the ticket was last made In Progress before it was sent to Acceptance Testing,
// provided that person stayed the assignee until the hand-over. If the ticket was reassigned in between, nobody is credited.

export interface ChangelogItem {
  field: string;
  from: string | null;
  fromString: string | null;
  to: string | null;
  toString: string | null;
}
export interface ChangelogHistory { created: string; items: ChangelogItem[] }
export interface PersonRef { accountId: string; displayName: string }

// Status names are matched case-insensitively. "In Progress Dev" is CityReporter's development status.
export const IN_PROGRESS_STATUS_NAMES = new Set(['in progress', 'in-progress', 'in progress dev']);
export const ACCEPTANCE_STATUS_NAMES = new Set(['acceptance testing']);
const DONE_STATUS_NAMES = new Set(['done', 'closed', 'resolved', 'complete', 'completed']);
const CANCELLED_STATUS_NAMES = new Set(["won't do", 'wont do', "won't fix", 'wont fix', 'will not do', 'will not fix']);

const norm = (value: string | null | undefined) => (value || '').trim().toLowerCase();

/** A ticket only earns development credit while it is Done (not cancelled) or waiting in Acceptance Testing. */
export function isHandedOverStatus(statusName: string, statusCategoryKey: string | undefined): boolean {
  const name = norm(statusName);
  if (ACCEPTANCE_STATUS_NAMES.has(name)) return true;
  if (CANCELLED_STATUS_NAMES.has(name)) return false;
  return DONE_STATUS_NAMES.has(name) || statusCategoryKey === 'done';
}

interface Event {
  time: number;
  order: number;
  item: ChangelogItem;
}

export interface DevelopmentOwnership {
  owner: PersonRef;
  startedAt: string;
  acceptedAt: string;
}

/**
 * `from`/`to` are inclusive YYYY-MM-DD dates (UTC). Only a hand-over to Acceptance Testing inside that window counts;
 * if the ticket went there several times, the latest time inside the window is used.
 */
export function findDevelopmentOwner(input: {
  currentAssignee: PersonRef | null;
  histories: ChangelogHistory[];
  from: string;
  to: string;
}): DevelopmentOwnership | null {
  const windowStart = Date.parse(`${input.from}T00:00:00Z`);
  const windowEnd = Date.parse(`${input.to}T23:59:59.999Z`);

  const events: Event[] = [];
  let order = 0;
  for (const history of input.histories) {
    const time = Date.parse(history.created);
    if (!Number.isFinite(time)) continue;
    for (const item of history.items) events.push({ time, order: order++, item });
  }
  events.sort((a, b) => a.time - b.time || a.order - b.order);

  const isStatus = (event: Event) => event.item.field === 'status';
  const isAssignee = (event: Event) => event.item.field === 'assignee';
  const statusIntoAcceptance = (event: Event) => isStatus(event) && ACCEPTANCE_STATUS_NAMES.has(norm(event.item.toString));
  const statusIntoProgress = (event: Event) => isStatus(event) && IN_PROGRESS_STATUS_NAMES.has(norm(event.item.toString));

  const accepted = events.filter(e => statusIntoAcceptance(e) && e.time >= windowStart && e.time <= windowEnd).pop();
  if (!accepted) return null;

  const started = events.filter(e => statusIntoProgress(e) && (e.time < accepted.time || (e.time === accepted.time && e.order < accepted.order))).pop();
  if (!started) return null;

  const assigneeEvents = events.filter(isAssignee);
  // Who held the ticket at the start: the first assignee change records the previous holder in `from`.
  let holder: PersonRef | null = assigneeEvents.length > 0
    ? (assigneeEvents[0].item.from ? { accountId: assigneeEvents[0].item.from, displayName: assigneeEvents[0].item.fromString || assigneeEvents[0].item.from } : null)
    : input.currentAssignee;
  for (const event of assigneeEvents) {
    if (event.time > started.time) break;
    holder = event.item.to ? { accountId: event.item.to, displayName: event.item.toString || event.item.to } : null;
  }
  if (!holder) return null;

  // Any reassignment strictly between starting work and the hand-over means there was no single owner.
  // A change at the same moment as the hand-over (the usual "assign to QA") happens after it and is allowed.
  const reassigned = assigneeEvents.some(e => e.time > started.time && e.time < accepted.time);
  if (reassigned) return null;

  return { owner: holder, startedAt: new Date(started.time).toISOString(), acceptedAt: new Date(accepted.time).toISOString() };
}
