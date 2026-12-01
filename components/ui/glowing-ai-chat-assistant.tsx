'use client';

// components/ui/glowing-ai-chat-assistant.tsx
// FloatingAiAssistant: the written side of AI-BOS, a chat panel at the bottom
// right (status, tier, close; the conversation; a composer with attach, voice
// and send).
//
// Since 28 Nov 2026 AI-BOS is one (owner: "the sphere could be part of the AI
// assistant ... it could be one thing"). The AI-BOS sphere
// (components/guide/GuideSphere.tsx) took the place of this panel's round
// button: tap the sphere to talk (full screen since 29 Nov 2026), or Ask
// AI-BOS in the menu (or Ask in the header's search) to type here. A question
// the sphere is asked out loud comes into this same conversation, so what was
// said can be read here after; a panel that was open when the talk began is
// open again when it ends. The panel's Talk button starts the sphere; the
// earlier Talk (the browser's own speech, below) is only the fallback where
// the live talk cannot run, and it is full screen too.
//
// This is the SAME assistant as the embedded AI CFO panel (chat/AICFOChat): the
// conversation is shared via AiAssistantProvider. Long-press any
// [data-ai-explain] card to have it explained from the local knowledge base.

import { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useStore } from '@/lib/store';
import { TIERS } from '@/lib/tiers';
import { useAiAssistant, MAX_CHARS } from '@/lib/aiAssistant';
import { DEFAULT_PROMPTS } from '@/lib/aiKnowledge';
import AnswerCheck from '@/components/chat/AnswerCheck';
import ActionCard from '@/components/chat/ActionCard';
import RichText from '@/components/chat/RichText';
import QuestionsLeft from '@/components/chat/QuestionsLeft';
import { useTalkMode, type TalkPhase } from '@/lib/useTalkMode';
import { TALK_EVENT, startTalk as talkToSphere } from '@/lib/talkEvent';
import TalkOverlay from '@/components/talk/TalkOverlay';
import type { SpherePhase } from '@/components/talk/AibosSphere';

// The sphere's size (GuideSphere SIZE): the panel opens just above it.
const SPHERE = 56;

const TALK_WORDS: Record<Exclude<TalkPhase, 'off'>, string> = {
  briefing: 'Getting your brief…',
  speaking: 'Speaking…',
  listening: 'Listening…',
  thinking: 'Thinking…',
  resting: 'Waiting for you',
};

