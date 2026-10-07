import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import useGameState from '../hooks/useGameState';
import usePlayer    from '../hooks/usePlayer';
import { subscribeToQuestions, applyQuestionOrder } from '../firebase/db';
import JoinScreen        from '../components/player/JoinScreen';
import LobbyScreen       from '../components/player/LobbyScreen';
import QuestionScreen    from '../components/player/QuestionScreen';
import AnswerResult      from '../components/player/AnswerResult';
import PlayerLeaderboard from '../components/player/PlayerLeaderboard';
import EndedScreen       from '../components/player/EndedScreen';
import LoadingSpinner    from '../components/shared/LoadingSpinner';
import ErrorScreen       from '../components/shared/ErrorScreen';
import { pageFade as fade } from '../lib/motion';
import { normalizeGameTitle } from '../lib/brand';

export default function PlayerPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { gameState, loading, error: gameError }       = useGameState();
  const phase = gameState?.phase ?? 'waiting';
  const { playerId, attemptId, playerName, user, signIn, join, joining, signingIn, error, suggested, setSuggested, setError, verified, invalidating, invalidateAttemptAndSignOut } = usePlayer(phase);
  const [questions, setQuestions]                      = useState([]);
  const backGuard = useRef({ key: '', handling: false });
  const guardReleaseTimer = useRef(null);
  const invalidateAttemptRef = useRef(invalidateAttemptAndSignOut);
  invalidateAttemptRef.current = invalidateAttemptAndSignOut;

  useEffect(() => {
    const unsub = subscribeToQuestions(setQuestions);
    return unsub;
  }, []);

  const activeQuiz = Boolean(
    playerId && attemptId && ['question', 'results', 'leaderboard'].includes(phase)
  );
  const protectQuizContent = Boolean(
    playerId && attemptId && ['question', 'results'].includes(phase)
  );

  useEffect(() => {
    if (!protectQuizContent) return undefined;

    const blockBrowserAction = (event) => event.preventDefault();
    const blockCopyShortcut = (event) => {
      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      if ((modifier && ['a', 'c', 'x', 'p', 's'].includes(key)) || key === 'printscreen') {
        event.preventDefault();
      }
    };

    document.addEventListener('copy', blockBrowserAction);
    document.addEventListener('cut', blockBrowserAction);
    document.addEventListener('contextmenu', blockBrowserAction);
    document.addEventListener('selectstart', blockBrowserAction);
    document.addEventListener('dragstart', blockBrowserAction);
    window.addEventListener('keydown', blockCopyShortcut, true);
    return () => {
      document.removeEventListener('copy', blockBrowserAction);
      document.removeEventListener('cut', blockBrowserAction);
      document.removeEventListener('contextmenu', blockBrowserAction);
      document.removeEventListener('selectstart', blockBrowserAction);
      document.removeEventListener('dragstart', blockBrowserAction);
      window.removeEventListener('keydown', blockCopyShortcut, true);
    };
  }, [protectQuizContent]);

  useEffect(() => {
    if (activeQuiz && guardReleaseTimer.current) {
      clearTimeout(guardReleaseTimer.current);
      guardReleaseTimer.current = null;
    }
    if (!activeQuiz) {
      backGuard.current = { key: '', handling: false };
      return undefined;
    }

    const guardKey = `${playerId}:${attemptId}`;
    if (backGuard.current.key !== guardKey) {
      backGuard.current = { key: guardKey, handling: false };
      window.history.pushState({ ...(window.history.state || {}), ethiccraftQuizGuard: guardKey }, '', window.location.href);
    }

    const invalidateAndExit = async () => {
      if (backGuard.current.handling) return;
      backGuard.current.handling = true;
      // Keep the browser on the quiz route while Firestore invalidates the
      // attempt; the auth listener then returns the existing Google login UI.
      if (window.history.state?.ethiccraftQuizGuard !== guardKey) {
        window.history.pushState({ ...(window.history.state || {}), ethiccraftQuizGuard: guardKey }, '', window.location.href);
      }
      await invalidateAttemptRef.current();
      if (backGuard.current.key === guardKey && playerId) {
        backGuard.current.handling = false;
      }
    };

    const onPopState = () => {
      navigate('/', { replace: true });
      void invalidateAndExit();
    };
    const onDocumentClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const target = new URL(anchor.href, window.location.href);
      if (target.origin !== window.location.origin || target.pathname === location.pathname) return;
      event.preventDefault();
      void invalidateAndExit();
    };

    window.addEventListener('popstate', onPopState);
    document.addEventListener('click', onDocumentClick, true);
    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('click', onDocumentClick, true);
      guardReleaseTimer.current = setTimeout(() => {
        guardReleaseTimer.current = null;
        if (window.history.state?.ethiccraftQuizGuard !== guardKey) return;
        const onGuardRelease = () => window.removeEventListener('popstate', onGuardRelease);
        window.addEventListener('popstate', onGuardRelease, { once: true });
        window.history.back();
      }, 0);
    };
  }, [activeQuiz, playerId, attemptId, navigate, location.pathname]);

  if (gameError) return <ErrorScreen message={gameError} />;
  if (loading || !verified) return <LoadingSpinner />;

  if (!playerId) {
    return (
      <JoinScreen
        onJoin={join}
        onSignIn={signIn}
        signingIn={signingIn}
        user={user}
        joining={joining}
        error={error}
        suggested={suggested}
        onClearSuggested={() => { setSuggested(''); setError(''); }}
        gameTitle={normalizeGameTitle(gameState?.title)}
        totalQuestions={questions.length}
      />
    );
  }

  const orderedQuestions = applyQuestionOrder(questions, gameState?.questionOrder);
  const currentQ = orderedQuestions[gameState?.currentQuestionIndex ?? 0];
  const reachedQuestionCount = Math.min(
    orderedQuestions.length,
    Math.max(0, (gameState?.currentQuestionIndex ?? -1) + 1)
  );

  if (invalidating) return <LoadingSpinner />;
  if (error && playerId) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628]">
        <p className="text-red-300 max-w-sm">{error}</p>
        <button onClick={invalidateAttemptAndSignOut} className="rounded-xl px-5 py-3 font-bold text-white bg-gradient-to-r from-brand-600 to-purple-600">
          Retry leaving quiz
        </button>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628] ${protectQuizContent ? 'select-none' : ''}`}>
      <AnimatePresence mode="wait">

        {phase === 'waiting' && (
          <motion.div key="lobby" {...fade}>
            <LobbyScreen
              playerName={playerName}
              gameTitle={normalizeGameTitle(gameState?.title)}
            />
          </motion.div>
        )}

        {/* QuestionScreen manages its own answered/expired state */}
        {phase === 'question' && currentQ && (
          <motion.div key={`q-${gameState.currentQuestionIndex}`} {...fade}>
            <QuestionScreen
              question={currentQ}
              playerId={playerId}
              attemptId={attemptId}
              questionStartTime={gameState.questionStartTime}
              questionIndex={gameState.currentQuestionIndex}
              totalQuestions={orderedQuestions.length}
            />
          </motion.div>
        )}

        {phase === 'results' && currentQ && (
          <motion.div key={`ar-${gameState.currentQuestionIndex}`} {...fade}>
            <AnswerResult question={currentQ} playerId={playerId} attemptId={attemptId} />
          </motion.div>
        )}

        {phase === 'leaderboard' && (
          <motion.div key="leaderboard" {...fade}>
            <PlayerLeaderboard playerId={playerId} playerName={playerName} />
          </motion.div>
        )}

        {phase === 'ended' && (
          <motion.div key="ended" {...fade}>
            <EndedScreen
              playerId={playerId}
              playerName={playerName}
              reachedQuestionCount={reachedQuestionCount}
            />
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
