import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../../services/firebase/firebaseConfig';
import { UserProfile } from '../../models/types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun3.l.google.com:19302',
        'stun:stun4.l.google.com:19302',
        'stun:stun.services.mozilla.com',
        'stun:stun.stunprotocol.org:3478',
      ],
    },
    { urls: ['stun:global.stun.twilio.com:3478'] },
  ],
  iceCandidatePoolSize: 10,
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

async function deleteCallData(
  collectionRoot: 'readingSessions' | 'chats',
  docId: string
): Promise<void> {
  try {
    for (const sub of ['callerCandidates', 'calleeCandidates']) {
      const snap = await getDocs(collection(db, collectionRoot, docId, 'call', 'signal', sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, collectionRoot, docId, 'call', 'signal')).catch(() => {});
  } catch (err) {
    console.warn('Could not delete call signaling data:', err);
  }
}

const FALLBACK_TURN_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'turn:openrelay.metered.ca:80',
      'turn:openrelay.metered.ca:443',
      'turns:openrelay.metered.ca:443?transport=tcp',
    ],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
];

async function buildRtcConfig(
  collectionRoot: 'readingSessions' | 'chats',
  docId: string
): Promise<RTCConfiguration> {
  try {
    const getTurn = httpsCallable<
      { sessionId?: string; chatId?: string },
      { iceServers: RTCIceServer[] }
    >(functions, 'getCoReadingTurnCredentials');
    const payload = collectionRoot === 'chats' ? { chatId: docId } : { sessionId: docId };
    const { data } = await getTurn(payload);
    if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
      return {
        iceServers: [...RTC_CONFIG.iceServers!, ...data.iceServers, ...FALLBACK_TURN_SERVERS],
        iceCandidatePoolSize: 10,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      };
    }
  } catch (err) {
    console.warn('TURN credentials unavailable, using fallback relay:', err);
  }
  return {
    ...RTC_CONFIG,
    iceServers: [...RTC_CONFIG.iceServers!, ...FALLBACK_TURN_SERVERS],
  };
}

function formatTimeStamp(ms: number = Date.now()): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatCallDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export type VoiceCallStatus = 'idle' | 'calling' | 'ringing' | 'connected';

interface SignalDocData {
  status?: 'calling' | 'connected' | 'ended' | 'declined';
  callerId?: string;
  callerName?: string;
  calleeId?: string;
  offer?: RTCSessionDescriptionInit;
  answer?: RTCSessionDescriptionInit;
  iceRestartId?: number;
  answerRestartId?: number;
  startedAt?: number;
  connectedAt?: number;
}

