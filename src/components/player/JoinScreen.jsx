import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';

export default function JoinScreen({ onJoin, onSignIn, signingIn, user, joining, error, suggested, onClearSuggested, gameTitle = 'Ethiccraft-Quiz', totalQuestions = 0 }) {
  const [name, setName] = useState('');
  const [audienceCategory, setAudienceCategory] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [course, setCourse] = useState('');
  const [branch, setBranch] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  // When a suggestion comes in, pre-fill the input
  useEffect(() => {
    if (suggested) setName(suggested);
  }, [suggested]);

  const submit = (e) => {
    e.preventDefault();
    if (canSubmit) onJoin({ name, audienceCategory, rollNumber, course, branch, phoneNumber });
  };

  const isTaken = error === 'name_taken';
  const googleAuthenticated = Boolean(
    user?.email && user.providerData?.some((provider) => provider.providerId === 'google.com')
  );
  const student = audienceCategory === 'Student (YMCA)';
  const canSubmit = name.trim().length >= 2 && audienceCategory && /^\d{10}$/.test(phoneNumber) && (!student || (rollNumber.trim() && course.trim() && branch.trim()));

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-8
                    bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628]">
      {/* Background orbs */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/4 left-1/4 w-64 h-64 bg-brand-700/20 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-64 h-64 bg-purple-900/20 rounded-full blur-3xl" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative z-10 w-full max-w-sm"
      >
        {/* Logo */}
        <div className="text-center mb-5">
          <motion.div
            animate={{ rotate: [0, 5, -5, 0] }}
            transition={{ duration: 2, repeat: Infinity, repeatDelay: 3 }}
            className="mb-3"
          >
            <img src="/ethiccraft-logo.png" alt="Ethiccraft-Quiz" className="w-14 h-14 mx-auto object-contain" />
          </motion.div>
          <h1 className="text-2xl font-black text-white">{gameTitle}</h1>
          <p className="text-brand-300 mt-1 text-sm">
            {googleAuthenticated ? 'Complete your participant registration' : 'Sign in with Google to join'}
          </p>
        </div>

        {!googleAuthenticated ? (
          <div className="glass rounded-2xl p-6 space-y-4">
            {error && <p className="text-red-400 text-sm text-center">{error}</p>}
            <motion.button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              whileTap={{ scale: 0.97 }}
              className="w-full py-4 rounded-xl font-bold text-base text-slate-800 bg-white
                         hover:bg-slate-100 disabled:opacity-60 transition-all flex items-center justify-center gap-3"
            >
              <span className="font-black text-lg text-blue-600">G</span>
              {signingIn ? 'Connecting to Google…' : 'Continue with Google'}
            </motion.button>
            <p className="text-center text-white/40 text-xs">
              One Google account can join once per game.
            </p>
          </div>
        ) : (
        <form onSubmit={submit} className="glass rounded-2xl p-6 space-y-4">
          <p className="text-white/50 text-xs text-center">
              Google account: {user.email || user.displayName}
          </p>
          <div>
            <label className="block text-xs font-semibold text-brand-300 mb-2 uppercase tracking-wider">
              Full Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (suggested) onClearSuggested();
              }}
              placeholder="e.g. Alex 🚀"
              maxLength={20}
              autoFocus
              className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white
                         placeholder-white/30 text-lg font-semibold focus:outline-none
                         focus:border-brand-400 focus:bg-white/15 transition-all"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-brand-300 mb-2 uppercase tracking-wider">Audience Category</label>
            <div className="relative">
              <select required value={audienceCategory} onChange={(e) => setAudienceCategory(e.target.value)} className="w-full appearance-none bg-[#211735] border border-white/20 rounded-xl px-4 py-3 pr-11 text-white focus:outline-none focus:border-brand-400">
                <option value="">Select category</option><option>Student (YMCA)</option><option>General Audience</option>
              </select>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-300">
                <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          {student && <div className="grid grid-cols-1 gap-3">
            <input required value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} placeholder="Roll Number" className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/40" />
            <input required value={course} onChange={(e) => setCourse(e.target.value)} placeholder="Course" className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/40" />
            <input required value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="Branch" className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/40" />
          </div>}
          <div>
            <label className="block text-xs font-semibold text-brand-300 mb-2 uppercase tracking-wider">Phone Number</label>
            <input required type="tel" inputMode="numeric" autoComplete="tel-national" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit phone number" maxLength={10} pattern="[0-9]{10}" title="Enter exactly 10 digits" className="w-full bg-white/10 border border-white/20 rounded-xl px-4 py-3 text-white placeholder-white/40" />
            <p className="mt-1 text-white/35 text-xs">Enter exactly 10 digits.</p>
          </div>
          <section className="rounded-xl border border-brand-400/20 bg-white/5 p-4 text-left text-xs text-white/70 space-y-1.5">
            <h2 className="font-bold text-white text-sm">Quiz Rules &amp; Marking Scheme</h2>
            <p>• Questions: {totalQuestions || 'Loading…'}.</p>
            <p>• Correct: +5 to +30 points based on response speed (max 30); incorrect: 0; unanswered: 0.</p>
            <p>• Question time: Each question has its own timer, set by the quiz host.</p>
            <p>• Questions advance with the host; you cannot go back or change a submitted answer. If you leave during the quiz, sign in again to rejoin the host's current question with 0 points; your previous answers will not count.</p>
            <p>• Final score is the sum of points for correct answers. Equal scores are ranked by earlier completion time; exact ties use a fixed account tie-breaker.</p>
          </section>

          {/* Name taken notice */}
          <AnimatePresence>
            {isTaken && suggested && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="glass rounded-xl px-4 py-3 border border-amber-500/30"
              >
                <p className="text-amber-300 text-xs font-semibold">
                  That name is taken.
                </p>
                <p className="text-white/60 text-xs mt-0.5">
                  Joining as <span className="text-white font-bold">"{suggested}"</span> — edit above if you want a different name.
                </p>
              </motion.div>
            )}

            {/* Generic error */}
            {error && !isTaken && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-red-400/80 text-xs"
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>

          <motion.button
            type="submit"
            disabled={joining || !canSubmit}
            whileTap={{ scale: 0.97 }}
            className="w-full py-4 rounded-xl font-black text-lg text-white
                       bg-gradient-to-r from-brand-600 to-purple-600
                       disabled:opacity-40 disabled:cursor-not-allowed
                       hover:from-brand-500 hover:to-purple-500
                       transition-all shadow-lg shadow-brand-900/50"
          >
            {joining ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                Joining…
              </span>
            ) : isTaken ? `Join as "${name}" →` : 'Join Game →'}
          </motion.button>
        </form>
        )}

        {googleAuthenticated && <p className="text-center text-white/20 text-xs mt-4">
          Min 2 characters · Max 20 characters
        </p>}
      </motion.div>

      <div className="relative z-10 mt-4 flex items-center justify-center gap-3 text-xs">
        <a
          href="https://www.ethiccraft.org/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-white/40 hover:text-white/70 transition-colors"
        >
          Built by Pushkar Kataria
        </a>
        <span aria-hidden="true" className="text-white/30">·</span>
        <Link to="/about" className="text-white/50 hover:text-white/80 transition-colors">
          About Ethiccraft
        </Link>
      </div>
    </div>
  );
}
