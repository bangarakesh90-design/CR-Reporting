export type QuestionCategory =
  | 'Performance'
  | 'Team Insights'
  | 'Delivery Risks'
  | 'Release Readiness'
  | 'Quality'
  | 'Productivity';

export type Tone = 'positive' | 'warning' | 'critical' | 'info' | 'neutral';

export type ResponseBlock =
  | { type: 'text'; text: string }
  | { type: 'kpi'; label: string; value: string | number; icon?: string; tone?: Tone; sub?: string }
  | { type: 'kpiGroup'; items: Array<{ label: string; value: string | number; icon?: string; tone?: Tone }> }
  | { type: 'progress'; label: string; percent: number; sub?: string; tone?: Tone }
  | { type: 'table'; columns: string[]; rows: Array<Array<string | number>> }
  | { type: 'barChart'; label?: string; data: Array<{ name: string; value: number }> }
  | { type: 'insight'; tone: Tone; title: string; detail: string }
  | { type: 'recommendation'; issue: string; evidence: string; action: string; refs?: string[] };

/** A predefined, page-specific question. Deterministic questions compute blocks directly
 *  from the page's already-fetched data with no LLM call. AI questions send a small,
 *  question-specific context (not the whole page) to Ollama for interpretation. */
export interface ChatQuestionDef<TData = unknown> {
  id: string;
  pageName: string;
  label: string;
  description: string;
  category: QuestionCategory;
  icon: string;
  mode: 'deterministic' | 'ai';
  buildBlocks?: (data: TData) => ResponseBlock[];
  buildAiContext?: (data: TData) => { contextText: string; groundingBlocks?: ResponseBlock[] };
}
