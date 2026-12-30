import React, { useCallback, useEffect, useRef, useState } from 'react';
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
        iceServers: [...RTC_CONFIG.iceServers!, ...data.iceServers],
        iceCandidatePoolSize: 10,
      };
    }
  } catch (err) {
    console.warn('TURN credentials unavailable, falling back to STUN only:', err);
  }
  return RTC_CONFIG;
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
          const delayMs = state === 'disconnected' ? 4000 : 12000;
          iceRecoveryTimerRef.current = window.setTimeout(() => {
            if (!pcRef.current || statusRef.current !== 'connected') return;
            const cur = pcRef.current.iceConnectionState;
            if (cur === 'connected' || cur === 'completed') return;
            if (activeRoleRef.current === 'caller' && iceRestartAttemptsRef.current < 2) {
              void triggerIceRestart();
            } else if (iceRestartAttemptsRef.current >= 2) {
              setErrorMsg('Audio route timed out. Check network or restart call.');
            }
          }, delayMs);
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
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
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
  onAccept,
  onDecline,
  onToggleMute,
  onToggleSpeaker,
  onTapAudio,
  onEnd,
}) => {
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
