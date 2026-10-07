/**
 * Firestore data layer.
 *
 * Collections:
 *   meta/gameState      – single game-state document
 *   questions/{id}      – question documents, ordered by `order`
 *   players/{id}        – player documents
 *   answers/{qId_pId_attemptId} – one answer doc per question and attempt
 *
 * Scoring formula (per question, max 30 pts):
 *   correct → max(5, round(30 - (timeTaken / timer) * 25))
 *   wrong   → 0
 *
 *   Examples (15s timer):
 *     0s  → 30 pts   (fastest)
 *     5s  → ~22 pts
 *     10s → ~13 pts
 *     15s → 5 pts    (slowest correct)
 *   Works proportionally for any timer length.
 */
import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteField,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  runTransaction,
  writeBatch,
} from 'firebase/firestore';
import { db } from './config';

// ─── Refs ─────────────────────────────────────────────────────
const gameRef        = doc(db, 'meta', 'gameState');
const questionsCol   = () => collection(db, 'questions');
const answerKeysCol  = () => collection(db, 'answerKeys');
const playersCol     = () => collection(db, 'players');
const participantProfilesCol = () => collection(db, 'participantProfiles');
const attemptsCol    = () => collection(db, 'attempts');
const answersCol     = () => collection(db, 'answers');
const sessionsCol    = () => collection(db, 'sessions');

// ─── Scoring ──────────────────────────────────────────────────
export const calcScore = (isCorrect, timeTaken, timer) => {
  if (!isCorrect) return 0;
  const t = Math.max(0, timeTaken);
  const d = Math.max(1, timer);               // avoid division by zero
  return Math.max(5, Math.round(30 - (t / d) * 25));
};

// ─── Game state ───────────────────────────────────────────────
export const initGameState = async () => {
  const snap = await getDoc(gameRef);
  if (!snap.exists()) {
    await setDoc(gameRef, {
      phase: 'waiting',
      currentQuestionIndex: 0,
      questionStartTime: null,
      title: 'Ethiccraft-Quiz',
      joinUrl: import.meta.env.VITE_JOIN_URL || window.location.origin,
      showQR: false,
    });
  }
};

export const subscribeToGameState = (cb, onError) =>
  onSnapshot(
    gameRef,
    (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    onError
  );

export const updateGameState = (data) => updateDoc(gameRef, data);

/**
 * Starts a quiz with one stable, shared order.  The order is a session
 * snapshot: editing a question's permanent `order` later cannot change an
 * already-running quiz.
 */
export const startQuiz = (questionIds = []) =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(gameRef);
    if (!snap.exists() || snap.data().phase !== 'waiting') return;
    const savedOrder = Array.isArray(snap.data().questionOrder)
      ? snap.data().questionOrder
      : [];
    const questionOrder = savedOrder.length ? savedOrder : questionIds;
    if (!questionOrder.length) throw new Error('NO_QUESTIONS');
    tx.update(gameRef, {
      phase: 'question',
      currentQuestionIndex: 0,
      questionOrder,
      currentQuestionId: questionOrder[0],
      questionStartTime: serverTimestamp(),
      startedAt: serverTimestamp(),
      sessionSaved: false,
      revealedQuestionId: deleteField(),
      revealedQuestionIds: [],
    });
  });

/** Admin-only. Generates a shared order while the game is still waiting. */
export const randomizeQuestionOrder = (questionIds) =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(gameRef);
    if (!snap.exists() || snap.data().phase !== 'waiting') {
      throw new Error('QUIZ_ALREADY_STARTED');
    }
    const uniqueIds = [...new Set(questionIds)];
    if (!uniqueIds.length) throw new Error('NO_QUESTIONS');
    for (let i = uniqueIds.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [uniqueIds[i], uniqueIds[j]] = [uniqueIds[j], uniqueIds[i]];
    }
    const currentOrder = Array.isArray(snap.data().questionOrder)
      ? snap.data().questionOrder
      : [];
    const isUnchanged = uniqueIds.length === currentOrder.length
      && uniqueIds.every((id, index) => id === currentOrder[index]);
    if (isUnchanged && uniqueIds.length > 1) uniqueIds.push(uniqueIds.shift());
    tx.update(gameRef, {
      questionOrder: uniqueIds,
      questionOrderUpdatedAt: serverTimestamp(),
    });
    return uniqueIds;
  });

