import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { subscribeToPlayerCount } from '../../firebase/db';

export default function LobbyScreen({ playerName, gameTitle = 'Ethiccraft-Quiz' }) {
  const [playerCount, setPlayerCount] = useState(0);

  useEffect(() => {
    const unsub = subscribeToPlayerCount(setPlayerCount);
    return unsub;
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-8 bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628]">
      {/* Orbs */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/3 left-1/3 w-80 h-80 bg-brand-800/20 rounded-full blur-3xl animate-pulse" />
      </div>

      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative z-10 text-center max-w-sm w-full"
      >
        {/* Animated waiting indicator */}
        <motion.div
          animate={{ scale: [1, 1.05, 1] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="w-24 h-24 mx-auto mb-6 rounded-full glass-strong flex items-center justify-center"
        >
          <img src="/ethiccraft-logo.png" alt="Ethiccraft" className="w-16 h-16 object-contain" />
        </motion.div>

        <h1 className="text-3xl font-black text-white mb-2">{gameTitle}</h1>

        <div className="glass rounded-2xl p-6 mt-6 space-y-4">
          <div>
            <p className="text-white/50 text-xs uppercase tracking-wider font-semibold">Joined as</p>
            <p className="text-2xl font-black text-white mt-1">{playerName}</p>
          </div>

          <div className="h-px bg-white/10" />

          <div>
            <p className="text-white/50 text-xs uppercase tracking-wider font-semibold">Players in lobby</p>
            <motion.p
              key={playerCount}
              initial={{ scale: 1.3, color: '#a78bfa' }}
              animate={{ scale: 1, color: '#ffffff' }}
              className="text-4xl font-black mt-1"
            >
              {playerCount}
            </motion.p>
          </div>

          <div className="h-px bg-white/10" />

          <div className="flex items-center justify-center gap-2 text-brand-300">
            <span className="w-2 h-2 rounded-full bg-brand-400 animate-ping" />
            <span className="text-sm font-medium">Waiting for host to start…</span>
          </div>
        </div>

        <section className="glass rounded-2xl p-4 mt-4 text-left text-xs text-white/70 space-y-1.5">
          <h2 className="font-bold text-white text-sm">Quiz Rules &amp; Marking Scheme</h2>
          <p>• Questions: 15.</p>
          <p>• Correct answers earn +5 to +30 points based on response speed. Incorrect and unanswered questions earn 0 points.</p>
          <p>• Each question has its own timer. The host controls question changes, and submitted answers cannot be changed.</p>
          <p>• Final score is the total of correct-answer points. Equal scores are ranked by earlier completion time.</p>
          <p>• Leaving an active quiz clears that attempt. Sign in again to join the host&apos;s current question with 0 points.</p>
        </section>
      </motion.div>
      <Link
        to="/about"
        className="relative z-10 mt-6 pb-2 text-center text-white/50 text-xs hover:text-white/80 transition-colors"
      >
        About Ethiccraft
      </Link>
    </div>
  );
}
