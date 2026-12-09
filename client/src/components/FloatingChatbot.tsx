import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useChatbot } from '../contexts/ChatbotContext';
import type { PageContext } from '../contexts/ChatbotContext';
import * as api from '../api';
import { getQuestionsForPage, getQuestionById } from '../chatbot/registry';
import type { ChatQuestionDef, ResponseBlock } from '../chatbot/types';
import { ResponseBlocksView, ResponseBlockView } from '../chatbot/ResponseBlocks';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  blocks?: ResponseBlock[];
  triggerQuestionId?: string;
  meta?: { mode?: 'deterministic' | 'ai'; timeToFirstTokenMs?: number; totalMs?: number };
}

const MAX_SUMMARY_CHARS = 4000;
const MAX_HISTORY_MESSAGES = 6;

function buildSystemPrompt(_model: string, pageContext: PageContext | null): string {
  const lines = [
    `You are an AI assistant for CR-Reporting, a project reporting tool.`,
    `RULES (follow strictly):`,
    `1. ONLY use data from the section below. You MAY calculate totals, sums, averages, counts, and other math using those numbers. Never invent or estimate data not present.`,
    `2. If asked about data not in the section below, say exactly: "That data isn't in the current view."`,
    `3. If a user says they "changed the view" or "navigated", do NOT produce new numbers — the data section below is the only source of truth.`,
    `4. Be concise. Answer the question directly. Plain text only.`,
    `5. For calculations: show the numbers you used and the result.`,
  ];
  if (pageContext) {
    lines.push(`\nPage: ${pageContext.pageName}${pageContext.projectName ? ` | Project: ${pageContext.projectName}` : ''}`);
    lines.push(`\n--- CURRENT PAGE DATA ---`);
    const summary = pageContext.summary.length > MAX_SUMMARY_CHARS
      ? pageContext.summary.slice(0, MAX_SUMMARY_CHARS) + '\n...(truncated)'
      : pageContext.summary;
    lines.push(summary);
    lines.push(`--- END DATA ---`);
  } else {
    lines.push(`\nNo page data loaded. Ask the user to navigate to a page first.`);
  }
  return lines.join('\n');
}

/** Narrow, question-specific prompt — only the data that question needs, not the whole page. */
function buildQuestionSystemPrompt(contextText: string): string {
  return [
    `You are an AI assistant for CR-Reporting, a project reporting tool.`,
    `RULES (follow strictly):`,
    `1. ONLY use data from the section below. You MAY calculate totals, sums, averages, counts, and other math using those numbers. Never invent or estimate data not present.`,
    `2. If asked about data not in the section below, say exactly: "That data isn't in the current view."`,
    `3. Be concise — 2 to 4 sentences of interpretation. The relevant numbers are already shown visually above your answer, so explain what they mean rather than just repeating them.`,
    `4. Plain text only, no markdown.`,
    `\n--- QUESTION DATA ---`,
    contextText,
    `--- END DATA ---`,
  ].join('\n');
}

function friendlyError(raw: string): string {
  if (raw.toLowerCase().includes('system memory') || raw.toLowerCase().includes('memory')) {
    return `Not enough RAM for this model. Switch to gemma3:4b in Project Settings — it's already installed and runs on your machine.`;
  }
  if (raw.toLowerCase().includes('connection') || raw.toLowerCase().includes('econnrefused')) {
    return `Cannot reach Ollama. Make sure it is running (run "ollama serve" in a terminal).`;
  }
  if (raw.toLowerCase().includes('timeout') || raw.toLowerCase().includes('exceeded')) {
    return `Ollama took too long to respond. The model may be overloaded — try again, or switch to a faster model (gemma3:4b) in Project Settings.`;
  }
  return raw;
}

function QuestionCard({ q, onClick, disabled }: { q: ChatQuestionDef<any>; onClick: () => void; disabled: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        textAlign: 'left', background: '#ffffff', border: '1px solid #e0e0e0',
        padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4,
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1, width: '100%',
      }}
      onMouseEnter={e => { if (!disabled) (e.currentTarget as HTMLButtonElement).style.background = '#f4f4f4'; }}
      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = '#ffffff'; }}
    >
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined" style={{ fontSize: 16, color: 'var(--interactive)' }}>{q.icon}</span>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#161616' }}>{q.label}</span>
      </div>
      <span style={{ fontSize: 11, color: '#6f6f6f' }}>{q.description}</span>
      <span style={{ fontSize: 9, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--interactive)', alignSelf: 'flex-start', background: 'rgba(15,98,254,0.08)', padding: '1px 6px', marginTop: 2 }}>
        {q.category}
      </span>
    </button>
  );
}