export function useCoReadingVoiceCall(params: {
  sessionId: string;
  collectionRoot?: 'readingSessions' | 'chats';
  currentUser: UserProfile;
  partnerName: string;
  disabled?: boolean;
  onLogCallEvent: (message: string) => Promise<void> | void;
}) {
  const {
    sessionId,
    collectionRoot = 'readingSessions',
    currentUser,
    partnerName,
    disabled,
    onLogCallEvent,
  } = params;
  const [status, setStatus] = useState<VoiceCallStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [iceState, setIceState] = useState<string>('new');
  const [callerName, setCallerName] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const unsubCandidatesRef = useRef<(() => void) | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const connectedAtRef = useRef<number | null>(null);
  const statusRef = useRef<VoiceCallStatus>('idle');
  const activeRoleRef = useRef<'caller' | 'callee' | null>(null);
  const iceRestartAttemptsRef = useRef(0);
  const iceRecoveryTimerRef = useRef<number | null>(null);
  const lastIceRestartIdRef = useRef<number>(0);
  const lastAnswerRestartIdRef = useRef<number>(0);
  const signalRef = doc(db, collectionRoot, sessionId, 'call', 'signal');

  const clearRecoveryTimer = useCallback(() => {
    if (iceRecoveryTimerRef.current !== null) {
      window.clearTimeout(iceRecoveryTimerRef.current);
      iceRecoveryTimerRef.current = null;
    }
  }, []);

  const playRemoteAudio = useCallback(async () => {
    const el = remoteAudioRef.current;
    if (!el) return;
    el.muted = speakerMuted;
    el.volume = 1;
    try {
      await el.play();
      setAudioBlocked(false);
    } catch {
      setAudioBlocked(true);
    }
  }, [speakerMuted]);

  const flushPendingCandidates = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    const queued = pendingCandidatesRef.current.splice(0);
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (err) {
        console.warn('Queued ICE candidate failed:', err);
      }
    }
  }, []);

  const triggerIceRestart = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || statusRef.current !== 'connected') return;
    if (activeRoleRef.current !== 'caller') return;
    if (iceRestartAttemptsRef.current >= 2) {
      setErrorMsg('Audio route blocked by network (strict NAT/firewall). Try Wi-Fi or restart call.');
      return;
    }
    iceRestartAttemptsRef.current += 1;
    try {
      const restartId = Date.now();
      lastIceRestartIdRef.current = restartId;
      const offer = await pc.createOffer({ iceRestart: true, offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      await updateDoc(signalRef, {
        offer: { type: offer.type, sdp: offer.sdp },
        iceRestartId: restartId,
      });
    } catch (err) {
      console.warn('Automatic ICE restart failed:', err);
    }
  }, [signalRef]);

  const attachPeerHandlers = useCallback(
    (pc: RTCPeerConnection) => {
      const remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          event.streams[0].getTracks().forEach((track) => {
            if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
              remoteStream.addTrack(track);
            }
          });
        } else if (event.track) {
          if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
            remoteStream.addTrack(event.track);
          }
        }
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = remoteStream;
          void playRemoteAudio();
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        setIceState(state);
        clearRecoveryTimer();

        if (state === 'connected' || state === 'completed') {
          iceRestartAttemptsRef.current = 0;
          setErrorMsg('');
          void playRemoteAudio();
          return;
        }

        if (state === 'failed') {
          if (activeRoleRef.current === 'caller' && iceRestartAttemptsRef.current < 2) {
            void triggerIceRestart();
          } else {
            setErrorMsg('Audio route blocked by network (strict NAT/firewall). Try Wi-Fi or restart call.');
          }
          return;
        }

        if (state === 'disconnected' || state === 'checking') {
          const delayMs = state === 'disconnected' ? 3500 : 5000;
          iceRecoveryTimerRef.current = window.setTimeout(() => {
            if (!pcRef.current || statusRef.current !== 'connected') return;
            const cur = pcRef.current.iceConnectionState;
            if (cur === 'connected' || cur === 'completed' || pcRef.current.connectionState === 'connected') return;
            if (activeRoleRef.current === 'caller' && iceRestartAttemptsRef.current < 2) {
              void triggerIceRestart();
            } else if (iceRestartAttemptsRef.current >= 2) {
              setErrorMsg('Audio route timed out. Check network or restart call.');
            }
          }, delayMs);
        }
      };

      pc.onconnectionstatechange = () => {
        const connState = pc.connectionState;
        if (connState === 'connected') {
          setIceState('connected');
          iceRestartAttemptsRef.current = 0;
          setErrorMsg('');
          clearRecoveryTimer();
          void playRemoteAudio();
        } else if (connState === 'failed' && activeRoleRef.current === 'caller' && iceRestartAttemptsRef.current < 2) {
          void triggerIceRestart();
        }
      };
    },
    [playRemoteAudio, clearRecoveryTimer, triggerIceRestart]
  );

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const cleanupPeer = useCallback(() => {
    clearRecoveryTimer();
    if (unsubCandidatesRef.current) {
      unsubCandidatesRef.current();
      unsubCandidatesRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    activeRoleRef.current = null;
    connectedAtRef.current = null;
    iceRestartAttemptsRef.current = 0;
    lastIceRestartIdRef.current = 0;
    lastAnswerRestartIdRef.current = 0;
    setMuted(false);
    setSpeakerMuted(false);
    setAudioBlocked(false);
    setIceState('new');
    setDurationSec(0);
    setStatus('idle');
  }, [clearRecoveryTimer]);

  // Live timer tick when call is connected
  useEffect(() => {
    if (status !== 'connected') return;
    if (!connectedAtRef.current) connectedAtRef.current = Date.now();
    const tick = () => {
      const start = connectedAtRef.current || Date.now();
      setDurationSec(Math.floor((Date.now() - start) / 1000));
      const pc = pcRef.current;
      if (pc) {
        if (
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed' ||
          pc.connectionState === 'connected'
        ) {
          setIceState((prev) => (prev === 'connected' || prev === 'completed' ? prev : 'connected'));
        }
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  // Soft in-app ringtone while receiving an incoming call
  useEffect(() => {
    if (status !== 'ringing') return;
    let ctx: AudioContext | null = null;
    const playRingChime = () => {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const now = ctx.currentTime;
        const notes = [523.25, 659.25];
        notes.forEach((freq, idx) => {
          if (!ctx) return;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.16);
          gain.gain.setValueAtTime(0.001, now + idx * 0.16);
          gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.42);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.16);
          osc.stop(now + idx * 0.16 + 0.45);
        });
      } catch {}
    };
    playRingChime();
    const ringTimer = window.setInterval(playRingChime, 2400);
    return () => {
      window.clearInterval(ringTimer);
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [status]);

  // Auto-cancel outgoing call if unanswered after 45 seconds
  useEffect(() => {
    if (status !== 'calling') return;
    const timer = window.setTimeout(() => {
      if (statusRef.current !== 'calling') return;
      void (async () => {
        try {
          await updateDoc(signalRef, { status: 'ended' }).catch(() => {});
          await onLogCallEvent(`📞 Call unanswered · ${formatTimeStamp()}`);
        } finally {
          cleanupPeer();
          void deleteCallData(collectionRoot, sessionId);
        }
      })();
    }, 45000);
    return () => window.clearTimeout(timer);
  }, [status, collectionRoot, sessionId, signalRef, cleanupPeer, onLogCallEvent]);

  // Listen to Firestore call signaling doc
  useEffect(() => {
    if (!sessionId || disabled) return;
    const unsub = onSnapshot(signalRef, async (snap) => {
      if (!snap.exists()) {
        if (statusRef.current !== 'idle') cleanupPeer();
        return;
      }
      const data = snap.data() as SignalDocData;

      if (data.status === 'calling' && data.callerId && data.callerId !== currentUser.uid) {
        if (statusRef.current === 'idle') {
          setCallerName(data.callerName || partnerName);
          setStatus('ringing');
        }
        return;
      }

      if (data.status === 'connected' && data.answer && activeRoleRef.current === 'caller') {
        const pc = pcRef.current;
        if (pc && !pc.currentRemoteDescription) {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
            await flushPendingCandidates();
            connectedAtRef.current = data.connectedAt || Date.now();
            setStatus('connected');
            void playRemoteAudio();
          } catch (err) {
            console.error('Failed to set remote answer:', err);
          }
        } else if (
          pc &&
          data.answerRestartId &&
          data.answerRestartId !== lastAnswerRestartIdRef.current
        ) {
          lastAnswerRestartIdRef.current = data.answerRestartId;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
            await flushPendingCandidates();
          } catch (err) {
            console.warn('Failed to apply restarted remote answer:', err);
          }
        }
        return;
      }

      if (
        data.status === 'connected' &&
        data.offer &&
        data.iceRestartId &&
        data.iceRestartId !== lastIceRestartIdRef.current &&
        activeRoleRef.current === 'callee'
      ) {
        const pc = pcRef.current;
        if (pc) {
          lastIceRestartIdRef.current = data.iceRestartId;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
            await flushPendingCandidates();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await updateDoc(signalRef, {
              answer: { type: answer.type, sdp: answer.sdp },
              answerRestartId: data.iceRestartId,
            });
          } catch (err) {
            console.warn('Failed to respond to ICE restart offer:', err);
          }
        }
        return;
      }

      if ((data.status === 'ended' || data.status === 'declined') && statusRef.current !== 'idle') {
        cleanupPeer();
      }
    });

    return () => {
      unsub();
      cleanupPeer();
    };
  }, [sessionId, currentUser.uid, partnerName, disabled, cleanupPeer]);

  const startCall = async () => {
    if (disabled || statusRef.current !== 'idle') return;
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      localStreamRef.current = stream;
      await deleteCallData(collectionRoot, sessionId);

      // Unlock audio playback inside user gesture for mobile Chrome/Safari
      void playRemoteAudio();

      const rtcConfig = await buildRtcConfig(collectionRoot, sessionId);
      const pc = new RTCPeerConnection(rtcConfig);
      pcRef.current = pc;
      activeRoleRef.current = 'caller';
      pendingCandidatesRef.current = [];

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachPeerHandlers(pc);

      const callerCandCol = collection(db, collectionRoot, sessionId, 'call', 'signal', 'callerCandidates');
      const calleeCandCol = collection(db, collectionRoot, sessionId, 'call', 'signal', 'calleeCandidates');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(callerCandCol, event.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);

      const startedAt = Date.now();
      await setDoc(signalRef, {
        status: 'calling',
        callerId: currentUser.uid,
        callerName: currentUser.displayName || 'Reader',
        offer: { type: offer.type, sdp: offer.sdp },
        startedAt,
      });

      unsubCandidatesRef.current = onSnapshot(calleeCandCol, (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added' || !pcRef.current) return;
          const candData = change.doc.data() as RTCIceCandidateInit;
          if (pcRef.current.remoteDescription) {
            void pcRef.current.addIceCandidate(new RTCIceCandidate(candData)).catch(() => {});
          } else {
            pendingCandidatesRef.current.push(candData);
          }
        });
      });

      setCallerName(currentUser.displayName || 'You');
      setStatus('calling');
      await onLogCallEvent(`📞 ${currentUser.displayName} started a voice call · ${formatTimeStamp(startedAt)}`);
    } catch (err) {
      cleanupPeer();
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : 'Could not start voice call.'
      );
      setTimeout(() => setErrorMsg(''), 3500);
    }
  };

  const acceptCall = async () => {
    if (disabled || statusRef.current !== 'ringing') return;
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS });
      localStreamRef.current = stream;

      // Unlock audio playback inside user gesture for mobile Chrome/Safari
      void playRemoteAudio();

      const rtcConfig = await buildRtcConfig(collectionRoot, sessionId);
      const pc = new RTCPeerConnection(rtcConfig);
      pcRef.current = pc;
      activeRoleRef.current = 'callee';
      pendingCandidatesRef.current = [];

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      attachPeerHandlers(pc);

      const callerCandCol = collection(db, collectionRoot, sessionId, 'call', 'signal', 'callerCandidates');
      const calleeCandCol = collection(db, collectionRoot, sessionId, 'call', 'signal', 'calleeCandidates');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(calleeCandCol, event.candidate.toJSON()).catch(() => {});
        }
      };

      // Start listening for caller ICE candidates immediately (buffer until remoteDescription is set)
      unsubCandidatesRef.current = onSnapshot(callerCandCol, (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added' || !pcRef.current) return;
          const candData = change.doc.data() as RTCIceCandidateInit;
          if (pcRef.current.remoteDescription) {
            void pcRef.current.addIceCandidate(new RTCIceCandidate(candData)).catch(() => {});
          } else {
            pendingCandidatesRef.current.push(candData);
          }
        });
      });

      // Fetch current offer from the signal doc snapshot
      const offerSnap = await new Promise<SignalDocData | null>((resolve) => {
        const stop = onSnapshot(
          signalRef,
          (snap) => {
            stop();
            resolve(snap.exists() ? (snap.data() as SignalDocData) : null);
          },
          () => {
            stop();
            resolve(null);
          }
        );
      });

      if (!offerSnap?.offer) {
        cleanupPeer();
        return;
      }

      await pc.setRemoteDescription(new RTCSessionDescription(offerSnap.offer));
      await flushPendingCandidates();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const connectedAt = Date.now();
      await updateDoc(signalRef, {
        status: 'connected',
        calleeId: currentUser.uid,
        answer: { type: answer.type, sdp: answer.sdp },
        connectedAt,
      });

      connectedAtRef.current = connectedAt;
      setStatus('connected');
      void playRemoteAudio();
      await onLogCallEvent(`📞 Call connected · ${formatTimeStamp(connectedAt)}`);
    } catch (err) {
      cleanupPeer();
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied.'
          : 'Could not accept voice call.'
      );
      setTimeout(() => setErrorMsg(''), 3500);
    }
  };

  const declineCall = async () => {
    try {
      await updateDoc(signalRef, { status: 'declined' }).catch(() => {});
      await onLogCallEvent(`📞 Call declined · ${formatTimeStamp()}`);
    } finally {
      cleanupPeer();
    }
  };

  const endCall = async () => {
    const dur = durationSec;
    const wasConnected = statusRef.current === 'connected';
    try {
      await updateDoc(signalRef, { status: 'ended' }).catch(() => {});
      const label = wasConnected
        ? `📞 Call ended (${formatCallDuration(dur)}) · ${formatTimeStamp()}`
        : `📞 Call cancelled · ${formatTimeStamp()}`;
      await onLogCallEvent(label);
    } finally {
      cleanupPeer();
      void deleteCallData(collectionRoot, sessionId);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = next;
      remoteAudioRef.current.volume = 1;
      if (!next) {
        void remoteAudioRef.current.play().then(() => setAudioBlocked(false)).catch(() => {});
      }
    }
  };

  return {
    status,
    muted,
    speakerMuted,
    audioBlocked,
    iceState,
    callerName,
    durationSec,
    errorMsg,
    remoteAudioRef,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleSpeaker,
    playRemoteAudio,
  };
}