/** Idempotent via transaction — safe for multiple admin tabs. */
export const advanceToResults = () =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(gameRef);
    if (snap.exists() && snap.data().phase === 'question') {
      const state = snap.data();
      const questionOrder = Array.isArray(state.questionOrder) ? state.questionOrder : [];
      const questionId = state.currentQuestionId
        ?? questionOrder[state.currentQuestionIndex]
        ?? null;
      const revealedQuestionIds = Array.isArray(state.revealedQuestionIds)
        ? state.revealedQuestionIds
        : [];
      tx.update(gameRef, {
        phase: 'results',
        // This lets rules reveal only the answer key for the actual current
        // question when the session order has been randomized.
        revealedQuestionId: questionId,
        revealedQuestionIds: questionId && !revealedQuestionIds.includes(questionId)
          ? [...revealedQuestionIds, questionId]
          : revealedQuestionIds,
      });
    }
  });

export const advanceToLeaderboard = () =>
  updateDoc(gameRef, { phase: 'leaderboard' });

export const nextQuestion = (total) =>
  runTransaction(db, async (tx) => {
    const snap = await tx.get(gameRef);
    if (!snap.exists() || snap.data().phase !== 'leaderboard') return;

    const state = snap.data();
    const questionOrder = Array.isArray(state.questionOrder) ? state.questionOrder : [];
    const nextIndex = state.currentQuestionIndex + 1;
    const questionCount = questionOrder.length || total;

    if (nextIndex >= questionCount) {
      tx.update(gameRef, { phase: 'ended' });
      return;
    }

    tx.update(gameRef, {
      phase: 'question',
      currentQuestionIndex: nextIndex,
      currentQuestionId: questionOrder[nextIndex] ?? deleteField(),
      questionStartTime: serverTimestamp(),
    });
  });

export const endQuiz = () => updateDoc(gameRef, { phase: 'ended' });

export const resetGame = async () => {
  const gameReset = {
    phase: 'waiting',
    currentQuestionIndex: 0,
    questionStartTime: null,
    sessionSaved: false,
    questionOrder: deleteField(),
    questionOrderUpdatedAt: deleteField(),
    currentQuestionId: deleteField(),
    revealedQuestionId: deleteField(),
    revealedQuestionIds: deleteField(),
  };
  const [players, answers] = await Promise.all([
    getDocs(query(playersCol(), where('activeAttemptId', '!=', null))),
    getDocs(answersCol()),
  ]);
  const attemptIds = new Set();
  const operations = [];

  for (const player of players.docs) {
    const attemptId = player.data().activeAttemptId;
    if (attemptId) attemptIds.add(attemptId);
    operations.push((batch) => batch.update(player.ref, {
      activeAttemptId: null,
      score: 0,
      finalRank: deleteField(),
      finalScore: deleteField(),
      completedAt: deleteField(),
    }));
  }

  for (const attemptId of attemptIds) {
    const attempt = await getDoc(doc(attemptsCol(), attemptId));
    if (attempt.exists() && attempt.data().status === 'active') {
      operations.push((batch) => batch.update(attempt.ref, {
        status: 'invalidated',
        invalidatedAt: serverTimestamp(),
      }));
    }
  }

  for (const answer of answers.docs) {
    operations.push((batch) => batch.delete(answer.ref));
  }

  // Firestore batches are limited to 500 writes. Put the game phase reset in
  // the first batch so players cannot submit answers while cleanup continues.
  const firstBatch = writeBatch(db);
  firstBatch.update(gameRef, gameReset);
  operations.slice(0, 499).forEach((operation) => operation(firstBatch));
  await firstBatch.commit();
  for (let offset = 499; offset < operations.length; offset += 500) {
    const batch = writeBatch(db);
    operations.slice(offset, offset + 500).forEach((operation) => operation(batch));
    await batch.commit();
  }
};

