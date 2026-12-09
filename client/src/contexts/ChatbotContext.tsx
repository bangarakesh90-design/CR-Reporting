import { createContext, useContext, useState, type ReactNode } from 'react';

export interface PageContext {
  pageName: string;
  projectName?: string;
  summary: string;
  /** Structured data for the page's deterministic/AI predefined questions (see client/src/chatbot/). */
  data?: unknown;
}

interface ChatbotContextType {
  ollamaUrl: string;
  setOllamaUrl: (url: string) => void;
  ollamaModel: string;
  setOllamaModel: (model: string) => void;
  pageContext: PageContext | null;
  setPageContext: (ctx: PageContext | null) => void;
}

const ChatbotContext = createContext<ChatbotContextType | null>(null);

const LS_URL = 'cr_ollama_url';
const LS_MODEL = 'cr_ollama_model';

export function ChatbotProvider({ children }: { children: ReactNode }) {
  const [ollamaUrl, setOllamaUrlState] = useState(
    () => localStorage.getItem(LS_URL) || 'http://localhost:11434',
  );
  const [ollamaModel, setOllamaModelState] = useState(
    () => localStorage.getItem(LS_MODEL) || '',
  );
  const [pageContext, setPageContext] = useState<PageContext | null>(null);

  function setOllamaUrl(url: string) {
    setOllamaUrlState(url);
    localStorage.setItem(LS_URL, url);
  }

  function setOllamaModel(model: string) {
    setOllamaModelState(model);
    localStorage.setItem(LS_MODEL, model);
  }

  return (
    <ChatbotContext.Provider value={{ ollamaUrl, setOllamaUrl, ollamaModel, setOllamaModel, pageContext, setPageContext }}>
      {children}
    </ChatbotContext.Provider>
  );
}

export function useChatbot() {
  const ctx = useContext(ChatbotContext);
  if (!ctx) throw new Error('useChatbot must be used within ChatbotProvider');
  return ctx;
}
