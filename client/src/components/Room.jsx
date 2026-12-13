import React, { useEffect, useState, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import Peer from 'peerjs';
import { socket } from './Lobby';
import Table from './Table';
import PlayerSeats from './PlayerSeats';
import Hand from './Hand';
import Scoreboard from './Scoreboard';
import ActionLog from './ActionLog';
import Settings from './Settings';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const SCREEN_BACKDROPS = {
  emerald: 'bg-emerald-950/[0.16]',
  ocean: 'bg-sky-950/[0.18]',
  burgundy: 'bg-rose-950/[0.18]',
  slate: 'bg-slate-900/[0.16]',
};

export default function Room({
  roomData,
  mySocketId,
  user = null,
  onLoginSuccess,
  onLogout,
  onLeaveRoom,
}) {
  
  const currentId = mySocketId || socket?.id || '';
  
  const tableRef = useRef(null);
  const handRef = useRef(null);

  const [isHandDropTarget, setIsHandDropTarget] = useState(false);
  const [isScoreboardOpen, setIsScoreboardOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [cardBack, setCardBack] = useState(
    () => localStorage.getItem('sandcards_cardBack') || 'B1'
  );

  const [tableTheme, setTableTheme] = useState(
    () => localStorage.getItem('sandcards_tableTheme') || 'emerald'
  );
  const [tableOpacity, setTableOpacity] = useState(
    () => Number(localStorage.getItem('sandcards_tableOpacity') ?? 100)
  );
  const [tableShape, setTableShape] = useState(
    () => localStorage.getItem('sandcards_tableShape') || 'rounded'
  );
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(
    () => localStorage.getItem('sandcards_multiSelectMode') === 'true'
  );

  const [dealCount, setDealCount] = useState(5);
  const [confirmKickId, setConfirmKickId] = useState(null);

  // Voice Chat (PeerJS) state & refs
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const activeCallsRef = useRef(new Map());
  const callsWithStreamRef = useRef(new Set());
  const remoteAudioRefs = useRef(new Map());
  const audioContextsRef = useRef(new Map());

  const [myPeerId, setMyPeerId] = useState('');
  const [isMicOn, setIsMicOn] = useState(false);
  const [isDeafened, setIsDeafened] = useState(true);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [speakingPlayerIds, setSpeakingPlayerIds] = useState([]);

  const [isQrOpen, setIsQrOpen] = useState(false);

  const attachRemoteStream = (remotePeerId, stream) => {
    setRemoteStreams((prev) => ({ ...prev, [remotePeerId]: stream }));
  };

  const removeRemotePeer = (remotePeerId) => {
    const existingCall = activeCallsRef.current.get(remotePeerId);
    if (existingCall) {
      try {
        existingCall.close();
      } catch {
        // Ignore already-closed call errors
      }
      activeCallsRef.current.delete(remotePeerId);
    }
    callsWithStreamRef.current.delete(remotePeerId);
    remoteAudioRefs.current.delete(remotePeerId);
    setRemoteStreams((prev) => {
      if (!(remotePeerId in prev)) return prev;
      const next = { ...prev };
      delete next[remotePeerId];
      return next;
    });
  };

  const startOutgoingCall = (peer, targetPeerId, streamToSend) => {
    const existingCall = activeCallsRef.current.get(targetPeerId);
    if (existingCall) {
      try {
        existingCall.close();
      } catch {
        // Ignore already-closed call errors
      }
      activeCallsRef.current.delete(targetPeerId);
    }

    const hasStream = Boolean(streamToSend);
    const call = peer.call(targetPeerId, streamToSend || undefined);
    if (!call) return;

    activeCallsRef.current.set(targetPeerId, call);
    if (hasStream) {
      callsWithStreamRef.current.add(targetPeerId);
    } else {
      callsWithStreamRef.current.delete(targetPeerId);
    }

    call.on('stream', (remoteStream) => {
      attachRemoteStream(targetPeerId, remoteStream);
    });

    call.on('close', () => {
      removeRemotePeer(targetPeerId);
    });

    call.on('error', () => {
      removeRemotePeer(targetPeerId);
    });
  };

  // Initialize PeerJS client and answer incoming audio calls
  useEffect(() => {
    const peer = new Peer(undefined, {
      config: { iceServers: ICE_SERVERS },
    });
    peerRef.current = peer;

    peer.on('open', (id) => {
      setMyPeerId(id);
    });

    peer.on('call', (call) => {
      call.answer(localStreamRef.current || undefined);
      activeCallsRef.current.set(call.peer, call);

      call.on('stream', (remoteStream) => {
        attachRemoteStream(call.peer, remoteStream);
      });

      call.on('close', () => {
        removeRemotePeer(call.peer);
      });

      call.on('error', () => {
        removeRemotePeer(call.peer);
      });
    });

    return () => {
      activeCallsRef.current.forEach((call) => {
        try {
          call.close();
        } catch {
          // Ignore cleanup errors
        }
      });
      activeCallsRef.current.clear();
      callsWithStreamRef.current.clear();
      remoteAudioRefs.current.clear();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      peer.destroy();
      peerRef.current = null;
    };
  }, []);

  // Register our PeerJS ID with the Socket.io room once both roomCode and myPeerId are ready
  useEffect(() => {
    if (roomData?.roomCode && myPeerId) {
      socket.emit('register_peer', { roomCode: roomData.roomCode, peerId: myPeerId });
    }
  }, [roomData?.roomCode, myPeerId]);

  // Connect to room peers with a peerId and upgrade calls without a stream when mic turns on
  useEffect(() => {
    const peer = peerRef.current;
    if (!peer || !myPeerId) return;

    const currentPlayers = roomData?.players || [];
    const activePeerIds = new Set(
      currentPlayers
        .filter((p) => p.id !== currentId && p.peerId && p.peerId !== myPeerId)
        .map((p) => p.peerId)
    );

    Array.from(activeCallsRef.current.keys()).forEach((existingPeerId) => {
      if (!activePeerIds.has(existingPeerId)) {
        removeRemotePeer(existingPeerId);
      }
    });

    const stream = isMicOn ? localStreamRef.current : null;

    activePeerIds.forEach((targetPeerId) => {
      const hasExistingCall = activeCallsRef.current.has(targetPeerId);
      const alreadySentStream = callsWithStreamRef.current.has(targetPeerId);

      if (!hasExistingCall && myPeerId < targetPeerId) {
        startOutgoingCall(peer, targetPeerId, stream);
      } else if (hasExistingCall && stream && !alreadySentStream && myPeerId < targetPeerId) {
        startOutgoingCall(peer, targetPeerId, stream);
      }
    });
  }, [roomData?.players, currentId, myPeerId, isMicOn]);

  // Apply Deafen (speaker mute) across all active remote <audio> elements
  useEffect(() => {
    remoteAudioRefs.current.forEach((audioEl) => {
      if (audioEl) {
        audioEl.muted = isDeafened;
        audioEl.volume = 1;
      }
    });
  }, [isDeafened, remoteStreams]);

  // Detect active outgoing and incoming voice levels via Web Audio AnalyserNode
  useEffect(() => {
    const SPEAKING_THRESHOLD = 14;
    const POLL_MS = 100;

    const currentPlayers = roomData?.players || [];
    const peerToPlayerId = new Map();
    const mutedPlayerIds = new Set();

    currentPlayers.forEach((p) => {
      if (p.peerId) {
        peerToPlayerId.set(p.peerId, p.id);
      }
      if (p.isMuted) {
        mutedPlayerIds.add(p.id);
      }
    });

    const sources = [];
    const AudioCtx = window.AudioContext || window.webkitAudioContext;

    const createMeter = (key, stream) => {
      if (!AudioCtx || !stream) return null;
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) return null;

      let entry = audioContextsRef.current.get(key);
      if (!entry || entry.stream !== stream) {
        if (entry?.ctx) {
          entry.ctx.close().catch(() => {});
        }
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        entry = {
          ctx,
          stream,
          analyser,
          data: new Uint8Array(analyser.frequencyBinCount),
        };
        audioContextsRef.current.set(key, entry);
      }

      if (entry.ctx.state === 'suspended') {
        entry.ctx.resume().catch(() => {});
      }

      return entry;
    };

    if (isMicOn && localStreamRef.current && currentId) {
      const localMeter = createMeter('local', localStreamRef.current);
      if (localMeter) {
        sources.push({ playerId: currentId, meter: localMeter });
      }
    } else {
      const existingLocal = audioContextsRef.current.get('local');
      if (existingLocal) {
        existingLocal.ctx.close().catch(() => {});
        audioContextsRef.current.delete('local');
      }
    }

    const activeRemoteKeys = new Set();
    Object.entries(remoteStreams).forEach(([remotePeerId, stream]) => {
      const remoteKey = `remote:${remotePeerId}`;
      activeRemoteKeys.add(remoteKey);
      const playerId = peerToPlayerId.get(remotePeerId);
      if (!playerId || mutedPlayerIds.has(playerId)) return;

      const remoteMeter = createMeter(remoteKey, stream);
      if (remoteMeter) {
        sources.push({ playerId, meter: remoteMeter });
      }
    });

    Array.from(audioContextsRef.current.keys()).forEach((key) => {
      if (key.startsWith('remote:') && !activeRemoteKeys.has(key)) {
        const stale = audioContextsRef.current.get(key);
        stale?.ctx?.close().catch(() => {});
        audioContextsRef.current.delete(key);
      }
    });

    const intervalId = setInterval(() => {
      const activeSpeakers = new Set();

      sources.forEach(({ playerId, meter }) => {
        if (mutedPlayerIds.has(playerId)) return;
        meter.analyser.getByteFrequencyData(meter.data);
        let sum = 0;
        for (let i = 0; i < meter.data.length; i += 1) {
          sum += meter.data[i];
        }
        const avgVolume = meter.data.length ? sum / meter.data.length : 0;
        if (avgVolume > SPEAKING_THRESHOLD) {
          activeSpeakers.add(playerId);
        }
      });

      const nextList = Array.from(activeSpeakers);
      setSpeakingPlayerIds((prev) => {
        if (
          prev.length === nextList.length &&
          prev.every((id, idx) => id === nextList[idx])
        ) {
          return prev;
        }
        return nextList;
      });
    }, POLL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [isMicOn, currentId, roomData?.players, remoteStreams]);

  useEffect(() => {
    const ctxMap = audioContextsRef.current;
    return () => {
      ctxMap.forEach((entry) => {
        entry?.ctx?.close().catch(() => {});
      });
      ctxMap.clear();
    };
  }, []);

  const handleToggleMic = async () => {
    if (!isMicOn) {
      try {
        let stream = localStreamRef.current;
        if (!stream) {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          localStreamRef.current = stream;
        }
        stream.getAudioTracks().forEach((track) => {
          track.enabled = true;
        });
        setIsMicOn(true);
        socket.emit('toggle_mic', { roomCode: roomData.roomCode, isMuted: false });
      } catch (err) {
        console.error('Microphone access denied or unavailable:', err);
        alert('Could not access microphone. Please check browser audio permissions.');
      }
    } else {
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      setIsMicOn(false);
      socket.emit('toggle_mic', { roomCode: roomData.roomCode, isMuted: true });
    }
  };

  const handleToggleDeafen = () => {
    setIsDeafened((prev) => {
      const nextDeafened = !prev;
      if (!nextDeafened) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          ctx.resume().catch(() => {}).finally(() => ctx.close().catch(() => {}));
        }
        remoteAudioRefs.current.forEach((audioEl) => {
          if (audioEl) {
            audioEl.muted = false;
            audioEl.volume = 1;
            audioEl.play().catch(() => {});
          }
        });
      }
      return nextDeafened;
    });
  };

  const handleCardBackChange = (e) => {
    const nextStyle = e.target.value;
    setCardBack(nextStyle);
    localStorage.setItem('sandcards_cardBack', nextStyle);
  };

  const handleTableThemeChange = (e) => {
    const nextTheme = e.target.value;
    setTableTheme(nextTheme);
    localStorage.setItem('sandcards_tableTheme', nextTheme);
  };

  const handleTableOpacityChange = (e) => {
    const nextOpacity = Number(e.target.value);
    setTableOpacity(nextOpacity);
    localStorage.setItem('sandcards_tableOpacity', String(nextOpacity));
  };

  const handleTableShapeChange = (e) => {
    const nextShape = e.target.value;
    setTableShape(nextShape);
    localStorage.setItem('sandcards_tableShape', nextShape);
  };

  const handleToggleMultiSelect = () => {
    setIsMultiSelectMode((prev) => {
      const next = !prev;
      localStorage.setItem('sandcards_multiSelectMode', String(next));
      return next;
    });
  };

  useEffect(() => {
    const handleKicked = (message) => {
      alert(message);
      onLeaveRoom();
    };

    const handleError = (message) => {
      alert(message);
    };

    const handleSaved = ({ message }) => {
      alert(message);
    };

    socket.on('kicked', handleKicked);
    socket.on('error_message', handleError);
    socket.on('session_saved', handleSaved);

    return () => {
      socket.off('kicked', handleKicked);
      socket.off('error_message', handleError);
      socket.off('session_saved', handleSaved);
    };
  }, [onLeaveRoom]);

  const { roomCode, roomName, players, gameState } = roomData;
  const displayRoomName = roomName || gameState?.roomName || '';

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [roomCode]);

  const hostKey = localStorage.getItem(`hostKey_${roomCode}`);
  const isHost = Boolean(hostKey) && roomData.hostId === currentId;
  const myHand = gameState?.hands?.[currentId] || [];
  const hasHand = myHand.length > 0;
  const deckCount = gameState?.deck?.length ?? 0;
  const tableCards = gameState?.tableCards || [];
  const isDealer = roomData.dealerId === currentId;
  const dealerName = players.find((p) => p.id === roomData.dealerId)?.username;

  // Rotate players so the current user is first, then split evenly between bottom and top rows
  const myIndex = players.findIndex((p) => p.id === currentId);

  const rotatedPlayers =
    myIndex > 0
      ? [...players.slice(myIndex), ...players.slice(0, myIndex)]
      : players;

  const bottomCount = Math.ceil(rotatedPlayers.length / 2);
  const bottomSeats = rotatedPlayers.slice(0, bottomCount);
  const topSeats = rotatedPlayers.slice(bottomCount);

  const handleShuffle = () => socket.emit('shuffle_deck', { roomCode });

  const handleDeal = () => {
    const count = Math.max(1, Math.min(52, Number(dealCount) || 1));
    socket.emit('deal_cards', { roomCode, count });
  };
  const handleReset = () => socket.emit('reset_game', { roomCode });

  const handlePlayCardAt = (cardId, x, y) => {
    socket.emit('play_card', { roomCode, cardId, x, y });
  };

  const handlePlayCardRandom = (cardId) => {
    const randomX = Math.floor(Math.random() * 200) - 100;
    const randomY = Math.floor(Math.random() * 100) - 50;
    socket.emit('play_card', { roomCode, cardId, x: randomX, y: randomY });
  };

  const handleMoveCard = (cardId, x, y, isFinal = false) => {
    socket.emit('move_card', { roomCode, cardId, x, y, isFinal });
  };

  const handleFlipCard = (cardId) => {
    socket.emit('flip_card', { roomCode, cardId });
  };

  const handlePickupCard = (cardId) => {
    socket.emit('pickup_card', { roomCode, cardId });
  };

  const handleDrawCard = () => socket.emit('draw_card', { roomCode });

  const handleAssignDealer = (targetPlayerId) => {
    socket.emit('assign_dealer', { roomCode, hostKey, targetPlayerId });
  };

  const handleScoreChange = (targetPlayerId, delta) => {
    socket.emit('update_score', { roomCode, targetPlayerId, delta });
  };

  const handleSaveSession = () => {
    socket.emit('save_session', { roomCode, hostKey });
  };

  const handleKickPlayer = (targetPlayerId) => {
    socket.emit('kick_player', { roomCode, hostKey, targetPlayerId });
    setConfirmKickId(null);
  };

  const handleSetCardFace = (cardId, faceUp) => {
    socket.emit('set_card_face', { roomCode, cardId, faceUp });
  };

  const defaultPlayFaceUp = Boolean(gameState?.defaultPlayFaceUp);

  const handleToggleDefaultPlayFace = () => {
    socket.emit('set_default_play_face', {
      roomCode,
      faceUp: !defaultPlayFaceUp,
    });
  };

  const handleMoveCardGroup = (moves, isFinal = false) => {
    socket.emit('move_card_group', { roomCode, moves, isFinal });
  };

  const handleAlignCards = (cardIds, mode = 'stack') => {
    socket.emit('align_cards', { roomCode, cardIds, mode });
  };

  const handleFlipCards = (cardIds) => {
    socket.emit('flip_cards', { roomCode, cardIds });
  };

  const handlePickupCards = (cardIds) => {
    socket.emit('pickup_cards', { roomCode, cardIds });
  };

  return (
    <div
      className={`w-full min-h-dvh overflow-x-hidden ${
        SCREEN_BACKDROPS[tableTheme] || SCREEN_BACKDROPS.emerald
      } transition-colors duration-200`}
    >
      <div
        className={`room-session w-full px-2 py-2 sm:px-3 sm:py-2.5 space-y-2 sm:space-y-2.5 ${
          hasHand ? 'pb-56 sm:pb-60' : 'pb-36 sm:pb-40'
        }`}
      >
        {/* Top Header: Room Name / Code / Share on Left, Scoreboard & Settings on Right */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2">
            {displayRoomName && (
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">{displayRoomName}</h2>
            )}
            <span
              className={
                displayRoomName
                  ? 'text-xs sm:text-sm font-semibold text-slate-600'
                  : 'text-lg sm:text-xl font-bold'
              }
            >
              Room Code: {roomCode}
            </span>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/room/${roomCode}`);
                alert(`Copied room link: ${window.location.origin}/room/${roomCode}`);
              }}
              className="px-2.5 py-1 rounded bg-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-300"
            >
              Copy Link
            </button>
            <button
              onClick={() => setIsQrOpen(true)}
              className="px-2.5 py-1 rounded bg-slate-800 text-white text-xs font-medium hover:bg-slate-700"
            >
              QR Code
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => setIsScoreboardOpen(true)}
              className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700"
            >
              Scoreboard
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded bg-slate-800 text-white text-xs sm:text-sm font-medium hover:bg-slate-700"
            >
              Settings
            </button>
          </div>
        </div>

        {/* Main Workspace: Compact Left Players List | Wide Center Seats + Table | Compact Right ActionLog */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-start">
          {/* Left Sidebar: Players Connected */}
          <aside className="lg:col-span-2 p-2 rounded-xl bg-slate-100 border border-slate-200 min-w-0">
            <h3 className="font-semibold text-xs mb-1.5">
              Players Connected ({players.length}):
            </h3>
            <ul className="space-y-1.5 text-xs">
              {players.map((p) => {
                const isPlayerSpeaking = speakingPlayerIds.includes(p.id);

                return (
                  <li
                    key={p.id}
                    className="space-y-0.5 pb-1.5 border-b border-slate-200/80 last:border-b-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center gap-1">
                      <strong className="truncate">{p.username}</strong>
                      {p.id === currentId && <span className="text-slate-500">(You)</span>}
                      {roomData.hostId === p.id && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-100 text-indigo-800 font-medium">
                          Host
                        </span>
                      )}
                      {roomData.dealerId === p.id && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-medium">
                          Dealer
                        </span>
                      )}
                      {isPlayerSpeaking && (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-100 text-emerald-800 font-semibold animate-pulse">
                          Speaking
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-700">
                      Hand: {gameState?.handCounts?.[p.id] ?? gameState?.hands?.[p.id]?.length ?? 0} | Score:{' '}
                      {gameState?.scores?.[p.id] ?? 0}
                      {isDealer && (
                        <>
                          {' '}(
                          <button
                            onClick={() => handleScoreChange(p.id, 1)}
                            className="underline hover:text-emerald-700"
                          >
                            +1
                          </button>{' '}
                          /{' '}
                          <button
                            onClick={() => handleScoreChange(p.id, -1)}
                            className="underline hover:text-red-700"
                          >
                            -1
                          </button>
                          )
                        </>
                      )}
                    </div>

                    {(isHost && roomData.dealerId !== p.id) || (isHost && p.id !== currentId) ? (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {isHost && roomData.dealerId !== p.id && (
                          <button
                            onClick={() => handleAssignDealer(p.id)}
                            className="px-1.5 py-0.5 text-[10px] rounded bg-amber-600 text-white hover:bg-amber-700"
                          >
                            Make Dealer
                          </button>
                        )}

                        {isHost && p.id !== currentId &&
                          (confirmKickId === p.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                onClick={() => handleKickPlayer(p.id)}
                                className="px-1.5 py-0.5 text-[10px] rounded bg-red-600 text-white font-medium hover:bg-red-700"
                              >
                                Confirm Kick
                              </button>
                              <button
                                onClick={() => setConfirmKickId(null)}
                                className="px-1.5 py-0.5 text-[10px] rounded bg-slate-200 text-slate-700 hover:bg-slate-300"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setConfirmKickId(p.id)}
                              className="px-1.5 py-0.5 text-[10px] rounded bg-red-100 text-red-700 hover:bg-red-200 font-medium"
                            >
                              Kick
                            </button>
                          ))}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Center Column: Top Seats + Central Table + Bottom Seats */}
          <div className="lg:col-span-8 space-y-2 min-w-0">
            <PlayerSeats
              seats={topSeats}
              currentSocketId={currentId}
              hostId={roomData.hostId}
              dealerId={roomData.dealerId}
              handCounts={gameState?.handCounts || {}}
              scores={gameState?.scores || {}}
              speakingPlayerIds={speakingPlayerIds}
            />

            <Table
              tableCards={tableCards}
              deckCount={deckCount}
              actionLog={gameState?.actionLog || []}
              backStyle={cardBack}
              tableTheme={tableTheme}
              tableOpacity={tableOpacity}
              tableShape={tableShape}
              defaultPlayFaceUp={defaultPlayFaceUp}
              onToggleDefaultPlayFace={handleToggleDefaultPlayFace}
              isMultiSelectMode={isMultiSelectMode}
              onToggleMultiSelect={handleToggleMultiSelect}
              hasHand={hasHand}
              tableRef={tableRef}
              handRef={handRef}
              onHandHoverChange={setIsHandDropTarget}
              onMoveCard={handleMoveCard}
              onMoveCardGroup={handleMoveCardGroup}
              onAlignCards={handleAlignCards}
              onFlipCard={handleFlipCard}
              onFlipCards={handleFlipCards}
              onSetCardFace={handleSetCardFace}
              onPickupCard={handlePickupCard}
              onPickupCards={handlePickupCards}
              onDrawCard={handleDrawCard}
            />

            <PlayerSeats
              seats={bottomSeats}
              currentSocketId={currentId}
              hostId={roomData.hostId}
              dealerId={roomData.dealerId}
              handCounts={gameState?.handCounts || {}}
              scores={gameState?.scores || {}}
              speakingPlayerIds={speakingPlayerIds}
            />
          </div>

          {/* Right Column: Single Action Log */}
          <div className="lg:col-span-2 h-[340px] sm:h-[380px] min-w-0">
            <ActionLog actionLog={gameState?.actionLog || []} />
          </div>
        </div>

        {/* Bottom Dock: Scores + Mic/Speaker (Left) | Private Hand (Center) | Game Controls (Right) */}
        <div className="fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 border-t border-slate-800 px-2 py-2 sm:px-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
            {/* Left Side of Bottom Dock: Scores + Mic & Speaker */}
            <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
              <div className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-slate-100">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 mb-1">
                  <span>Scores</span>
                  <button
                    type="button"
                    onClick={() => setIsScoreboardOpen(true)}
                    className="text-indigo-400 hover:underline"
                  >
                    Expand
                  </button>
                </div>
                <div className="space-y-0.5 max-h-14 overflow-y-auto text-[11px]">
                  {players.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-1">
                      <span className="truncate">
                        {p.username}
                        {p.id === currentId ? ' (You)' : ''}
                      </span>
                      <span className="flex items-center gap-0.5 shrink-0 font-semibold">
                        {gameState?.scores?.[p.id] ?? 0}
                        {isDealer && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleScoreChange(p.id, 1)}
                              className="px-1 rounded bg-slate-700 hover:bg-emerald-700 text-white"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              onClick={() => handleScoreChange(p.id, -1)}
                              className="px-1 rounded bg-slate-700 hover:bg-red-700 text-white"
                            >
                              -
                            </button>
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className={`flex-1 py-1 px-1.5 rounded text-[11px] font-semibold truncate ${
                    isMicOn
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-red-600 text-white hover:bg-red-700'
                  }`}
                >
                  {isMicOn ? 'Mic: On' : 'Mic: Muted'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleDeafen}
                  className={`flex-1 py-1 px-1.5 rounded text-[11px] font-semibold truncate ${
                    isDeafened
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  {isDeafened ? 'Speaker: Off' : 'Speaker: On'}
                </button>
              </div>
            </div>

            {/* Center of Bottom Dock: Private Hand */}
            <div className="lg:col-span-8 min-w-0">
              <Hand
                hand={myHand}
                backStyle={cardBack}
                tableRef={tableRef}
                handRef={handRef}
                isDropTarget={isHandDropTarget}
                onPlayCardAt={handlePlayCardAt}
                onPlayCardRandom={handlePlayCardRandom}
              />
            </div>

            {/* Right Side of Bottom Dock: Shuffle, Reset, Deal & Draw */}
            <div className="lg:col-span-2 flex flex-col gap-1.5 min-w-0">
              {isDealer ? (
                <>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleShuffle}
                      className="flex-1 py-1.5 px-2 rounded bg-slate-800 text-white text-[11px] font-semibold hover:bg-slate-700 border border-slate-600 truncate"
                    >
                      Shuffle Deck
                    </button>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="flex-1 py-1.5 px-2 rounded bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 truncate"
                    >
                      Reset Table
                    </button>
                  </div>

                  <div className="flex items-center rounded bg-amber-600 text-white text-[11px] overflow-hidden">
                    <button
                      type="button"
                      onClick={handleDeal}
                      className="flex-1 py-1.5 px-1.5 font-semibold hover:bg-amber-700 truncate"
                    >
                      Deal
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, deckCount)}
                      value={dealCount}
                      onChange={(e) => setDealCount(e.target.value)}
                      aria-label="Number of cards to deal"
                      className="w-10 py-1 px-1 text-center text-slate-900 bg-amber-50 border-x border-amber-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleDeal}
                      className="flex-1 py-1.5 px-1.5 font-semibold hover:bg-amber-700 truncate"
                    >
                      Cards
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDrawCard}
                    className="w-full py-1.5 px-2 rounded bg-slate-800 text-white text-[11px] font-semibold hover:bg-slate-700 border border-slate-600 truncate"
                  >
                    Draw 1 Card
                  </button>
                </>
              ) : (
                <>
                  <span className="w-full py-1.5 px-2 rounded bg-slate-800 text-slate-300 text-[11px] text-center font-medium truncate">
                    {dealerName ? `Dealer: ${dealerName}` : 'No Dealer Assigned'}
                  </span>
                  <button
                    type="button"
                    onClick={handleDrawCard}
                    className="w-full py-1.5 px-2 rounded bg-slate-800 text-white text-[11px] font-semibold hover:bg-slate-700 border border-slate-600 truncate"
                  >
                    Draw 1 Card
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Hidden WebRTC Remote Audio Players */}
        <div className="hidden" aria-hidden="true">
          {Object.entries(remoteStreams).map(([remotePeerId, stream]) => (
            <audio
              key={remotePeerId}
              autoPlay
              playsInline
              muted={isDeafened}
              ref={(el) => {
                if (el) {
                  remoteAudioRefs.current.set(remotePeerId, el);
                  el.volume = 1;
                  if (el.srcObject !== stream) {
                    el.srcObject = stream;
                  }
                  el.play().catch(() => {});
                } else {
                  remoteAudioRefs.current.delete(remotePeerId);
                }
              }}
            />
          ))}
        </div>

        {/* Interactive Scoreboard Modal */}
        <Scoreboard
          isOpen={isScoreboardOpen}
          onClose={() => setIsScoreboardOpen(false)}
          players={players}
          scores={gameState?.scores || {}}
          dealerId={roomData.dealerId}
          currentSocketId={currentId}
          isDealer={isDealer}
          onScoreChange={handleScoreChange}
        />

        <Settings
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          roomCode={roomCode}
          roomName={displayRoomName}
          user={user}
          onLoginSuccess={onLoginSuccess}
          onLogout={onLogout}
          isHost={isHost}
          cardBack={cardBack}
          onCardBackChange={handleCardBackChange}
          tableTheme={tableTheme}
          onTableThemeChange={handleTableThemeChange}
          tableOpacity={tableOpacity}
          onTableOpacityChange={handleTableOpacityChange}
          tableShape={tableShape}
          onTableShapeChange={handleTableShapeChange}
          defaultPlayFaceUp={defaultPlayFaceUp}
          onToggleDefaultPlayFace={handleToggleDefaultPlayFace}
          isMultiSelectMode={isMultiSelectMode}
          onToggleMultiSelect={handleToggleMultiSelect}
          onSaveSession={handleSaveSession}
          onLeaveRoom={onLeaveRoom}
        />

        {/* QR Code Share Modal */}
        {isQrOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            onClick={() => setIsQrOpen(false)}
          >
            <div
              className="w-full max-w-xs rounded-2xl bg-white shadow-2xl border border-slate-200 p-5 text-center space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Scan to Join</h3>
                <button
                  type="button"
                  onClick={() => setIsQrOpen(false)}
                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs font-medium hover:bg-slate-200"
                >
                  Close
                </button>
              </div>

              {displayRoomName && (
                <div className="text-sm font-semibold text-slate-800">{displayRoomName}</div>
              )}

              <div className="inline-flex p-3 rounded-xl bg-white border border-slate-200 shadow-sm">
                <QRCodeSVG
                  value={`${window.location.origin}/room/${roomCode}`}
                  size={180}
                  level="M"
                />
              </div>

              <div className="space-y-1">
                <div className="text-xs font-mono font-bold tracking-wider text-slate-800">
                  Code: {roomCode}
                </div>
                <div className="text-[11px] text-slate-500 break-all">
                  {`${window.location.origin}/room/${roomCode}`}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}