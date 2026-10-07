import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from '../firebase/config';
import useGameState    from '../hooks/useGameState';
import {
  subscribeToQuestions,
  subscribeToAnswerKeys,
  subscribeToPlayers,
  saveSession,
  advanceToResults,
  migrateAnswerKeys,
  updateGameState,
  applyQuestionOrder,
  randomizeQuestionOrder,
} from '../firebase/db';
import LoginScreen     from '../components/admin/LoginScreen';
import QuestionEditor  from '../components/admin/QuestionEditor';
import GameControl     from '../components/admin/GameControl';
import HostControl     from '../components/admin/HostControl';
import SessionHistory  from '../components/admin/SessionHistory';
import LoadingSpinner  from '../components/shared/LoadingSpinner';
import ErrorScreen     from '../components/shared/ErrorScreen';
import { normalizeGameTitle } from '../lib/brand';

const TABS = [
  { id: 'questions', label: '📝 Questions' },
  { id: 'game',      label: '🎮 Game Control' },
  { id: 'host',      label: '🖥 Host / QR' },
  { id: 'history',   label: '📋 History' },
];

function AboutCorner() {
  return (
    <a
      href="/about"
      target="_blank"
      rel="noopener noreferrer"
      className="fixed bottom-4 right-4 z-50 flex items-center gap-2 group"
    >
      <img
        src="/ethiccraft-logo.png"
        alt="Ethiccraft"
        className="w-7 h-7 rounded-full object-contain opacity-20 group-hover:opacity-50 transition-opacity"
      />
      <span className="text-white/20 group-hover:text-white/50 transition-colors text-xs">
        About
      </span>
    </a>
  );
}