export const VoiceCallChatBanner: React.FC<{
  status: VoiceCallStatus;
  callerName: string;
  durationSec: number;
  muted: boolean;
  speakerMuted: boolean;
  audioBlocked: boolean;
  iceState: string;
  errorMsg: string;
  fullScreen?: boolean;
  partnerName?: string;
  partnerUsername?: string;
  partnerAvatar?: string;
  onAccept: () => void;
  onDecline: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onTapAudio: () => void;
  onEnd: () => void;
}> = ({
  status,
  callerName,
  durationSec,
  muted,
  speakerMuted,
  audioBlocked,
  iceState,
  errorMsg,
  fullScreen = false,
  partnerName,
  partnerUsername,
  partnerAvatar,
  onAccept,
  onDecline,
  onToggleMute,
  onToggleSpeaker,
  onTapAudio,
  onEnd,
}) => {
  if (errorMsg && (!fullScreen || status === 'idle')) {
    return (
      <div className="shrink-0 bg-red-950/70 border-b border-red-700/70 px-3 py-1.5 text-[11px] text-red-200">
        {errorMsg}
      </div>
    );
  }

  if (fullScreen && (status === 'ringing' || status === 'calling' || status === 'connected')) {
    const displayName = (status === 'ringing' ? callerName : partnerName || callerName) || 'Reader';
    const initial = Array.from(displayName)[0]?.toUpperCase() || 'R';
    const audioConnected = iceState === 'connected' || iceState === 'completed';
    const statusLabel =
      status === 'ringing'
        ? 'Incoming voice call…'
        : status === 'calling'
        ? 'Calling…'
        : audioConnected
        ? formatCallDuration(durationSec)
        : durationSec > 0
        ? `${formatCallDuration(durationSec)} · Connecting audio…`
        : 'Connecting…';

    const overlay = (
      <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-between bg-[#0B0A12] text-white px-6 py-10 sm:py-14 overflow-hidden select-none">
        {partnerAvatar && (
          <img
            src={partnerAvatar}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25 blur-3xl scale-110"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-[#120F1D]/75 to-black/90" />

        {/* Top header */}
        <div className="relative z-10 flex flex-col items-center gap-1 pt-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-white/85 backdrop-blur-md border border-white/10">
            <span className={`h-2 w-2 rounded-full ${status === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-[#E43136] animate-pulse'}`} />
            Redcover Voice Call
          </span>
        </div>

        {/* Center caller/partner profile */}
        <div className="relative z-10 flex flex-col items-center text-center my-auto">
          <div className="relative flex items-center justify-center mb-6">
            {(status === 'ringing' || status === 'calling') && (
              <>
                <span className="absolute h-36 w-36 rounded-full bg-[#E43136]/20 animate-ping" />
                <span className="absolute h-32 w-32 rounded-full border border-white/20 animate-pulse" />
              </>
            )}
            {partnerAvatar ? (
              <img
                src={partnerAvatar}
                alt={displayName}
                className="relative h-28 w-28 sm:h-32 sm:w-32 rounded-full object-cover border-4 border-white/20 shadow-2xl"
              />
            ) : (
              <div className="relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full bg-gradient-to-br from-[#E43136] to-[#8B5CF6] text-4xl font-bold text-white border-4 border-white/20 shadow-2xl">
                {initial}
              </div>
            )}
          </div>

          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            {displayName}
          </h2>
          {partnerUsername && (
            <p className="mt-1 text-sm text-white/70">@{partnerUsername}</p>
          )}
          <p className="mt-3 text-sm sm:text-base font-medium tabular-nums text-white/85">
            {statusLabel}
          </p>

          {errorMsg && (
            <p className="mt-3 rounded-xl bg-red-500/20 border border-red-400/40 px-3 py-1.5 text-xs text-red-200">
              {errorMsg}
            </p>
          )}
          {status === 'connected' && audioBlocked && (
            <button
              type="button"
              onClick={onTapAudio}
              className="mt-4 rounded-full bg-amber-500/25 border border-amber-400/50 px-4 py-2 text-xs font-semibold text-amber-100 cursor-pointer hover:bg-amber-500/35"
            >
              Tap here to turn on speaker audio
            </button>
          )}
        </div>

        {/* Bottom Instagram-style action dock */}
        <div className="relative z-10 flex items-center justify-center gap-6 sm:gap-8 pb-4">
          {status === 'ringing' ? (
            <>
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onDecline}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-xl hover:bg-red-700 active:scale-95 transition-all cursor-pointer"
                  aria-label="Decline call"
                >
                  <PhoneOff className="h-7 w-7" />
                </button>
                <span className="text-xs text-white/75">Decline</span>
              </div>
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onAccept}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xl hover:bg-emerald-600 active:scale-95 transition-all cursor-pointer animate-pulse"
                  aria-label="Accept call"
                >
                  <Phone className="h-7 w-7" />
                </button>
                <span className="text-xs text-white/75">Accept</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleSpeaker}
                  className={`flex h-14 w-14 items-center justify-center rounded-full backdrop-blur-md transition-all active:scale-95 cursor-pointer ${
                    speakerMuted
                      ? 'bg-amber-500 text-white'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                  aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                >
                  {speakerMuted ? <VolumeX className="h-6 w-6" /> : <Volume2 className="h-6 w-6" />}
                </button>
                <span className="text-[11px] text-white/70">
                  {speakerMuted ? 'Speaker Off' : 'Speaker'}
                </span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleMute}
                  className={`flex h-14 w-14 items-center justify-center rounded-full backdrop-blur-md transition-all active:scale-95 cursor-pointer ${
                    muted
                      ? 'bg-amber-500 text-white'
                      : 'bg-white/15 text-white hover:bg-white/25'
                  }`}
                  aria-label={muted ? 'Unmute mic' : 'Mute mic'}
                >
                  {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
                </button>
                <span className="text-[11px] text-white/70">
                  {muted ? 'Unmute' : 'Mute'}
                </span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={onEnd}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-xl hover:bg-red-700 active:scale-95 transition-all cursor-pointer"
                  aria-label="End call"
                >
                  <PhoneOff className="h-7 w-7" />
                </button>
                <span className="text-[11px] text-white/75">End</span>
              </div>
            </>
          )}
        </div>
      </div>
    );

    return typeof document !== 'undefined' ? createPortal(overlay, document.body) : overlay;
  }

  if (errorMsg) {
    return (
      <div className="shrink-0 bg-red-950/70 border-b border-red-700/70 px-3 py-1.5 text-[11px] text-red-200">
        {errorMsg}
      </div>
    );
  }

  if (status === 'ringing') {
    return (
      <div className="shrink-0 flex items-center justify-between gap-2 bg-emerald-950/80 border-b border-emerald-600/70 px-3 py-2 text-[11px] text-emerald-100">
        <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
          <PhoneIncoming className="h-3.5 w-3.5 shrink-0 text-emerald-400 animate-bounce" />
          <span className="truncate">
            <strong>{callerName}</strong> is calling…
          </span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <Phone className="h-3 w-3" />
            Accept
          </button>
          <button
            type="button"
            onClick={onDecline}
            className="inline-flex items-center gap-1 rounded-lg bg-red-600/90 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-red-700 cursor-pointer"
          >
            <PhoneOff className="h-3 w-3" />
            Decline
          </button>
        </div>
      </div>
    );
  }

  if (status === 'calling') {
    return (
      <div className="shrink-0 flex items-center justify-between gap-2 bg-sky-950/80 border-b border-sky-700/70 px-3 py-2 text-[11px] text-sky-100">
        <span className="inline-flex items-center gap-1.5 truncate">
          <Phone className="h-3.5 w-3.5 shrink-0 text-sky-400 animate-pulse" />
          Calling… waiting for answer
        </span>
        <button
          type="button"
          onClick={onEnd}
          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-red-700 cursor-pointer shrink-0"
        >
          <PhoneOff className="h-3 w-3" />
          End
        </button>
      </div>
    );
  }

  if (status === 'connected') {
    const audioConnected = iceState === 'connected' || iceState === 'completed';
    return (
      <div className="shrink-0 bg-emerald-950/85 border-b border-emerald-600/70 px-3 py-2 text-[11px] text-emerald-100 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 truncate">
            <span className={`h-2 w-2 rounded-full animate-pulse shrink-0 ${audioConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span>{audioConnected ? 'Speaker call' : 'Connecting audio…'}</span>
            <strong className="font-mono tabular-nums text-emerald-300">
              {formatCallDuration(durationSec)}
            </strong>
          </span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleSpeaker}
              className={`rounded-lg p-1.5 cursor-pointer ${
                speakerMuted ? 'bg-amber-600 text-white' : 'bg-white/15 text-emerald-200 hover:bg-white/25'
              }`}
              title={speakerMuted ? 'Unmute speaker' : 'Speaker ON (click to mute)'}
              aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
            >
              {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className={`rounded-lg p-1.5 cursor-pointer ${
                muted ? 'bg-amber-600 text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              title={muted ? 'Unmute mic' : 'Mute mic'}
              aria-label={muted ? 'Unmute mic' : 'Mute mic'}
            >
              {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onEnd}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              <PhoneOff className="h-3 w-3" />
              End
            </button>
          </div>
        </div>
        {audioBlocked && (
          <button
            type="button"
            onClick={onTapAudio}
            className="w-full rounded-lg bg-amber-500/25 border border-amber-400/50 py-1 text-[10px] font-semibold text-amber-100 cursor-pointer"
          >
            Tap here to turn on speaker audio
          </button>
        )}
      </div>
    );
  }

  return null;
};