// ─── Questions ────────────────────────────────────────────────
// Public question docs hold text/options/timer/order — but NOT correctAnswer.
// correctAnswer lives in /answerKeys/{questionId}, locked behind rules so
// players can't fetch all answers via DevTools before answering.
export const subscribeToQuestions = (cb) =>
  onSnapshot(
    query(questionsCol(), orderBy('order', 'asc')),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );

/** Applies the immutable session order without ever changing question docs. */
export const applyQuestionOrder = (questions, questionOrder) => {
  if (!Array.isArray(questionOrder) || !questionOrder.length) return questions;
  const byId = new Map(questions.map((question) => [question.id, question]));
  return questionOrder.map((id) => byId.get(id)).filter(Boolean);
};

/** Admin-only: stream every {questionId: correctAnswer} for the editor UI. */
export const subscribeToAnswerKeys = (cb) =>
  onSnapshot(answerKeysCol(), (snap) => {
    const map = {};
    snap.docs.forEach((d) => { map[d.id] = d.data().correctAnswer; });
    cb(map);
  });

/** Public read allowed only after question phase ends (rules-enforced). */
export const subscribeToAnswerKey = (qId, cb) =>
  onSnapshot(doc(db, 'answerKeys', qId), (s) =>
    cb(s.exists() ? s.data() : null)
  );

export const addQuestion = async (q, existingQuestionIds = []) => {
  const { correctAnswer = 0, ...publicData } = q;
  const newRef = doc(questionsCol());
  await runTransaction(db, async (tx) => {
    const gameSnap = await tx.get(gameRef);
    if (!gameSnap.exists() || gameSnap.data().phase !== 'waiting') {
      throw new Error('QUIZ_ALREADY_STARTED');
    }
    const savedOrder = Array.isArray(gameSnap.data().questionOrder)
      ? gameSnap.data().questionOrder
      : [];
    const questionOrder = (savedOrder.length ? savedOrder : existingQuestionIds)
      .filter((id) => id !== newRef.id);

    tx.set(newRef, {
      ...publicData,
      // This legacy field is only the default order before an explicit shared
      // order exists. The gameState questionOrder is authoritative.
      order: questionOrder.length,
      createdAt: serverTimestamp(),
    });
    tx.set(doc(db, 'answerKeys', newRef.id), { correctAnswer });
    tx.update(gameRef, {
      questionOrder: [...questionOrder, newRef.id],
      questionOrderUpdatedAt: serverTimestamp(),
    });
  });
  return newRef;
};

export const updateQuestion = async (id, data) => {
  const { correctAnswer, ...publicData } = data;
  const batch = writeBatch(db);
  if (Object.keys(publicData).length) {
    batch.update(doc(db, 'questions', id), publicData);
  }
  if (correctAnswer !== undefined) {
    batch.set(doc(db, 'answerKeys', id), { correctAnswer }, { merge: true });
  }
  return batch.commit();
};

export const deleteQuestion = async (id, remainingQuestionIds = []) => {
  await runTransaction(db, async (tx) => {
    const gameSnap = await tx.get(gameRef);
    if (!gameSnap.exists() || gameSnap.data().phase !== 'waiting') {
      throw new Error('QUIZ_ALREADY_STARTED');
    }
    const savedOrder = Array.isArray(gameSnap.data().questionOrder)
      ? gameSnap.data().questionOrder
      : [];
    const questionOrder = (savedOrder.length ? savedOrder : remainingQuestionIds)
      .filter((questionId) => questionId !== id);

    tx.delete(doc(db, 'questions', id));
    tx.delete(doc(db, 'answerKeys', id));
    tx.update(gameRef, {
      questionOrder,
      questionOrderUpdatedAt: serverTimestamp(),
    });
  });
};

// This updates the one session-wide order. Question documents stay untouched.
export const reorderQuestions = (orderedIds) =>
  runTransaction(db, async (tx) => {
    const gameSnap = await tx.get(gameRef);
    if (!gameSnap.exists() || gameSnap.data().phase !== 'waiting') {
      throw new Error('QUIZ_ALREADY_STARTED');
    }
    if (!Array.isArray(orderedIds) || !orderedIds.length
      || new Set(orderedIds).size !== orderedIds.length) {
      throw new Error('INVALID_QUESTION_ORDER');
    }
    const currentOrder = Array.isArray(gameSnap.data().questionOrder)
      ? gameSnap.data().questionOrder
      : [];
    if (currentOrder.length && (
      currentOrder.length !== orderedIds.length
      || currentOrder.some((id) => !orderedIds.includes(id))
    )) {
      throw new Error('STALE_QUESTION_ORDER');
    }
    tx.update(gameRef, {
      questionOrder: orderedIds,
      questionOrderUpdatedAt: serverTimestamp(),
    });
  });