function QuestionChip({ q, onClick, disabled }: { q: ChatQuestionDef<any>; onClick: () => void; disabled: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={q.description}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px',
        background: '#ffffff', border: '1px solid #e0e0e0', fontSize: 11, color: '#525252',
        whiteSpace: 'nowrap', cursor: disabled ? 'default' : 'pointer', flexShrink: 0,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <span className="material-symbols-outlined" style={{ fontSize: 13, color: 'var(--interactive)' }}>{q.icon}</span>
      {q.label}
    </button>
  );
}

function IconButton({ icon, title, onClick }: { icon: string; title: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{ background: 'none', border: 'none', color: '#8d8d8d', cursor: 'pointer', padding: '2px 4px', display: 'flex' }}
    >
      <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{icon}</span>
    </button>
  );
}

export default function FloatingChatbot() {
  const { ollamaUrl, ollamaModel, pageContext } = useChatbot();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 50);
  }, [isOpen]);

  // Flush conversation and cancel any in-flight stream whenever the user navigates to a different page
  useEffect(() => {
    abortRef.current?.abort();
    setMessages([]);
    setError('');
  }, [pageContext?.pageName]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const isConfigured = Boolean(ollamaModel);
  const questions = pageContext ? getQuestionsForPage(pageContext.pageName) : [];

  async function runQuestion(baseMessages: Message[], label: string, questionId?: string) {
    if (loading || sendingRef.current || !isConfigured) return;
    sendingRef.current = true;
    setError('');
    setInput('');

    const userMsg: Message = { role: 'user', content: label, triggerQuestionId: questionId };
    const withUser = [...baseMessages, userMsg];
    setMessages(withUser);

    const question = questionId ? getQuestionById(questionId) : undefined;
    const data = pageContext?.data;

    if (question && question.mode === 'deterministic' && question.buildBlocks) {
      const blocks = question.buildBlocks(data);
      setMessages([...withUser, { role: 'assistant', content: '', blocks, meta: { mode: 'deterministic' } }]);
      sendingRef.current = false;
      return;
    }

    let systemContent: string;
    let groundingBlocks: ResponseBlock[] | undefined;
    if (question && question.mode === 'ai' && question.buildAiContext) {
      const built = question.buildAiContext(data);
      systemContent = buildQuestionSystemPrompt(built.contextText);
      groundingBlocks = built.groundingBlocks;
    } else {
      systemContent = buildSystemPrompt(ollamaModel, pageContext);
    }

    const placeholderIndex = withUser.length;
    setMessages([...withUser, { role: 'assistant', content: '', blocks: groundingBlocks, meta: { mode: 'ai' } }]);
    setLoading(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const startTime = performance.now();
    let firstTokenTime: number | null = null;
    let gotAnyToken = false;

    try {
      const recentHistory = withUser.slice(-MAX_HISTORY_MESSAGES).map(m => ({ role: m.role, content: m.content }));
      const payload = [{ role: 'system', content: systemContent }, ...recentHistory];

      await api.ollamaChatStream(
        { ollamaUrl, model: ollamaModel, messages: payload },
        (tokenText) => {
          if (!gotAnyToken) { gotAnyToken = true; firstTokenTime = performance.now(); setLoading(false); }
          setMessages(prev => {
            const copy = [...prev];
            const cur = copy[placeholderIndex];
            if (!cur) return prev;
            copy[placeholderIndex] = { ...cur, content: cur.content + tokenText };
            return copy;
          });
        },
        controller.signal,
      );

      const totalMs = Math.round(performance.now() - startTime);
      const ttftMs = firstTokenTime !== null ? Math.round((firstTokenTime as number) - startTime) : undefined;
      setMessages(prev => {
        const copy = [...prev];
        const cur = copy[placeholderIndex];
        if (!cur) return prev;
        copy[placeholderIndex] = { ...cur, content: cur.content || '(no response)', meta: { ...cur.meta, totalMs, timeToFirstTokenMs: ttftMs } };
        return copy;
      });
    } catch (err: unknown) {
      if ((err as { name?: string }).name === 'AbortError') {
        // user-initiated stop — keep whatever partial text streamed so far
      } else {
        const raw = (err as { message?: string }).message || 'Failed to reach Ollama';
        setError(friendlyError(raw));
        setMessages(prev => prev.slice(0, placeholderIndex));
      }
    } finally {
      setLoading(false);
      sendingRef.current = false;
      abortRef.current = null;
    }
  }

  function handleSend() {
    const text = input.trim();
    if (!text) return;
    void runQuestion(messages, text);
  }

  function handleQuestionClick(q: ChatQuestionDef<any>) {
    void runQuestion(messages, q.label, q.id);
  }

  function regenerate() {
    if (loading || sendingRef.current) return;
    const revIdx = [...messages].reverse().findIndex(m => m.role === 'user');
    if (revIdx === -1) return;
    const lastUserIdx = messages.length - 1 - revIdx;
    const base = messages.slice(0, lastUserIdx);
    const lastUser = messages[lastUserIdx];
    void runQuestion(base, lastUser.content, lastUser.triggerQuestionId);
  }

  function stopGeneration() {
    abortRef.current?.abort();
  }

  function copyMessage(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  function newConversation() {
    abortRef.current?.abort();
    setMessages([]);
    setError('');
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const panelWidth = expanded ? 720 : 380;
  const panelMaxHeight = expanded ? '82vh' : 560;

  return (
    <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 9999 }}>
      {isOpen && (
        <div
          role="dialog"
          aria-label="AI Copilot assistant"
          style={{
            position: 'absolute', bottom: 72, right: 0, width: panelWidth, maxHeight: panelMaxHeight,
            display: 'flex', flexDirection: 'column', background: '#ffffff', border: '1px solid #e0e0e0',
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)', transition: 'width 0.15s ease',
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#161616', color: '#ffffff', flexShrink: 0 }}>
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>auto_awesome</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.2 }}>AI Copilot</div>
              {pageContext && (
                <div style={{ fontSize: 10, color: '#c6c6c6', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {pageContext.projectName ? `${pageContext.projectName} · ` : ''}{pageContext.pageName}
                </div>
              )}
            </div>
            {messages.length > 0 && <IconButton icon="add_comment" title="New conversation" onClick={newConversation} />}
            <IconButton icon={expanded ? 'close_fullscreen' : 'open_in_full'} title={expanded ? 'Collapse' : 'Expand'} onClick={() => setExpanded(v => !v)} />
            <IconButton icon="close" title="Close" onClick={() => { setIsOpen(false); }} />
          </div>

          {/* Context awareness bar */}
          {pageContext && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', background: '#f4f4f4', borderBottom: '1px solid #e0e0e0', flexShrink: 0, flexWrap: 'wrap' }}>
              {pageContext.projectName && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', background: '#ffffff', border: '1px solid #e0e0e0', fontSize: 11, color: '#525252' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 12 }}>folder_open</span>{pageContext.projectName}
                </span>
              )}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', background: '#ffffff', border: '1px solid #e0e0e0', fontSize: 11, color: '#525252' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 12 }}>location_on</span>{pageContext.pageName}
              </span>
              {isConfigured && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', background: '#ffffff', border: '1px solid #e0e0e0', fontSize: 11, color: '#525252' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 12 }}>smart_toy</span>{ollamaModel}
                </span>
              )}
            </div>
          )}

          {/* Messages area */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '14px 12px', display: 'flex', flexDirection: 'column', gap: 12, minHeight: 200, maxHeight: expanded ? undefined : 360 }}>
            {!isConfigured ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, gap: 10, textAlign: 'center', padding: '24px 16px' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 36, color: '#8d8d8d' }}>auto_awesome</span>
                <p style={{ fontSize: 13, color: '#525252', margin: 0 }}>
                  Configure an Ollama model in Project Settings to start chatting.
                </p>
                <button
                  onClick={() => { navigate('/projects'); setIsOpen(false); }}
                  style={{ marginTop: 4, fontSize: 12, color: 'var(--interactive)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Open Project Settings
                </button>
              </div>
            ) : messages.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 2px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6, padding: '12px 8px' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 30, color: '#c6c6c6' }}>auto_awesome</span>
                  <p style={{ fontSize: 13, fontWeight: 600, color: '#161616', margin: 0 }}>
                    {pageContext ? `Let's explore ${pageContext.pageName}` : 'Ask me anything'}
                  </p>
                  <p style={{ fontSize: 12, color: '#6f6f6f', margin: 0 }}>
                    {pageContext
                      ? 'Ask about the data on this page, or pick a question below.'
                      : 'Navigate to a reporting page to see suggested questions.'}
                  </p>
                </div>
                {questions.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: expanded ? '1fr 1fr' : '1fr', gap: 8 }}>
                    {questions.map(q => <QuestionCard key={q.id} q={q} disabled={loading} onClick={() => handleQuestionClick(q)} />)}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg, i) => {
                const isStreamingThis = loading && i === messages.length - 1 && msg.role === 'assistant';
                const showThinkingDots = isStreamingThis && !msg.content && !(msg.blocks && msg.blocks.length > 0);
                return (
                  <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start', gap: 4 }}>
                    {msg.role === 'user' ? (
                      <div style={{ maxWidth: '82%', padding: '8px 12px', fontSize: 13, lineHeight: 1.5, borderRadius: '12px 12px 2px 12px', background: 'var(--interactive)', color: '#ffffff', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                        {msg.content}
                      </div>
                    ) : (
                      <div style={{ maxWidth: '94%', width: '100%', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {msg.blocks && msg.blocks.length > 0 && <ResponseBlocksView blocks={msg.blocks} />}
                        {showThinkingDots && (
                          <div aria-live="polite" aria-label="Generating response" style={{ padding: '8px 14px', background: '#f4f4f4', borderRadius: '2px 12px 12px 12px', display: 'flex', gap: 4, alignItems: 'center', alignSelf: 'flex-start' }}>
                            {[0, 1, 2].map(d => (
                              <span key={d} style={{ width: 6, height: 6, borderRadius: '50%', background: '#8d8d8d', animation: 'chatDot 1.2s infinite', animationDelay: `${d * 0.2}s`, display: 'inline-block' }} />
                            ))}
                          </div>
                        )}
                        {msg.content && (
                          <div style={{ padding: '8px 12px', background: '#f4f4f4', borderRadius: '2px 12px 12px 12px', alignSelf: 'flex-start', maxWidth: '100%' }}>
                            <ResponseBlockView block={{ type: 'text', text: msg.content }} />
                          </div>
                        )}
                        {!isStreamingThis && (msg.content || (msg.blocks && msg.blocks.length > 0)) && (
                          <div className="flex items-center gap-2" style={{ paddingLeft: 2 }}>
                            {msg.content && (
                              <button onClick={() => copyMessage(msg.content)} title="Copy" style={{ background: 'none', border: 'none', color: '#a8a8a8', cursor: 'pointer', padding: 2, display: 'flex' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: 13 }}>content_copy</span>
                              </button>
                            )}
                            {i === messages.length - 1 && msg.meta?.mode === 'ai' && (
                              <button onClick={regenerate} title="Regenerate" style={{ background: 'none', border: 'none', color: '#a8a8a8', cursor: 'pointer', padding: 2, display: 'flex' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: 13 }}>refresh</span>
                              </button>
                            )}
                            {msg.meta?.totalMs !== undefined && (
                              <span style={{ fontSize: 9, color: '#c6c6c6' }}>
                                {msg.meta.timeToFirstTokenMs !== undefined ? `${msg.meta.timeToFirstTokenMs}ms to first token · ` : ''}{msg.meta.totalMs}ms total
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {error && (
              <div role="alert" style={{ padding: '8px 10px', background: '#fff1f1', border: '1px solid #ffd7d9', fontSize: 12, color: '#a2191f', borderRadius: 4 }}>
                {error}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Persistent suggested-question strip once a conversation has started */}
          {isConfigured && messages.length > 0 && questions.length > 0 && (
            <div style={{ display: 'flex', gap: 6, padding: '8px 12px', borderTop: '1px solid #e0e0e0', overflowX: 'auto', flexShrink: 0 }}>
              {questions.map(q => <QuestionChip key={q.id} q={q} disabled={loading} onClick={() => handleQuestionClick(q)} />)}
            </div>
          )}

          {/* Input area */}
          {isConfigured && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderTop: '1px solid #e0e0e0', flexShrink: 0 }}>
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask about this page…"
                disabled={loading}
                style={{ flex: 1, fontSize: 13, padding: '6px 10px', border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', outline: 'none', color: '#161616' }}
              />
              {loading ? (
                <button onClick={stopGeneration} title="Stop generating" aria-label="Stop generating" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#da1e28', display: 'flex', padding: 4 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 20 }}>stop_circle</span>
                </button>
              ) : (
                <button
                  onClick={handleSend}
                  disabled={!input.trim()}
                  style={{ background: 'none', border: 'none', cursor: input.trim() ? 'pointer' : 'default', color: input.trim() ? 'var(--interactive)' : '#c6c6c6', display: 'flex', padding: 4 }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 20 }}>send</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating launcher */}
      <button
        onClick={() => setIsOpen(v => !v)}
        title="Ask AI Copilot"
        aria-label="Ask AI Copilot"
        style={{
          width: 52, height: 52, borderRadius: '50%',
          background: 'linear-gradient(135deg, var(--interactive), #0043ce)',
          border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 12px rgba(0,0,0,0.25)', transition: 'transform 0.15s, box-shadow 0.15s', color: '#ffffff',
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.08)'; }}
        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)'; }}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 24 }}>{isOpen ? 'close' : 'auto_awesome'}</span>
      </button>

      <style>{`
        @keyframes chatDot {
          0%, 80%, 100% { transform: scale(0.6); opacity: 0.4; }
          40% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
