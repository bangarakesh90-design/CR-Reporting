import type { BounceComment } from './releaseBounceComments';
import type { BounceRequirements } from './releaseBounceRequirements';

export interface BounceAnalysis {
  method: 'Local preliminary assessment';
  reason: string;
  avoidability: string;
  summary: string;
  findings: Array<{
    cause: string; missing: string; prevention: string;
    commentId: string; feedback: string;
    requirement: { field: string; excerpt: string } | null;
  }>;
  limitations: string[];
}

const stopWords = new Set('the a an and or of to in on for from with at by as is are was were be been being it its this that these those should shall must will would could can have has had not no only all any when then than if each user users field fields show shows showing need needs please do does did into also we you they their our there here'.split(' '));
const tokens = (text: string) => new Set(text.toLowerCase().replace(/https?:\/\/\S+/g, '').match(/[a-z]{3,}/g)?.filter(word => !stopWords.has(word)).map(word => word.replace(/(?:ing|s)$/, '')) || []);
const normalize = (text: string) => text.replace(/[’‘]/g, "'");

export function analyzeBounce(ticket: { acceptedAt: string; bouncedAt: string | null; comments?: BounceComment[]; commentsError?: string }, requirements: BounceRequirements): BounceAnalysis {
  const result: BounceAnalysis = {
    method: 'Local preliminary assessment', reason: 'Needs review', avoidability: 'Cannot determine', summary: '', findings: [],
    limitations: ['This local assessment matches feedback wording to current requirement text; it does not establish developer fault or a confirmed root cause.',
      'Only the three comments shown are assessed. Linked tickets, Figma designs, screenshots, code and test results have not been inspected.'],
  };
  if (requirements.changedAfterAcceptance) result.limitations.push('Requirement text changed after entry to Acceptance Testing. The current wording cannot prove what was required during development.');
  else result.limitations.push('Current requirement text is used; the specification at the start of development has not been reconstructed.');
  if (requirements.error) result.limitations.push(requirements.error);
  if (!requirements.sources.length) result.limitations.push('No readable requirement text is available for comparison.');
  if (ticket.commentsError || !ticket.comments) {
    result.summary = 'Comments are unavailable, so the feedback and its cause cannot be assessed.';
    return result;
  }
  // Historical coordination is useful context, but is not evidence of this testing failure.
  const feedbackComments = ticket.comments.filter(comment => Date.parse(comment.createdAt) >= Date.parse(ticket.acceptedAt)
    && Date.parse(comment.createdAt) <= Date.parse(ticket.bouncedAt || '')
    && (!comment.updatedAt || Date.parse(comment.updatedAt) <= Date.parse(ticket.bouncedAt || '')));
  if (ticket.comments.some(comment => comment.updatedAt && Date.parse(comment.updatedAt) > Date.parse(ticket.bouncedAt || ''))) {
    result.limitations.push('Comments edited after the bounce are displayed for context but excluded from the assessment because their historical wording is unknown.');
  }
  if (!feedbackComments.length) {
    result.summary = ticket.comments.length
      ? 'The available comments do not provide unedited feedback from this Acceptance Testing period. They cannot establish what caused this bounce.'
      : 'No comments are available at or before this bounce. The missing behavior and avoidability cannot be determined.';
    return result;
  }
  const clauses = requirements.sources.flatMap(source => source.text.split(/\n+|(?<=[.!?])\s+/).map(excerpt => ({ field: source.field, excerpt: excerpt.trim() })).filter(clause => clause.excerpt.length > 12));
  for (const comment of feedbackComments) {
    for (const raw of comment.body.split(/\n+/)) {
      const feedback = raw.replace(/\[Attachment:[^\]]*\]/g, '').replace(/^[\s•*-]+/, '').trim();
      if (!feedback || feedback.startsWith('@') || /^(?:CC\b|Feedback from|Comments from|https?:\/\/)/i.test(feedback)) continue;
      const text = normalize(feedback);
      // Positive checks and general coordination are not defects.
      if (/^\[Y\]|(?:working|works|looks) (?:fine|good)|behavior is intentional|will perform|moving (?:this ticket|to)/i.test(text)
        && !/only request|but |however /i.test(text)) continue;
      const scope = /new requirement|out of scope|additional field types|originally called out|removed that blurb|after these.*mockups|(?:figma|mockups?).*(?:updated|changed)|(?:updated|changed).*\b(?:figma|mockups?)\b|need to update the treatment/i.test(text);
      const clarification = /discrepancy|clarif|not specified|unclear|what should|shouldn't you/i.test(text);
      const environment = /not deployed|wrong build|stale cache|configuration issue|test data (?:issue|problem)|environment (?:issue|problem)|deployment (?:issue|problem)/i.test(text);
      const defect = /doesn't|don't (?:see|have)|does not|do not (?:see|have)|missing|incorrect|wrong|fails?\b|broken|cannot|can't|still see|not automatically|not (?:shown|showing|working|implemented)|only (?:shows?|has|searches)|weird|goes off|look strange|instead of|doesn’t/i.test(text);
      const request = /\bshould\b|\bplease\b|^(?:update|change|show|hide|remove|add|move|increase|bold|wrap|truncate|use|invert|don't show)\b/i.test(text);
      if (!scope && !clarification && !environment && !defect && !request) continue;
      const terms = tokens(text);
      let match: { field: string; excerpt: string } | null = null;
      let best = 0;
      for (const clause of clauses) {
        const required = tokens(clause.excerpt);
        const overlap = [...terms].filter(term => required.has(term)).length;
        const score = overlap / Math.max(1, Math.min(terms.size, required.size));
        if (overlap >= 3 && score >= 0.5 && score > best) { match = clause; best = score; }
      }
      let cause: string;
      let prevention: string;
      if (environment) {
        cause = 'Possible environment or deployment issue';
        prevention = 'Verify the deployed build, configuration and test data before acceptance testing; reproduce the reported behavior on the intended build.';
      } else if (scope) {
        cause = 'Possible scope or design change';
        prevention = 'Confirm when the requested behavior was agreed and update the acceptance criteria and design together before further development.';
      } else if (clarification) {
        cause = 'Possible requirement ambiguity';
        prevention = 'Resolve the specific question with the requirement owner and record a testable example before implementation.';
      } else if (match && defect && !requirements.changedAfterAcceptance
        && !/\b(?:must|should|shall|do|does|can) not\b|\bnever\b|mustn't|shouldn't/i.test(normalize(match.excerpt))) {
        cause = 'Possible missed requirement';
        prevention = 'Check the cited requirement against the specification agreed before development, then add a regression test for the behavior reported below.';
      } else if (defect) {
        cause = 'Possible implementation or test gap';
        prevention = 'Reproduce the reported issue and add the failing scenario to pre-acceptance checks. Verify the original specification before assigning a cause.';
      } else {
        cause = 'UX or behavior request — scope needs review';
        prevention = 'Compare this request with the design and acceptance criteria agreed before development. Confirm whether it is an omission or a new expectation.';
      }
      result.findings.push({ cause, missing: feedback, prevention, commentId: comment.id, feedback, requirement: match });
    }
  }
  if (!result.findings.length) {
    result.summary = 'The available testing-period comments do not contain enough explicit feedback for this local assessment to identify a gap. Review the comments and linked evidence.';
    return result;
  }
  const causes = [...new Set(result.findings.map(finding => finding.cause))];
  result.reason = causes.length === 1 ? causes[0] : 'Mixed feedback — review each finding';
  const preventable = result.findings.some(finding => ['Possible missed requirement', 'Possible implementation or test gap', 'Possible environment or deployment issue'].includes(finding.cause));
  result.avoidability = preventable ? 'Potentially avoidable — verification needed' : 'Cannot determine from the available evidence';
  result.summary = `${result.findings.length} feedback item${result.findings.length === 1 ? '' : 's'} identified. ${preventable ? 'Earlier requirement checks or testing may have caught some items; confirm the original scope and reproduce the issue.' : 'The feedback may reflect clarification or a changed expectation; confirm the original scope before treating it as a development omission.'}`;
  return result;
}