/**
 * Self-healing migration. Runs on admin login. Handles:
 *   1. Old questions with embedded correctAnswer field — move to /answerKeys, strip field
 *   2. Any question missing an /answerKeys doc — create one with default 0
 * Idempotent. Admin-only.
 */
export const migrateAnswerKeys = async () => {
  const [qSnap, kSnap] = await Promise.all([
    getDocs(questionsCol()),
    getDocs(answerKeysCol()),
  ]);
  const existingKeys = new Set(kSnap.docs.map((d) => d.id));
  const work = [];
  for (const d of qSnap.docs) {
    const data = d.data();
    const hasEmbedded = 'correctAnswer' in data;
    const hasKeyDoc   = existingKeys.has(d.id);
    if (hasEmbedded || !hasKeyDoc) {
      work.push({
        id:            d.id,
        correctAnswer: data.correctAnswer ?? 0,
        stripField:    hasEmbedded,
      });
    }
  }
  if (!work.length) return 0;
  const batch = writeBatch(db);
  for (const w of work) {
    batch.set(doc(db, 'answerKeys', w.id), { correctAnswer: w.correctAnswer }, { merge: true });
    if (w.stripField) {
      batch.update(doc(db, 'questions', w.id), { correctAnswer: deleteField() });
    }
  }
  await batch.commit();
  return work.length;
};

// ─── Players ──────────────────────────────────────────────────
const newAttemptId = () => globalThis.crypto?.randomUUID?.()
  ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export const getParticipantAttempt = (attemptId) =>
  getDoc(doc(attemptsCol(), attemptId)).then((snap) =>
    snap.exists() ? { id: snap.id, ...snap.data() } : null
  );

export const createParticipantAttempt = async (uid) => {
  const playerRef = doc(playersCol(), uid);
  const playerSnap = await getDoc(playerRef);
  if (!playerSnap.exists()) throw new Error('PLAYER_REQUIRED');
  const currentId = playerSnap.data().activeAttemptId;
  if (currentId) {
    const current = await getParticipantAttempt(currentId);
    if (current?.status === 'active' || current?.status === 'completed') return currentId;
  }
  const attemptId = newAttemptId();
  await setDoc(doc(attemptsCol(), attemptId), {
    id: attemptId,
    uid,
    status: 'active',
    createdAt: serverTimestamp(),
  });
  await updateDoc(playerRef, { activeAttemptId: attemptId });
  return attemptId;
};

export const invalidateParticipantAttempt = async (uid, attemptId) => {
  const playerRef = doc(playersCol(), uid);
  const attemptRef = doc(attemptsCol(), attemptId);
  await runTransaction(db, async (tx) => {
    const [playerSnap, attemptSnap] = await Promise.all([
      tx.get(playerRef),
      tx.get(attemptRef),
    ]);
    if (!attemptSnap.exists() || attemptSnap.data().uid !== uid) throw new Error('ATTEMPT_NOT_FOUND');
    if (attemptSnap.data().status === 'completed') throw new Error('ATTEMPT_COMPLETED');
    if (attemptSnap.data().status === 'active') {
      tx.update(attemptRef, { status: 'invalidated', invalidatedAt: serverTimestamp() });
    }
    if (playerSnap.exists() && playerSnap.data().activeAttemptId === attemptId) {
      tx.update(playerRef, { activeAttemptId: null });
    }
  });

  try {
    const answerSnap = await getDocs(query(answersCol(), where('playerId', '==', uid)));
    const invalidatedAnswers = answerSnap.docs.filter((answer) => answer.data().attemptId === attemptId);
    for (let offset = 0; offset < invalidatedAnswers.length; offset += 450) {
      const batch = writeBatch(db);
      invalidatedAnswers.slice(offset, offset + 450).forEach((answer) => batch.delete(answer.ref));
      await batch.commit();
    }
  } catch (err) {
    // The attempt status and player pointer were atomically invalidated above,
    // so leftover answer docs can never contribute to a score or history row.
    console.warn('Invalidated answer cleanup deferred; answers are excluded by attempt ID.', err);
  }
};

