import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { subscribeToPlayers, getPlayerRank } from '../../firebase/db';
import Particles from '../shared/Particles';

export default function EndedScreen({ playerId, playerName, reachedQuestionCount }) {
  const [players, setPlayers] = useState([]);

  useEffect(() => {
    const unsub = subscribeToPlayers(setPlayers);
    return unsub;
  }, []);

  const myRank   = players.length ? getPlayerRank(players, playerId) : 0;
  const mine = players.find((p) => p.id === playerId);
  const myScore  = mine?.score ?? 0;
  const correctAnswers = mine?.correctAnswers ?? 0;
  const incorrectAnswers = mine?.incorrectAnswers ?? 0;
  const answeredQuestions = correctAnswers + incorrectAnswers;
  // The host's current position is the number of questions actually reached.
  // Never use the full question bank for a participant's final percentage.
  const totalQuestions = Math.max(reachedQuestionCount ?? 0, answeredQuestions);
  const unansweredQuestions = Math.max(0, totalQuestions - answeredQuestions);
  const percentage = totalQuestions
    ? ((correctAnswers / totalQuestions) * 100).toFixed(2)
    : '0.00';
  const isWinner = myRank === 1 && players.length > 0;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628]">
      {isWinner && <Particles count={30} />}

      <motion.div
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', bounce: 0.4 }}
        className="glass rounded-2xl p-8 text-center max-w-xs w-full"
      >
        <div className="text-6xl mb-4">
          {isWinner ? '🏆' : myRank <= 3 ? '🎉' : '👏'}
        </div>
        <h2 className="text-2xl font-black text-white mb-1">Quiz Over!</h2>
        <p className="text-white/50 text-sm mb-6">Thanks for playing, {playerName}!</p>

        <div className="space-y-3">
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-brand-300 uppercase tracking-wider">Final Rank</p>
            <p className="text-3xl font-black text-white">#{myRank || '—'}</p>
          </div>
          <div className="glass rounded-xl p-3">
            <p className="text-xs text-brand-300 uppercase tracking-wider">Total Score</p>
            <p className="text-3xl font-black text-white">{myScore}</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="glass rounded-xl p-2"><p className="text-[10px] text-brand-300 uppercase">Correct</p><p className="text-xl font-black text-white">{mine ? correctAnswers : '—'}</p></div>
            <div className="glass rounded-xl p-2"><p className="text-[10px] text-brand-300 uppercase">Incorrect</p><p className="text-xl font-black text-white">{mine ? incorrectAnswers : '—'}</p></div>
            <div className="glass rounded-xl p-2"><p className="text-[10px] text-brand-300 uppercase">Unanswered</p><p className="text-xl font-black text-white">{mine ? unansweredQuestions : '—'}</p></div>
          </div>
          <p className="text-white/40 text-xs">{mine ? `${percentage}% correct` : '—'}</p>
        </div>

        {isWinner && (
          <motion.p
            animate={{ scale: [1, 1.1, 1] }}
            transition={{ duration: 1, repeat: Infinity }}
            className="mt-4 text-yellow-300 font-black text-lg"
          >
            👑 You won!
          </motion.p>
        )}
      </motion.div>

      <a
        href="https://www.ethiccraft.org/"
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-4 left-0 right-0 text-center text-white/20 text-xs hover:text-white/40 transition-colors"
      >
        Built by Pushkar Kataria
      </a>
    </div>
  );
}
