import type { ChatQuestionDef } from './types';
import { dashboardQuestions } from './questions/dashboardQuestions';
import { prDataQuestions } from './questions/prDataQuestions';
import { analyticsQuestions } from './questions/analyticsQuestions';
import { userMgmtQuestions } from './questions/userMgmtQuestions';

export type { DashboardChatData, DashboardTicket } from './questions/dashboardQuestions';
export type { PrDataChatData, PrChatRow } from './questions/prDataQuestions';
export type { AnalyticsChatData } from './questions/analyticsQuestions';
export type { UserMgmtChatData } from './questions/userMgmtQuestions';

/** Adding a new page's questions only requires appending its module here.
 *  Each page module is strongly typed internally (ChatQuestionDef<PageData>); the
 *  `any` cast here is only at this heterogeneous-aggregation boundary. */
const ALL_QUESTIONS: ChatQuestionDef<any>[] = [
  ...(dashboardQuestions as ChatQuestionDef<any>[]),
  ...(prDataQuestions as ChatQuestionDef<any>[]),
  ...(analyticsQuestions as ChatQuestionDef<any>[]),
  ...(userMgmtQuestions as ChatQuestionDef<any>[]),
];

export function getQuestionsForPage(pageName: string): ChatQuestionDef<any>[] {
  return ALL_QUESTIONS.filter(q => q.pageName === pageName);
}

export function getQuestionById(id: string): ChatQuestionDef<any> | undefined {
  return ALL_QUESTIONS.find(q => q.id === id);
}