export const joinGame = async (participant, uid) => {
  if (!uid) throw new Error('AUTH_REQUIRED');

  // Server-side name validation (UI also enforces this, but block bypass attempts)
  const profile = typeof participant === 'string' ? { name: participant } : participant;
  const name = String(profile?.name ?? '').trim();
  if (name.length < 2 || name.length > 20) {
    throw new Error('INVALID_NAME');
  }

  // Check only this game's participants; player profiles remain across resets.
  const allSnap  = await getDocs(query(playersCol(), where('activeAttemptId', '!=', null)));
  const allNames = allSnap.docs
    .filter((d) => d.id !== uid && d.data().activeAttemptId)
    .map((d) => d.data().name.toLowerCase());

  if (allNames.includes(name.toLowerCase())) {
    // Find next free suffix: Siva2, Siva3 …
    let n = 2;
    while (allNames.includes(`${name.toLowerCase()}${n}`)) n++;
    const err = new Error('NAME_TAKEN');
    err.suggested = `${name}${n}`;
    throw err;
  }

  const ref = doc(playersCol(), uid);
  const existing = await getDoc(ref);

  const audienceCategory = profile?.audienceCategory;
  if (!['Student (YMCA)', 'General Audience'].includes(audienceCategory)) throw new Error('INVALID_PROFILE');
  const details = {
    audienceCategory,
    rollNumber: audienceCategory === 'Student (YMCA)' ? String(profile.rollNumber || '').trim() : '',
    course: audienceCategory === 'Student (YMCA)' ? String(profile.course || '').trim() : '',
    branch: audienceCategory === 'Student (YMCA)' ? String(profile.branch || '').trim() : '',
    phoneNumber: String(profile.phoneNumber || '').trim(),
    email: String(profile.email || '').trim(),
  };
  if (!/^\d{10}$/.test(details.phoneNumber) || !details.email || (audienceCategory === 'Student (YMCA)' && (!details.rollNumber || !details.course || !details.branch))) throw new Error('INVALID_PROFILE');
  await setDoc(doc(participantProfilesCol(), uid), { ...details, uid, name, updatedAt: serverTimestamp() });
  if (!existing.exists()) {
    await setDoc(ref, {
      id: uid,
      uid,
      name,
      score: 0,
      joinedAt: serverTimestamp(),
    });
  }
  const attemptId = await createParticipantAttempt(uid);
  return { id: ref.id, attemptId };
};

