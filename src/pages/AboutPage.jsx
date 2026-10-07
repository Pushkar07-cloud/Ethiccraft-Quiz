import { Link } from 'react-router-dom';

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f0a1e] via-[#1a0a2e] to-[#0a1628] flex items-center justify-center px-6">
      <div className="max-w-lg w-full space-y-6 py-12">
        <Link
          to="/"
          className="text-white/30 hover:text-white/60 transition-colors text-sm"
        >
          ← Back to quiz
        </Link>

        {/* Maintainer */}
        <div className="flex items-center gap-4">
          <a href="https://www.ethiccraft.org/" target="_blank" rel="noopener noreferrer">
            <img
              src="/ethiccraft-logo.png"
              alt="Ethiccraft"
              className="w-16 h-16 rounded-full object-contain ring-2 ring-white/10 p-2"
            />
          </a>
          <div>
            <p className="text-white font-bold text-lg leading-none">Ethiccraft</p>
            <a
              href="https://www.ethiccraft.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/40 text-sm hover:text-white/70 transition-colors"
            >
              www.ethiccraft.org
            </a>
          </div>
        </div>

        {/* About maintainer */}
        <div>
          <p className="text-white/30 text-xs uppercase tracking-widest mb-2">Maintainer</p>
          <p className="text-white/60 text-sm leading-relaxed">
            Ethiccraft builds and maintains digital products. For questions about Ethiccraft-Quiz, contact us at{' '}
            <a className="text-brand-300 hover:text-brand-200" href="mailto:info@ethiccraft.org">info@ethiccraft.org</a>.
          </p>
        </div>

        <div>
          <h1 className="text-white font-bold text-xl mb-3">About Ethiccraft Quiz</h1>
          <div className="space-y-4 text-white/60 text-sm leading-relaxed">
            <p>
              <strong className="text-white/80">Ethiccraft Quiz</strong> is a live, interactive quiz platform designed for college events, clubs, and competitions. It brings participants together in a shared real-time quiz experience where everyone can join from their own device and compete alongside their peers.
            </p>
            <p>
              The quiz is controlled by the host, who manages each question, reveals results, and moves the competition forward. Participants can select and submit their answers, view their results, and track their position on the live leaderboard as the event progresses.
            </p>
            <p>
              Built to make quiz events more engaging and competitive, Sankalp Quiz combines <strong className="text-white/80">speed, knowledge, and real-time competition</strong> in one simple experience. Whether it’s a casual club activity or a larger college competition, the goal is simple — <strong className="text-white/80">think fast, answer smart, and climb the leaderboard.</strong> 🏆
            </p>
          </div>
        </div>

        {/* Links */}
        <div className="flex gap-6 pt-2">
          <a
            href="https://www.ethiccraft.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/30 text-sm hover:text-white/70 transition-colors"
          >
            www.ethiccraft.org
          </a>
          <a
            href="mailto:info@ethiccraft.org"
            className="text-white/30 text-sm hover:text-white/70 transition-colors"
          >
            info@ethiccraft.org
          </a>
        </div>

      </div>
    </div>
  );
}