/** An answer as one plain paragraph, for a screen reader. */
function plain(text: string, cap = 400): string {
  const flat = text.replace(/[*_#>`|]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1').replace(/\s+/g, ' ').trim();
  return flat.length > cap ? `${flat.slice(0, cap).replace(/\s\S*$/, '')}…` : flat;
}

// ── Minimal stroke icons (2px, per visual_language_system.md) ────────────────
const Icon = {
  send: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path d="M22 2L11 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 2l-7 20-4-9-9-4 20-7z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  close: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  attach: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <path d="M21.44 11.05l-9.19 9.19a5 5 0 01-7.07-7.07l9.19-9.19a3 3 0 014.24 4.24l-9.2 9.19a1 1 0 01-1.41-1.41l8.49-8.49" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  spark: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <path d="M12 3l1.6 4.6L18 9.2l-4.4 1.6L12 15l-1.6-4.2L6 9.2l4.4-1.6L12 3z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M19 14l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  ),
  mic: (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M5 11a7 7 0 0014 0M12 18v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  ),
};

export function FloatingAiAssistant() {
  const router = useRouter();
  const {
    open, setOpen,
    messages, loading, status, online, suggestions, setSuggestions,
    sendMessage, pushAssistant, clearConversation, answerAction, setTalking,
  } = useAiAssistant();
  const tier = useStore((s) => s.tier);

  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const recognitionRef = useRef<any>(null);

  // ── The earlier Talk: the browser's own speech ─────────────────────────────
  // Only where the live talk cannot run (an old browser, no minutes left,
  // Google resting): the sphere hands over with TALK_EVENT (lib/talkEvent.ts),
  // and why shows under the sphere for a few seconds. It opens this panel
  // behind its full screen, so the conversation is here when it ends.
  const talk = useTalkMode({ messages, loading, sendMessage, pushAssistant, setSuggestions });
  const { start: talkStart, stop: talkStop } = talk;
  const talking = talk.phase !== 'off';
  const [talkWhy, setTalkWhy] = useState<string | null>(null);
  const startBrowserTalk = useCallback((why: string | null) => {
    recognitionRef.current?.stop();
    setOpen(true);
    setTalkWhy(why);
    talkStart();
  }, [setOpen, talkStart]);
  useEffect(() => {
    const onTalk = (e: Event) => startBrowserTalk((e as CustomEvent<{ why?: string | null } | null>).detail?.why ?? null);
    window.addEventListener(TALK_EVENT, onTalk);
    return () => window.removeEventListener(TALK_EVENT, onTalk);
  }, [startBrowserTalk]);
  useEffect(() => {
    if (!talkWhy) return;
    const t = setTimeout(() => setTalkWhy(null), 8000);
    return () => clearTimeout(t);
  }, [talkWhy]);
  // Closing the panel ends the conversation.
  useEffect(() => { if (!open && talking) talkStop(); }, [open, talking, talkStop]);
  // Jobs asked for while talking are logged as spoken. Only a change here is
  // passed on, so this never talks over the sphere's own live talk.
  const wasTalking = useRef(false);
  useEffect(() => {
    if (talking === wasTalking.current) return;
    wasTalking.current = talking;
    setTalking(talking);
  }, [talking, setTalking]);

  const submit = useCallback((text: string) => {
    if (!text.trim() || loading) return;
    atBottomRef.current = true;
    sendMessage(text);
    setInput('');
  }, [loading, sendMessage]);

  // Auto-scroll only when the user is already pinned to the bottom.
  useEffect(() => {
    if (messages.length && atBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, status]);

  const onBodyScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);

  // Not while the talk overlay is up: the box behind it took focus from the
  // overlay, so Tab and a screen reader were left behind it (audit 19 Nov 2026).
  useEffect(() => {
    if (open) setTimeout(() => { if (!document.querySelector('.talk-overlay')) inputRef.current?.focus(); }, 120);
  }, [open]);

  // Escape closes the panel (accessibility_system.md KEYBOARD RULE), unless the
  // full-screen talk over it took the key to end itself.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  // ── Voice input (progressive enhancement) ──────────────────────────────────
  const speechSupported = typeof window !== 'undefined' && (('SpeechRecognition' in window) || ('webkitSpeechRecognition' in window));
  const toggleVoice = useCallback(() => {
    if (!speechSupported) return;
    if (listening) { recognitionRef.current?.stop(); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new SR();
    // Follow the device locale, same as RecordActivity (audit #17). This mic
    // was left on en-US when the Record page was fixed — a Nyanja or Bemba
    // speaker dictating into the floating assistant still got English.
    rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
    rec.interimResults = true; rec.continuous = false;
    rec.onresult = (e: any) => {
      const transcript = Array.from(e.results).map((r: any) => r[0].transcript).join('');
      setInput(transcript.slice(0, MAX_CHARS));
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }, [listening, speechSupported]);

  // Attaching a file opens Upload a file, the one place files come in.
  const onAttach = useCallback(() => {
    setOpen(false);
    router.push('/dashboard/import');
  }, [setOpen, router]);

  const tierMeta = TIERS[tier] ?? TIERS.free;
  const paid = tier !== 'free';
  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(input); }
  };

  const hasUserMsg = messages.some((m) => m.role === 'user');
  // While talking the full screen shows only the sphere; a screen reader hears
  // what AI-BOS is doing and its latest answer. A job that waits for a yes is
  // answered out loud, or here in the conversation once the talk ends.
  const lastAnswer = [...messages].reverse().find((m) => m.role === 'assistant');
  const heardWords = talk.heard && talk.heard !== '…' ? talk.heard : '';
  const talkLive = talk.phase === 'off' ? ''
    : talk.phase === 'listening' ? (heardWords ? `You said: ${heardWords}` : TALK_WORDS.listening)
    : talk.phase === 'speaking' && lastAnswer?.content ? plain(lastAnswer.content)
    : TALK_WORDS[talk.phase];
  const canTapSphere = talk.phase === 'speaking' || talk.phase === 'briefing' || talk.phase === 'resting';

  return (
    <>
    {talking && (
      <TalkOverlay
        phase={talk.phase === 'resting' ? 'idle' : talk.phase as SpherePhase}
        live={talkLive}
        hint={talk.phase === 'resting' ? (talk.error ?? 'I did not catch anything. Tap the sphere and speak.') : talkWhy}
        onSphere={canTapSphere ? talk.interrupt : null}
        onEnd={talk.stop} />
    )}
    <div className="ai-fab-wrap" style={{ position: 'fixed', right: 24, bottom: 24, zIndex: 900, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 14, pointerEvents: 'none' }}>
      {/* ── Panel ──────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            role="dialog"
            aria-label="Ask AI-BOS"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.96 }}
            transition={{ duration: 0.26, ease: 'easeOut' }}
            className="ai-panel-glass ai-panel"
            style={{
              pointerEvents: 'auto',
              width: 'min(440px, calc(100vw - 32px))',
              height: 'min(640px, calc(100vh - 132px))',
            }}
          >
            {/* Header */}
            <div className="ai-panel-head" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 16px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
              <span className="bento-icon" aria-hidden="true" style={{ width: 44, height: 44 }}>{Icon.spark}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span className="bento-title ai-panel-name" style={{ display: 'block' }}>Ask AI-BOS</span>
                <span className="ai-panel-name" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--fs-label)', color: 'var(--text-3)' }}>
                  <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', background: online ? 'var(--text-1)' : 'var(--text-4)', flexShrink: 0 }} />
                  {online ? 'Ready' : 'Reconnecting…'}<span className="ai-panel-tier"> · {tierMeta.name}</span>
                </span>
              </div>
              <button type="button" onClick={talking ? talk.stop : () => talkToSphere()} className="pill"
                aria-pressed={talking}
                title={talking ? 'Stop talking' : 'Talk to AI-BOS out loud, full screen: it listens, shows you round and does the job'}
                style={talking ? { background: 'var(--text-1)', color: 'var(--bg-card)' } : undefined}>
                {Icon.mic}<span>{talking ? 'End' : 'Talk'}</span>
              </button>
              {messages.length > 0 && !talking && (
                <button type="button" onClick={clearConversation} disabled={loading} className="pill pill-quiet"
                  title="Start a new conversation. AI-BOS forgets this one.">
                  New chat
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="icon-pill">
                {Icon.close}
              </button>
            </div>

            {/* Body */}
            <div ref={scrollRef} onScroll={onBodyScroll} role="log" aria-live="polite" aria-label="Conversation"
              aria-busy={loading}
              style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 10 }}>

              {!hasUserMsg && messages.length === 0 && (
                <div style={{ margin: 'auto 0', paddingTop: 8 }}>
                  <p className="eyebrow">Your business, answered</p>
                  <p style={{ fontSize: 'var(--fs-h2)', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.25, color: 'var(--text-1)', margin: '0 0 8px' }}>
                    What would you like to know?
                  </p>
                  <p style={{ fontSize: 'var(--fs-body)', lineHeight: 1.6, color: 'var(--text-3)', margin: 0 }}>
                    Ask about any number you see, or <strong style={{ color: 'var(--text-1)', fontWeight: 600 }}>hold your finger on any card</strong> and AI-BOS explains what it is and why it matters.
                  </p>
                  <p style={{ fontSize: 'var(--fs-body)', lineHeight: 1.6, color: 'var(--text-3)', margin: '8px 0 0' }}>
                    Or tap <strong style={{ color: 'var(--text-1)', fontWeight: 600 }}>Talk</strong>, or the sphere, and just speak. AI-BOS answers out loud, shows you round the screen and does the job: a sale, an invoice, a reminder. Anything with money waits for your yes.
                  </p>
                </div>
              )}

              <AnimatePresence initial={false}>
                {messages.map((m, i) => (
                  <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }}
                    style={{ display: 'flex', flexDirection: 'column', alignItems: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                    <div style={{
                      maxWidth: '88%',
                      background: m.role === 'user' ? 'var(--text-1)' : 'var(--bg-card)',
                      border: m.role === 'user' ? 'none' : '1px solid var(--border-md)',
                      borderRadius: m.role === 'user' ? '16px 16px 6px 16px' : '16px 16px 16px 6px',
                      padding: '12px 16px',
                      fontSize: 'var(--fs-body)',
                    }}>
                      {m.role === 'assistant'
                        ? <RichText text={m.content} />
                        : <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--bg-card)' }}>{m.content}</p>}
                      <p style={{ fontSize: 'var(--fs-label)', margin: '5px 0 0', textAlign: m.role === 'user' ? 'right' : 'left', color: m.role === 'user' ? 'color-mix(in srgb, var(--bg-card) 75%, transparent)' : 'var(--text-4)' }}>
                        {m.timestamp}
                      </p>
                    </div>
                    {m.role === 'assistant' && m.actions?.map((job) => (
                      <ActionCard key={job.id} job={job} busy={loading} onAnswer={answerAction} />
                    ))}
                    {m.role === 'assistant' && m.reads !== undefined && !m.ephemeral
                      && !(m.actions?.length && !m.reads.length) && (
                      <AnswerCheck
                        message={m}
                        question={messages[i - 1]?.role === 'user' ? messages[i - 1].content : undefined}
                        settled={!(loading && i === messages.length - 1)}
                      />
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>

              {status && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <div role="status" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-md)', borderRadius: '16px 16px 16px 6px', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ display: 'flex', gap: 5 }} aria-hidden="true">
                      {[0, 1, 2].map((i) => (
                        <motion.span key={i} animate={{ y: [0, -5, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: i * 0.15 }}
                          style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--text-4)', display: 'block' }} />
                      ))}
                    </span>
                    <span style={{ fontSize: 'var(--fs-body)', color: 'var(--text-3)' }}>{status}</span>
                  </div>
                </motion.div>
              )}

              {/* Suggested prompts */}
              {suggestions.length > 0 && !loading && (
                <div className="chips" style={{ marginTop: 4 }}>
                  {suggestions.map((p) => (
                    <button key={p} type="button" className="chip" onClick={() => submit(p)} style={{ whiteSpace: 'normal', textAlign: 'left' }}>
                      {p}
                    </button>
                  ))}
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Talk strip: what AI-BOS is doing, what it heard */}
            {(talking || talk.error) && (
              <div role="status" aria-live="polite"
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
                {talking && <TalkOrb phase={talk.phase} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  {talking ? (
                    <>
                      <span style={{ display: 'block', fontSize: 'var(--fs-body)', fontWeight: 600, color: 'var(--text-1)' }}>
                        {TALK_WORDS[talk.phase as Exclude<TalkPhase, 'off'>]}
                      </span>
                      <span style={{ display: 'block', fontSize: 'var(--fs-label)', color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {talk.heard && talk.heard !== '…' ? `“${talk.heard}”`
                          : talk.phase === 'listening' ? 'Speak now. Say “that’s all” to finish.'
                          : talk.phase === 'resting' ? (talk.error ?? 'Tap Talk now when you are ready.')
                          : 'Tap Talk now to speak over AI-BOS.'}
                      </span>
                    </>
                  ) : (
                    <span style={{ fontSize: 'var(--fs-label)', color: 'var(--text-2)' }}>{talk.error}</span>
                  )}
                </div>
                {(talk.phase === 'speaking' || talk.phase === 'briefing' || talk.phase === 'resting') && (
                  <button type="button" className="pill pill-quiet" onClick={talk.interrupt}>Talk now</button>
                )}
                {!talking && (
                  <button type="button" className="pill pill-quiet" onClick={talk.clearError}>OK</button>
                )}
              </div>
            )}

            {/* Composer */}
            <div style={{ padding: '12px 14px 14px', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
              <div className="composer" style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--bg-card)', border: '1px solid var(--border-md)', borderRadius: 'var(--radius-lg)', padding: '12px 12px 8px 16px', boxShadow: 'var(--shadow-card)' }}>
                <label htmlFor="ai-assistant-input" className="sr-only">Ask AI-BOS</label>
                <textarea id="ai-assistant-input" ref={inputRef} value={input} rows={2}
                  onChange={(e) => setInput(e.target.value.slice(0, MAX_CHARS))} onKeyDown={handleKey}
                  placeholder="Ask anything, or long-press a card to learn about it…"
                  maxLength={MAX_CHARS} disabled={loading}
                  style={{ width: '100%', background: 'transparent', border: 'none', resize: 'none', fontSize: 'var(--fs-body)', color: 'var(--text-1)', lineHeight: 1.5, maxHeight: 110, overflow: 'auto' }} />

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <ToolBtn label="Attach data" onClick={onAttach}>{Icon.attach}</ToolBtn>
                    <ToolBtn label="Suggested questions" onClick={() => setSuggestions(DEFAULT_PROMPTS)}>{Icon.spark}</ToolBtn>
                    {speechSupported && (
                      <ToolBtn label={listening ? 'Stop voice input' : 'Voice input'} onClick={toggleVoice} active={listening}>{Icon.mic}</ToolBtn>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
                    {/* The day's AI questions left (owner, 1 Dec 2026). The character
                        count makes room for it: it shows only near the limit. */}
                    <QuestionsLeft />
                    {input.length > MAX_CHARS * 0.8 && (
                      <span style={{ fontSize: 'var(--fs-label)', color: input.length > MAX_CHARS * 0.9 ? 'var(--warn)' : 'var(--text-4)' }}>
                        {input.length}/{MAX_CHARS}
                      </span>
                    )}
                    <button type="button" onClick={() => submit(input)} disabled={!input.trim() || loading} aria-label="Send message"
                      className="icon-pill"
                      style={input.trim() && !loading ? { background: 'var(--brand-fill)', color: 'var(--on-brand)' } : { cursor: 'not-allowed', color: 'var(--text-4)' }}>
                      {Icon.send}
                    </button>
                  </div>
                </div>
              </div>

              <p style={{ margin: '8px 0 0', fontSize: 'var(--fs-label)', color: 'var(--text-3)' }}>
                <kbd style={{ border: '1px solid var(--border-md)', borderRadius: 'var(--radius-sm)', padding: '1px 6px', color: 'var(--text-2)', fontFamily: 'inherit' }}>Shift + Enter</kbd> for a new line
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* The sphere's place (components/guide/GuideSphere.tsx): the panel opens above it. */}
      <div aria-hidden="true" style={{ width: SPHERE, height: SPHERE, flexShrink: 0 }} />
    </div>
    </>
  );
}

// The talk indicator: one ink dot that breathes while listening and pulses
// while AI-BOS speaks, still while it thinks.
function TalkOrb({ phase }: { phase: TalkPhase }) {
  const moving = phase === 'listening' || phase === 'speaking' || phase === 'briefing';
  return (
    <span aria-hidden="true" style={{ position: 'relative', width: 36, height: 36, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {moving && (
        <motion.span
          animate={{ scale: [1, phase === 'listening' ? 1.55 : 1.3, 1], opacity: [0.35, 0, 0.35] }}
          transition={{ duration: phase === 'listening' ? 1.4 : 0.8, repeat: Infinity, ease: 'easeOut' }}
          style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid var(--text-1)' }}
        />
      )}
      <motion.span
        animate={phase === 'thinking' ? { opacity: [1, 0.4, 1] } : { opacity: 1 }}
        transition={{ duration: 1, repeat: phase === 'thinking' ? Infinity : 0 }}
        style={{ width: 16, height: 16, borderRadius: '50%', background: 'var(--text-1)', display: 'block' }}
      />
    </span>
  );
}

// Small composer tool button.
function ToolBtn({ children, label, onClick, active }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={active || undefined}
      className="icon-pill" style={active ? { background: 'var(--text-1)', color: 'var(--bg-card)' } : { background: 'transparent' }}>
      {children}
    </button>
  );
}

export default FloatingAiAssistant;