// Aggregates scores live from /answers + /answerKeys.
// Scores are computed by joining answers with answerKeys.
// answerKeys collection-level queries fail for unauthenticated users (the
// per-doc rule can't be satisfied across all docs in a list query). Instead
// we do individual getDoc calls per questionId — these work fine during
// results/leaderboard phase per the per-document rule.
export const subscribeToPlayers = (cb) => {
  let players = [];
  let answers = [];
  let keyMap  = {};
  let totalQuestions = 0;

  const merge = () => {
    const activePlayers = players.filter((player) => player.activeAttemptId);
    const activeAttemptByPlayer = new Map(
      activePlayers.map((player) => [player.id, player.activeAttemptId])
    );
    const answersByPlayer = new Map();

    answers.forEach((answerRow) => {
      const expectedAttemptId = activeAttemptByPlayer.get(answerRow.playerId);
      if (
        !answerRow.attemptId
        || answerRow.attemptId !== expectedAttemptId
        || !(answerRow.questionId in keyMap)
      ) return;
      const playerAnswers = answersByPlayer.get(answerRow.playerId) ?? [];
      playerAnswers.push(answerRow);
      answersByPlayer.set(answerRow.playerId, playerAnswers);
    });

    cb(
      rankPlayers(
        activePlayers.map((player) => {
          const mine = answersByPlayer.get(player.id) ?? [];
          const correctAnswers = mine.filter((a) => a.answer === keyMap[a.questionId]).length;
          const incorrectAnswers = mine.length - correctAnswers;
          const answerTimestamps = mine
            .map((answer) => answer.timestamp)
            .filter(Boolean)
            .sort((a, b) => timestampMillis(a) - timestampMillis(b));
          return {
            ...player,
            score: player.finalScore ?? mine.reduce((score, answerRow) => score + calcScore(
              answerRow.answer === keyMap[answerRow.questionId],
              scoreTimeTaken(answerRow),
              answerRow.timer ?? 15
            ), 0),
            correctAnswers,
            incorrectAnswers,
            unanswered: Math.max(0, totalQuestions - mine.length),
            totalQuestions,
            lastAnswerAt: answerTimestamps.at(-1) ?? null,
          };
        })
      )
    );
  };

  getDocs(questionsCol()).then((snap) => { totalQuestions = snap.size; merge(); }).catch(() => {});

  // Fetch any answerKeys not yet in keyMap. Individual getDoc calls work
  // during results/leaderboard/ended phase; silently no-op during question phase.
  const refreshKeys = async () => {
    const missing = [...new Set(answers.map((a) => a.questionId))]
      .filter((id) => !(id in keyMap));
    if (!missing.length) { merge(); return; }
    await Promise.all(
      missing.map(async (qId) => {
        try {
          const snap = await getDoc(doc(db, 'answerKeys', qId));
          if (snap.exists()) keyMap[qId] = snap.data().correctAnswer;
        } catch (_) {}
      })
    );
    merge();
  };

  const unsubPlayers = onSnapshot(query(playersCol(), where('activeAttemptId', '!=', null)), (snap) => {
    players = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    merge();
  });
  const unsubAnswers = onSnapshot(answersCol(), (snap) => {
    answers = snap.docs.map((d) => d.data());
    refreshKeys();
  });

  return () => { unsubPlayers(); unsubAnswers(); };
};

export const subscribeToPlayerCount = (cb) =>
  onSnapshot(query(playersCol(), where('activeAttemptId', '!=', null)), (snap) => cb(snap.size));

export const getPlayer = (id) =>
  getDoc(doc(db, 'players', id)).then((s) =>
    s.exists() ? { id: s.id, ...s.data() } : null
  );

export const subscribeToPlayerRecord = (id, cb) =>
  onSnapshot(doc(db, 'players', id), (s) =>
    cb(s.exists() ? { id: s.id, ...s.data() } : null)
  );

export const getParticipantProfile = (id) =>
  getDoc(doc(db, 'participantProfiles', id)).then((s) =>
    s.exists() ? { id: s.id, ...s.data() } : null
  );

// ─── Answers ──────────────────────────────────────────────────
// Blind, immutable write — correctness and score are derived from /answerKeys
// after the question closes. Each attempt gets its own document.
export const submitAnswer = async ({
  questionId,
  playerId,
  attemptId,
  answer,
  questionStartedAt,
  timer = 15,
}) => {
  if (!attemptId) throw new Error('ATTEMPT_REQUIRED');
  const answerRef = doc(db, 'answers', `${questionId}_${playerId}_${attemptId}`);
  await setDoc(answerRef, {
    questionId, playerId, attemptId, answer, questionStartedAt, timer,
    timestamp: serverTimestamp(),
  });
};

/** Real-time listener for one player's answer to one question. */
export const subscribeToPlayerAnswer = (questionId, playerId, attemptId, cb) =>
  onSnapshot(doc(db, 'answers', `${questionId}_${playerId}_${attemptId}`), (s) =>
    cb(s.exists() ? s.data() : null)
  );

export const subscribeToQuestionAnswers = (questionId, cb) =>
  onSnapshot(
    query(answersCol(), where('questionId', '==', questionId)),
    (snap) => cb(snap.docs.map((d) => d.data()))
  );