export default function AdminPage() {
  const [authed,      setAuthed]      = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [tab,         setTab]         = useState('game');
  const [questions,   setQuestions]   = useState([]);
  const [answerKeys,  setAnswerKeys]  = useState({});
  const [players,     setPlayers]     = useState([]);
  const [migration,   setMigration]   = useState(null); // {count} | {error}
  const [randomizing, setRandomizing] = useState(false);
  const [randomized,  setRandomized]  = useState(false);
  const { gameState, loading, error } = useGameState();
  const sessionSaving                 = useRef(false);
  const advanceTimerRef               = useRef(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthed(user?.email === 'admin@quizlive.internal'
        && user.providerData.some((provider) => provider.providerId === 'password'));
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authed) return;
    // Self-healing migration: ensures every question has an answerKey.
    // Only surfaces success (banner). Failures go to console — they only
    // matter if there's legacy data, and a clean install has nothing to migrate.
    migrateAnswerKeys()
      .then((count) => { if (count > 0) setMigration({ count }); })
      .catch((err) => console.error('migrateAnswerKeys:', err));
    const u1 = subscribeToQuestions(setQuestions);
    const u2 = subscribeToPlayers(setPlayers);
    const u3 = subscribeToAnswerKeys(setAnswerKeys);
    return () => { u1(); u2(); u3(); };
  }, [authed]);

  // Update the original default title once for this project.
  useEffect(() => {
    if (
      authed &&
      /^(quizlive|ethic{1,2}raft-quiz)$/i.test(gameState?.title ?? '') &&
      gameState.title !== 'Ethiccraft-Quiz'
    ) {
      updateGameState({ title: 'Ethiccraft-Quiz' }).catch(console.error);
    }
  }, [authed, gameState?.title]);

  // Merge correctAnswer back in for admin UI (editor needs to display + edit it).
  const enrichedQuestions = questions.map((q) => ({
    ...q,
    correctAnswer: answerKeys[q.id] ?? 0,
  }));
  const orderedQuestions = applyQuestionOrder(questions, gameState?.questionOrder);
  const orderedEnrichedQuestions = applyQuestionOrder(enrichedQuestions, gameState?.questionOrder);

  const handleRandomize = async () => {
    setRandomizing(true);
    try {
      await randomizeQuestionOrder(questions.map((question) => question.id));
      setRandomized(true);
    } catch (err) {
      alert(err.message === 'QUIZ_ALREADY_STARTED'
        ? 'Question order is locked after the quiz starts.'
        : `Couldn’t randomize questions: ${err.message ?? err}`);
    } finally {
      setRandomizing(false);
    }
  };

  // Save session when quiz ends — admin is authenticated so this write is allowed.
  useEffect(() => {
    if (!authed || !gameState || gameState.phase !== 'ended') return;
    if (gameState.sessionSaved || sessionSaving.current) return;
    sessionSaving.current = true;
    saveSession(gameState).catch(console.error);
  }, [authed, gameState?.phase, gameState?.sessionSaved]);

  // Reset saving guard when a new quiz starts.
  useEffect(() => {
    if (gameState?.phase === 'waiting') sessionSaving.current = false;
  }, [gameState?.phase]);

  // Auto-advance question → results when timer expires.
  // Lives in admin (not host) so meta writes stay admin-authenticated.
  // Transaction inside advanceToResults makes this multi-tab safe.
  useEffect(() => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    if (!authed || !gameState || gameState.phase !== 'question') return;
    if (!gameState.questionStartTime) return;
    const currentQ = orderedQuestions[gameState.currentQuestionIndex];
    if (!currentQ) return;

    const startMs =
      gameState.questionStartTime?.toMillis?.() ??
      (gameState.questionStartTime?.seconds ?? 0) * 1000;
    const elapsed   = (Date.now() - startMs) / 1000;
    const remaining = Math.max(0, (currentQ.timer ?? 15) - elapsed);

    advanceTimerRef.current = setTimeout(() => {
      advanceToResults().catch(console.error);
    }, remaining * 1000);

    return () => clearTimeout(advanceTimerRef.current);
  }, [
    authed,
    gameState?.phase,
    gameState?.currentQuestionIndex,
    gameState?.questionStartTime?.seconds,
    orderedQuestions,
  ]);

  if (authLoading) return <LoadingSpinner />;
  if (!authed)     return <LoginScreen />;
  if (error)       return <ErrorScreen message={error} />;
  if (loading)     return <LoadingSpinner />;

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628]">
      {/* Header */}
      <header className="glass border-b border-white/10 px-6 py-4 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <img src="/ethiccraft-logo.png" alt="Ethiccraft-Quiz" className="w-8 h-8 object-contain" />
          <div>
            <h1 className="font-black text-white leading-none">Admin Panel</h1>
            <p className="text-brand-300 text-xs">{normalizeGameTitle(gameState?.title)}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="glass rounded-xl px-3 py-1.5 text-xs text-white/60">
            {players.length} player{players.length !== 1 ? 's' : ''} · {questions.length} Q
          </div>
          <button
            onClick={() => signOut(auth)}
            className="text-xs text-white/30 hover:text-white/60 transition-colors"
          >
            Logout
          </button>
        </div>
      </header>

      {/* Tab bar */}
      <div className="sticky top-[65px] z-30 glass border-b border-white/10 px-4 flex gap-1 py-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all
              ${tab === t.id
                ? 'bg-brand-600 text-white shadow-lg'
                : 'text-white/50 hover:text-white hover:bg-white/10'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Migration banner — only shown on success (legacy data was migrated). */}
      {migration?.count > 0 && (
        <div className="px-4 py-2 text-xs text-center font-semibold
                        bg-green-500/20 text-green-300 border-b border-green-500/40">
          ✓ Set up {migration.count} answer key{migration.count !== 1 ? 's' : ''}
          <button
            onClick={() => setMigration(null)}
            className="ml-3 text-white/40 hover:text-white"
          >✕</button>
        </div>
      )}

      {/* Tab content */}
      <main className="p-4 max-w-2xl mx-auto pb-16">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          {tab === 'questions' && (
            <>
              <div className="glass rounded-2xl p-4 mb-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-white font-bold text-sm">Question order</p>
                  <p className="text-white/40 text-xs mt-1">
                    {randomized
                      ? 'Question order randomized — same sequence for the host and every participant.'
                      : 'One shared question order is used by the host and every participant.'}
                  </p>
                </div>
                <button
                  onClick={handleRandomize}
                  disabled={gameState?.phase !== 'waiting' || !questions.length || randomizing}
                  className="shrink-0 rounded-xl px-4 py-2 text-sm font-bold text-white bg-brand-600 hover:bg-brand-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {randomizing ? 'Randomizing…' : '🔀 Randomize Questions'}
                </button>
              </div>
              <QuestionEditor questions={orderedEnrichedQuestions} locked={gameState?.phase !== 'waiting'} />
            </>
          )}
          {tab === 'game' && (
            <GameControl gameState={gameState} questions={orderedQuestions} />
          )}
          {tab === 'host' && (
            <HostControl gameState={gameState} />
          )}
          {tab === 'history' && (
            <SessionHistory />
          )}
        </motion.div>
      </main>

      <AboutCorner />
    </div>
  );
}
