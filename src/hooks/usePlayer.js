import { useState, useEffect, useRef } from 'react';
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase/config';
import {
  joinGame,
  getPlayer,
  getParticipantProfile,
  getParticipantAttempt,
  createParticipantAttempt,
  invalidateParticipantAttempt,
  subscribeToPlayerRecord,
} from '../firebase/db';

export default function usePlayer(phase) {
  const [playerId, setPlayerId] = useState('');
  const [attemptId, setAttemptId] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [user, setUser] = useState(null);
  const [joining, setJoining] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState('');
  const [suggested, setSuggested] = useState('');
  const [verified, setVerified] = useState(false);
  const [invalidating, setInvalidating] = useState(false);
  const recoveringAttempt = useRef(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
    // Admin email/password auth shares this Firebase Auth instance. Only a
    // Google-authenticated account should count as a quiz player.
    const googleUser = currentUser?.providerData.some(
      (provider) => provider.providerId === 'google.com'
    ) ? currentUser : null;
    if (!active) return;
    setUser(googleUser);
    setVerified(false);
    setPlayerId('');
    setAttemptId('');
    setPlayerName('');

    if (!googleUser) {
      setSuggested('');
      setVerified(true);
      return;
    }

    setSuggested(googleUser.displayName || '');
    try {
      let player = await getPlayer(googleUser.uid);
      let profile = null;
      try {
        profile = await getParticipantProfile(googleUser.uid);
      } catch (profileError) {
        // Keep registration available if deployed rules do not yet allow
        // reading participant profiles.
        if (!String(profileError.code || '').endsWith('permission-denied')) throw profileError;
      }

      if (active && profile?.audienceCategory && profile?.phoneNumber) {
        // Recover a legacy/orphaned profile if its public player record was
        // removed by an older reset. joinGame overwrites the same UID profile
        // document and recreates the player; it does not create a duplicate.
        let currentAttemptId = player?.activeAttemptId || '';
        if (!player) {
          const restored = await joinGame({
            ...profile,
            name: profile.name,
            email: googleUser.email || '',
            uid: googleUser.uid,
          }, googleUser.uid);
          player = await getPlayer(googleUser.uid);
          currentAttemptId = restored.attemptId;
        }
        let attempt = currentAttemptId ? await getParticipantAttempt(currentAttemptId) : null;
        if (attempt?.status === 'invalidated' || !attempt) {
          currentAttemptId = await createParticipantAttempt(googleUser.uid);
          attempt = await getParticipantAttempt(currentAttemptId);
        }
        if (!active) return;
        if (attempt?.status === 'active' || attempt?.status === 'completed') {
          setPlayerId(googleUser.uid);
          setAttemptId(currentAttemptId);
          setPlayerName(profile.name || player.name);
        }
      }
    } catch (err) {
      if (!String(err?.code || '').endsWith('permission-denied')) {
        console.error('Could not load player profile:', err);
      }
    } finally {
      if (active) setVerified(true);
    }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!user || !playerId || phase !== 'waiting') return undefined;
    let active = true;
    const ensureWaitingAttempt = async (candidateAttemptId) => {
      if (recoveringAttempt.current) return;
      recoveringAttempt.current = true;
      try {
        let attempt = candidateAttemptId
          ? await getParticipantAttempt(candidateAttemptId)
          : null;
        let nextAttemptId = candidateAttemptId;
        if (!attempt || attempt.status === 'invalidated') {
          nextAttemptId = await createParticipantAttempt(user.uid);
          attempt = await getParticipantAttempt(nextAttemptId);
        }
        if (active && (attempt?.status === 'active' || attempt?.status === 'completed')) {
          setAttemptId(nextAttemptId);
        }
      } catch (err) {
        console.error('Could not prepare the next quiz attempt:', err);
      } finally {
        recoveringAttempt.current = false;
      }
    };

    const unsubscribe = subscribeToPlayerRecord(user.uid, (player) => {
      if (active && player) void ensureWaitingAttempt(player.activeAttemptId || '');
    });
    return () => { active = false; unsubscribe(); };
  }, [user, playerId, phase]);

  const signIn = async () => {
    setSigningIn(true);
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (caught) {
      let err = caught;
      if (err.code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          err = redirectError;
        }
      }
      console.error('Google sign-in failed:', err);
      const messages = {
        'auth/operation-not-allowed': 'Enable Google in Firebase Console → Authentication → Sign-in method.',
        'auth/unauthorized-domain': `Add ${window.location.hostname} in Firebase Console → Authentication → Settings → Authorized domains.`,
        'auth/popup-closed-by-user': 'The Google sign-in window was closed before finishing.',
        'auth/network-request-failed': 'Network error. Check your connection and try again.',
      };
      setError(messages[err.code] || `Google sign-in failed (${err.code || 'unknown error'}). Check the browser console for details.`);
    } finally {
      setSigningIn(false);
    }
  };

  const join = async (participant) => {
    if (!user) {
      setError('Sign in with Google before joining.');
      return;
    }
    const profile = typeof participant === 'string' ? { name: participant } : participant;
    const trimmed = String(profile.name || '').trim();
    if (trimmed.length < 2 || trimmed.length > 20) {
      setError('Name must be 2–20 characters.');
      return;
    }

    setJoining(true);
    setError('');
    setSuggested('');
    try {
      const joined = await joinGame({ ...profile, name: trimmed, email: user.email || '', uid: user.uid }, user.uid);
      setPlayerId(joined.id);
      setAttemptId(joined.attemptId);
      setPlayerName(trimmed);
    } catch (err) {
      if (err.message === 'NAME_TAKEN') {
        setSuggested(err.suggested);
        setError('name_taken');
      } else if (err.message === 'INVALID_NAME') {
        setError('Name must be 2–20 characters.');
      } else if (err.code === 'permission-denied') {
        setError('Firebase denied registration. Publish the current firestore.rules file to the ethiccraft-quiz-v3 project, then try again.');
      } else if (err.message === 'INVALID_PROFILE') {
        setError('Complete all required participant details before joining.');
      } else {
        setError('Could not join. Please try again.');
      }
    } finally {
      setJoining(false);
    }
  };

  const invalidateAttemptAndSignOut = async () => {
    if (!user || !playerId || !attemptId || invalidating) return;
    setInvalidating(true);
    setError('');
    try {
      await invalidateParticipantAttempt(user.uid, attemptId);
      setPlayerId('');
      setAttemptId('');
      setPlayerName('');
      await firebaseSignOut(auth);
    } catch (err) {
      if (err.message === 'ATTEMPT_COMPLETED') {
        // The host may end and save the quiz between Back and this transaction.
        // Completed results stay intact; the phase listener releases the guard.
        setError('');
        return;
      }
      console.error('Could not invalidate the active quiz attempt:', err);
      setError('Could not clear this attempt. Check your connection, then press Back again.');
    } finally {
      setInvalidating(false);
    }
  };

  return {
    playerId,
    attemptId,
    playerName,
    user,
    signIn,
    join,
    joining,
    signingIn,
    error,
    suggested,
    setSuggested,
    setError,
    verified,
    invalidating,
    invalidateAttemptAndSignOut,
  };
}