// ─── Ranking ──────────────────────────────────────────────────
const timestampMillis = (timestamp) => {
  if (!timestamp) return Number.POSITIVE_INFINITY;
  if (typeof timestamp.toMillis === 'function') return timestamp.toMillis();
  if (typeof timestamp.seconds === 'number') return timestamp.seconds * 1000 + Math.floor((timestamp.nanoseconds ?? 0) / 1e6);
  const value = new Date(timestamp).getTime();
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
};

// New answers are scored from Firestore timestamps, never a client supplied
// elapsed time. Legacy answers retain their saved time only for old sessions.
export const scoreTimeTaken = ({ timestamp, questionStartedAt, timeTaken = 0, timer = 15 }) => {
  const submittedAt = timestampMillis(timestamp);
  const startedAt = timestampMillis(questionStartedAt);
  if (Number.isFinite(submittedAt) && Number.isFinite(startedAt)) {
    return Math.min(timer, Math.max(0, (submittedAt - startedAt) / 1000));
  }
  return Math.min(timer, Math.max(0, timeTaken));
};

/** Produces one deterministic, consecutive rank per player. */
export const rankPlayers = (players) => {
  const finalRanks = players.map((player) => player.finalRank);
  const hasUniqueFinalRanks = finalRanks.length > 0
    && finalRanks.every((rank) => Number.isInteger(rank) && rank > 0)
    && new Set(finalRanks).size === finalRanks.length;

  return [...players]
    .sort((a, b) => {
      if (hasUniqueFinalRanks) return a.finalRank - b.finalRank;
      if ((b.score ?? 0) !== (a.score ?? 0)) return (b.score ?? 0) - (a.score ?? 0);
      const completedDifference = timestampMillis(a.completedAt ?? a.completionAt ?? a.lastAnswerAt)
        - timestampMillis(b.completedAt ?? b.completionAt ?? b.lastAnswerAt);
      if (completedDifference) return completedDifference;
      const attemptDifference = String(a.attemptId ?? a.activeAttemptId ?? '').localeCompare(String(b.attemptId ?? b.activeAttemptId ?? ''));
      if (attemptDifference) return attemptDifference;
      return String(a.uid ?? a.id ?? '').localeCompare(String(b.uid ?? b.id ?? ''));
    })
    .map((player, index) => ({ ...player, rank: index + 1 }));
};

export const getPlayerRank = (players, playerId) =>
  rankPlayers(players).find((player) => player.id === playerId)?.rank ?? 0;

// ─── Sessions (leaderboard history) ──────────────────────────
/**
 * Saves a session snapshot when quiz ends.
 * Transaction-guarded: only saves once even with multiple host tabs open.
 */
