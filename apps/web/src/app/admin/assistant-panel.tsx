'use client';

import { useState } from 'react';
import { Loader2, MessageCircle, X } from 'lucide-react';
import { Button, Input } from '@church-connect/ui';
import { browserApi } from '@/lib/api';

const SUGGESTIONS = [
  'How many members do we have?',
  'How many follow-ups are pending?',
  'How much giving in the last 30 days?',
  'How was attendance recently?',
  'What events are coming up?',
  'How many pastoral cases are open?',
];

interface Turn {
  question: string;
  answer: string;
  denied: boolean;
}

/** Permission-aware assistant (R3): answers only what the caller may see. */
export function AssistantPanel() {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);

  async function ask(text: string) {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const result = await browserApi().insights.ask(text.trim());
      setTurns((prev) => [...prev, { question: text.trim(), answer: result.answer, denied: result.denied }]);
      setQuestion('');
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        { question: text.trim(), answer: err instanceof Error ? err.message : 'Could not answer.', denied: true },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        title="Ask Church Connect"
        className="fixed bottom-5 right-5 z-50 w-12 h-12 rounded-full bg-brand text-accent shadow-lg flex items-center justify-center hover:opacity-90 transition"
      >
        {open ? <X size={20} /> : <MessageCircle size={20} />}
      </button>
      {open ? (
        <div className="fixed bottom-20 right-5 z-50 w-[min(24rem,calc(100vw-2.5rem))] bg-[var(--cc-surface)] border border-[var(--cc-border)] rounded-[var(--cc-radius-lg)] shadow-xl flex flex-col max-h-[70vh]">
          <div className="px-4 py-3 border-b border-[var(--cc-border)]">
            <p className="font-heading font-semibold text-sm">Ask your data</p>
            <p className="text-xs text-[var(--cc-text-muted)]">
              Answers only the questions your permissions allow.
            </p>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {turns.length === 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => void ask(suggestion)}
                    className="text-xs px-2.5 py-1.5 rounded-full border border-[var(--cc-border)] hover:border-brand hover:text-brand transition"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            ) : null}
            {turns.map((turn, index) => (
              <div key={index} className="space-y-1">
                <p className="text-xs font-medium text-brand">{turn.question}</p>
                <p
                  className={`text-sm rounded-[var(--cc-radius)] px-3 py-2 ${
                    turn.denied
                      ? 'bg-[var(--cc-warning-bg)] text-[var(--cc-warning)]'
                      : 'bg-[var(--cc-surface-muted)] text-[var(--cc-text)]'
                  }`}
                >
                  {turn.answer}
                </p>
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
            className="p-3 border-t border-[var(--cc-border)] flex gap-2"
          >
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about members, giving…"
            />
            <Button type="submit" size="sm" disabled={busy || !question.trim()}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              Ask
            </Button>
          </form>
        </div>
      ) : null}
    </>
  );
}
