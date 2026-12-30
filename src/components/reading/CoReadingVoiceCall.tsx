import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff } from 'lucide-react';
import { db } from '../../services/firebase/firebaseConfig';
import { deleteSessionCallData } from '../../services/firebase/readingSessionService';
import { UserProfile } from '../../models/types';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ],
};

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
  startedAt?: number;
  connectedAt?: number;
}

export function useCoReadingVoiceCall(params: {
  sessionId: string;
  currentUser: UserProfile;
  partnerName: string;
  disabled?: boolean;
  onLogCallEvent: (message: string) => Promise<void> | void;
}) {
  const { sessionId, currentUser, partnerName, disabled, onLogCallEvent } = params;
  const [status, setStatus] = useState<VoiceCallStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [callerName, setCallerName] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const unsubCandidatesRef = useRef<(() => void) | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  const statusRef = useRef<VoiceCallStatus>('idle');
  const activeRoleRef = useRef<'caller' | 'callee' | null>(null);
  const signalRef = doc(db, 'readingSessions', sessionId, 'call', 'signal');

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const cleanupPeer = useCallback(() => {
    if (unsubCandidatesRef.current) {
      unsubCandidatesRef.current();
      unsubCandidatesRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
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
    activeRoleRef.current = null;
    connectedAtRef.current = null;
    setMuted(false);
    setDurationSec(0);
    setStatus('idle');
  }, []);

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
            connectedAtRef.current = data.connectedAt || Date.now();
            setStatus('connected');
          } catch (err) {
            console.error('Failed to set remote answer:', err);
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      await deleteSessionCallData(sessionId);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      activeRoleRef.current = 'caller';

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current && event.streams[0]) {
          remoteAudioRef.current.srcObject = event.streams[0];
          void remoteAudioRef.current.play().catch(() => {});
        }
      };

      const callerCandCol = collection(db, 'readingSessions', sessionId, 'call', 'signal', 'callerCandidates');
      const calleeCandCol = collection(db, 'readingSessions', sessionId, 'call', 'signal', 'calleeCandidates');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(callerCandCol, event.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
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
          if (change.type === 'added' && pcRef.current) {
            void pcRef.current.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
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
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;
      activeRoleRef.current = 'callee';

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current && event.streams[0]) {
          remoteAudioRef.current.srcObject = event.streams[0];
          void remoteAudioRef.current.play().catch(() => {});
        }
      };

      const callerCandCol = collection(db, 'readingSessions', sessionId, 'call', 'signal', 'callerCandidates');
      const calleeCandCol = collection(db, 'readingSessions', sessionId, 'call', 'signal', 'calleeCandidates');

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void addDoc(calleeCandCol, event.candidate.toJSON()).catch(() => {});
        }
      };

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
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const connectedAt = Date.now();
      await updateDoc(signalRef, {
        status: 'connected',
        calleeId: currentUser.uid,
        answer: { type: answer.type, sdp: answer.sdp },
        connectedAt,
      });

      unsubCandidatesRef.current = onSnapshot(callerCandCol, (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added' && pcRef.current) {
            void pcRef.current.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      connectedAtRef.current = connectedAt;
      setStatus('connected');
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
      void deleteSessionCallData(sessionId);
    }
  };

  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  return {
    status,
    muted,
    callerName,
    durationSec,
    errorMsg,
    remoteAudioRef,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
  };
}

export const VoiceCallChatBanner: React.FC<{
  status: VoiceCallStatus;
  callerName: string;
  durationSec: number;
  muted: boolean;
  errorMsg: string;
  onAccept: () => void;
  onDecline: () => void;
  onToggleMute: () => void;
  onEnd: () => void;
}> = ({
  status,
  callerName,
  durationSec,
  muted,
  errorMsg,
  onAccept,
  onDecline,
  onToggleMute,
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
    return (
      <div className="shrink-0 flex items-center justify-between gap-2 bg-emerald-950/80 border-b border-emerald-600/70 px-3 py-2 text-[11px] text-emerald-100">
        <span className="inline-flex items-center gap-1.5 truncate">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span>Voice call live</span>
          <strong className="font-mono tabular-nums text-emerald-300">
            {formatCallDuration(durationSec)}
          </strong>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            className={`rounded-lg p-1.5 cursor-pointer ${
              muted ? 'bg-amber-600 text-white' : 'bg-white/10 text-white hover:bg-white/20'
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
            End Call
          </button>
        </div>
      </div>
    );
  }

  return null;
};