export const saveSession = async (gameState) => {
  const [playerSnap, answerSnap, keySnap, questionSnap] = await Promise.all([
    getDocs(query(playersCol(), where('activeAttemptId', '!=', null))),
    getDocs(answersCol()),
    getDocs(answerKeysCol()),
    getDocs(questionsCol()),
  ]);
  const activePlayers = playerSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const [profileSnaps, attemptSnaps] = await Promise.all([
    Promise.all(activePlayers.map((player) => getDoc(doc(participantProfilesCol(), player.id)))),
    Promise.all(activePlayers.map((player) => getDoc(doc(attemptsCol(), player.activeAttemptId)))),
  ]);
  const attempts = Object.fromEntries(attemptSnaps.filter((d) => d.exists()).map((d) => [d.id, d.data()]));
  const profiles = Object.fromEntries(profileSnaps.filter((d) => d.exists()).map((d) => [d.id, d.data()]));
  const keyMap = {};
  keySnap.docs.forEach((d) => { keyMap[d.id] = d.data().correctAnswer; });
  const scoreMap = {};
  answerSnap.docs.forEach((d) => {
    const answerRow = d.data();
    const { playerId, attemptId, questionId, answer, timer = 15 } = answerRow;
    const player = activePlayers.find((p) => p.id === playerId);
    if (!attemptId || attempts[attemptId]?.status !== 'active' || player?.activeAttemptId !== attemptId) return;
    if (!(questionId in keyMap)) return;
    const isCorrect = answer === keyMap[questionId];
    scoreMap[playerId] = (scoreMap[playerId] || 0) + calcScore(
      isCorrect,
      scoreTimeTaken(answerRow),
      timer
    );
  });
  const totalQuestions = Array.isArray(gameState.questionOrder) && gameState.questionOrder.length
    ? gameState.questionOrder.length
    : questionSnap.size;
  const answerRows = answerSnap.docs.map((d) => d.data());
  const players = activePlayers
    .map((d) => {
      const activeAttemptId = d.activeAttemptId;
      if (!activeAttemptId || attempts[activeAttemptId]?.status !== 'active') return null;
      const playerAnswers = answerRows.filter((a) => a.playerId === d.id && a.attemptId === activeAttemptId && a.questionId in keyMap);
      const correctAnswers = playerAnswers.filter((a) => a.answer === keyMap[a.questionId]).length;
      const incorrectAnswers = playerAnswers.length - correctAnswers;
      const unanswered = Math.max(0, totalQuestions - playerAnswers.length);
      const answerTimestamps = playerAnswers
        .map((answer) => answer.timestamp)
        .filter(Boolean)
        .sort((a, b) => timestampMillis(a) - timestampMillis(b));
      return {
        ...d,
        ...(profiles[d.id] || {}),
        attemptId: activeAttemptId,
        score: scoreMap[d.id] || 0,
        correctAnswers,
        incorrectAnswers,
        unanswered,
        totalQuestions,
        // The last submitted answer is the participant's completion time.
        // If two values are equal, attempt ID and UID settle the tie.
        completionAt: answerTimestamps.at(-1) ?? null,
      };
    })
    .filter(Boolean);
  const sessionRef = doc(sessionsCol());
  const startedMillis = gameState.startedAt?.toMillis?.() ?? (gameState.startedAt?.seconds ? gameState.startedAt.seconds * 1000 : null);
  const timeTakenSeconds = startedMillis ? Math.max(0, Math.round((Date.now() - startedMillis) / 1000)) : null;
  const ranked = rankPlayers(players).map((p) => ({
    name: p.name, email: p.email || '', uid: p.uid || p.id,
    attemptId: p.attemptId,
    audienceCategory: p.audienceCategory || '', rollNumber: p.rollNumber || '',
    course: p.course || '', branch: p.branch || '', phoneNumber: p.phoneNumber || '',
    score: p.score, correctAnswers: p.correctAnswers, incorrectAnswers: p.incorrectAnswers,
    unanswered: p.unanswered, totalQuestions: p.totalQuestions,
    percentage: totalQuestions ? Math.round((p.correctAnswers / totalQuestions) * 10000) / 100 : 0,
    timeTakenSeconds,
    completedAt: p.completionAt ?? null,
  }));

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(gameRef);
    if (!snap.exists() || snap.data().sessionSaved) return;
    const attemptStates = await Promise.all(ranked.map((player) =>
      tx.get(doc(attemptsCol(), player.attemptId))
    ));
    const eligiblePlayers = ranked
      .filter((_, index) => attemptStates[index].exists() && attemptStates[index].data().status === 'active')
    const completedPlayers = rankPlayers(eligiblePlayers).map((player, index) => ({
      ...player,
      rank: index + 1,
    }));
    tx.set(sessionRef, {
      quizId: sessionRef.id,
      title:     gameState.title ?? 'Ethiccraft-Quiz',
      startedAt: gameState.startedAt ?? null,
      endedAt:   serverTimestamp(),
      players:   completedPlayers,
    });
    tx.update(gameRef, { sessionSaved: true });
    completedPlayers.forEach((player) => tx.update(doc(attemptsCol(), player.attemptId), {
      status: 'completed',
      completedAt: player.completedAt ?? serverTimestamp(),
      finalRank: player.rank,
    }));
    completedPlayers.forEach((player) => tx.update(doc(playersCol(), player.uid), {
      finalRank: player.rank,
      finalScore: player.score,
      completedAt: player.completedAt ?? serverTimestamp(),
    }));
  });
};

export const subscribeToSessions = (cb) =>
  onSnapshot(
    // Cap at the most recent 50 sessions so the history page stays fast
    // even after years of use. Older sessions remain in Firestore (admin
    // can still query them directly if ever needed).
    query(sessionsCol(), orderBy('endedAt', 'desc'), limit(50)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
  );
