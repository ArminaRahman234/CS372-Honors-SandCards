import React, { useEffect, useState, useRef } from 'react';
import Peer from 'peerjs';
import { socket } from './Lobby';
import Table from './Table';
import PlayerSeats from './PlayerSeats';
import Hand from './Hand';
import Scoreboard from './Scoreboard';
import ActionLog from './ActionLog';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export default function Room({ roomData, mySocketId, onLeaveRoom }) {
  const currentId = mySocketId || socket.id;
  const tableRef = useRef(null);
  const handRef = useRef(null);
  const [isHandDropTarget, setIsHandDropTarget] = useState(false);
  const [isScoreboardOpen, setIsScoreboardOpen] = useState(false);
  const [cardBack, setCardBack] = useState(
    () => localStorage.getItem('sandcards_cardBack') || 'B1'
  );
  const [dealCount, setDealCount] = useState(5);
  const [confirmKickId, setConfirmKickId] = useState(null);

  // Voice Chat (PeerJS) state & refs
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const activeCallsRef = useRef(new Map());
  const callsWithStreamRef = useRef(new Set());
  const remoteAudioRefs = useRef(new Map());
  const loggedPlayingRef = useRef(new Set());
  const [myPeerId, setMyPeerId] = useState('');
  const [isMicOn, setIsMicOn] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState({});

  const logVoiceDebug = (event, payload = {}) => {
    const entry = { ts: new Date().toISOString().slice(11, 23), event, ...payload };
    console.log('[SandCards-Voice]', entry);
    window.__sandcardsVoiceLogs = window.__sandcardsVoiceLogs || [];
    window.__sandcardsVoiceLogs.push(entry);
  };

  const attachRemoteStream = (remotePeerId, stream) => {
    loggedPlayingRef.current.delete(remotePeerId);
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
    loggedPlayingRef.current.delete(remotePeerId);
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

    logVoiceDebug('outgoing_call', { toPeer: targetPeerId, hasLocalStream: hasStream });

    call.on('stream', (remoteStream) => {
      logVoiceDebug('remote_stream_received', {
        fromPeer: targetPeerId,
        audioTracks: remoteStream.getAudioTracks().length,
      });
      attachRemoteStream(targetPeerId, remoteStream);
    });

    call.on('close', () => {
      logVoiceDebug('call_closed', { peer: targetPeerId });
      removeRemotePeer(targetPeerId);
    });

    call.on('error', (err) => {
      logVoiceDebug('call_error', { peer: targetPeerId, message: err?.message });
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
      logVoiceDebug('peer_open', { id });
      setMyPeerId(id);
    });

    peer.on('error', (err) => {
      logVoiceDebug('peer_error', { type: err?.type, message: err?.message });
    });

    peer.on('disconnected', () => {
      logVoiceDebug('peer_disconnected');
    });

    peer.on('call', (call) => {
      logVoiceDebug('incoming_call', {
        fromPeer: call.peer,
        hasLocalStream: Boolean(localStreamRef.current),
      });
      call.answer(localStreamRef.current || undefined);
      activeCallsRef.current.set(call.peer, call);

      call.on('stream', (remoteStream) => {
        logVoiceDebug('remote_stream_received', {
          fromPeer: call.peer,
          audioTracks: remoteStream.getAudioTracks().length,
        });
        attachRemoteStream(call.peer, remoteStream);
      });

      call.on('close', () => {
        logVoiceDebug('call_closed', { peer: call.peer });
        removeRemotePeer(call.peer);
      });

      call.on('error', (err) => {
        logVoiceDebug('call_error', { peer: call.peer, message: err?.message });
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
      loggedPlayingRef.current.clear();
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
    
    // Clean up calls and streams for peers that left or changed peerId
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
    setIsDeafened((prev) => !prev);
  };

  const handleCardBackChange = (e) => {
    const nextStyle = e.target.value;
    setCardBack(nextStyle);
    localStorage.setItem('sandcards_cardBack', nextStyle);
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

  const { roomCode, players, gameState } = roomData;

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [roomCode]);

  const hostKey = localStorage.getItem(`hostKey_${roomCode}`);
  const isHost = Boolean(hostKey);
  const myHand = gameState?.hands?.[currentId] || [];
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

  return (
    <div className="room-session max-w-6xl mx-auto px-3 py-4 pb-52 sm:p-5 sm:pb-56 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <h2 className="text-lg sm:text-xl font-bold">Room Code: {roomCode}</h2>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(`${window.location.origin}/room/${roomCode}`);
              alert(`Copied room link: ${window.location.origin}/room/${roomCode}`);
            }}
            className="px-2.5 py-1 rounded bg-slate-200 text-slate-700 text-xs font-medium hover:bg-slate-300"
          >
            Copy Link
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <label className="text-xs sm:text-sm text-slate-600 flex items-center gap-1">
            Back:
            <select
              value={cardBack}
              onChange={handleCardBackChange}
              className="px-1.5 py-1 sm:px-2 sm:py-1.5 rounded border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm"
            >
              <option value="B1">Gray</option>
              <option value="B2">Pink</option>
              <option value="classic-blue">Blue</option>
              <option value="classic-red">Red</option>
            </select>
          </label>
          <button
            onClick={handleToggleMic}
            className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded text-xs sm:text-sm font-medium ${
              isMicOn
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-red-600 text-white hover:bg-red-700'
            }`}
          >
            {isMicOn ? 'Mic: On' : 'Mic: Muted'}
          </button>
          <button
            onClick={handleToggleDeafen}
            className={`px-2.5 py-1 sm:px-3 sm:py-1.5 rounded text-xs sm:text-sm font-medium ${
              isDeafened
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {isDeafened ? 'Speaker: Off' : 'Speaker: On'}
          </button>
          <button
            onClick={() => setIsScoreboardOpen(true)}
            className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700"
          >
            Scoreboard
          </button>
          {localStorage.getItem(`hostKey_${roomCode}`) && (
            <button
              onClick={handleSaveSession}
              className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded bg-emerald-700 text-white text-xs sm:text-sm hover:bg-emerald-800"
            >
              Save Session
            </button>
          )}
          <button
            onClick={onLeaveRoom}
            className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded bg-slate-200 text-slate-800 text-xs sm:text-sm hover:bg-slate-300"
          >
            Leave Room
          </button>
        </div>
      </div>

      {/* Players & Controls Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4 p-3 sm:p-4 rounded-xl bg-slate-100 border border-slate-200">
        <div>
          <h3 className="font-semibold text-sm sm:text-base mb-1">Players Connected ({players.length}):</h3>
          <ul className="space-y-1.5 text-xs sm:text-sm">
            {players.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-1.5">
                <strong>{p.username}</strong>
                {p.id === currentId && <span className="text-slate-500">(You)</span>}
                {roomData.hostId === p.id && (
                  <span className="px-1.5 py-0.5 text-xs rounded bg-indigo-100 text-indigo-800 font-medium">
                    Host
                  </span>
                )}
                {roomData.dealerId === p.id && (
                  <span className="px-1.5 py-0.5 text-xs rounded bg-amber-100 text-amber-800 font-medium">
                    Dealer
                  </span>
                )}
                <span>
                  — Hand: {gameState?.handCounts?.[p.id] ?? gameState?.hands?.[p.id]?.length ?? 0} | Score:{' '}
                  {gameState?.scores?.[p.id] ?? 0}
                  {isDealer && (
                    <>
                      {' '}(
                      <button onClick={() => handleScoreChange(p.id, 1)} className="underline hover:text-emerald-700">+1</button> /{' '}
                      <button onClick={() => handleScoreChange(p.id, -1)} className="underline hover:text-red-700">-1</button>
                      )
                    </>
                  )}
                </span>

                {isHost && roomData.dealerId !== p.id && (
                  <button
                    onClick={() => handleAssignDealer(p.id)}
                    className="ml-1 px-2 py-0.5 text-xs rounded bg-amber-600 text-white hover:bg-amber-700"
                  >
                    Make Dealer
                  </button>
                )}

                {isHost && p.id !== currentId && (
                  confirmKickId === p.id ? (
                    <span className="inline-flex items-center gap-1 ml-1">
                      <button
                        onClick={() => handleKickPlayer(p.id)}
                        className="px-2 py-0.5 text-xs rounded bg-red-600 text-white font-medium hover:bg-red-700"
                      >
                        Confirm Kick
                      </button>
                      <button
                        onClick={() => setConfirmKickId(null)}
                        className="px-1.5 py-0.5 text-xs rounded bg-slate-200 text-slate-700 hover:bg-slate-300"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setConfirmKickId(p.id)}
                      className="ml-1 px-2 py-0.5 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200 font-medium"
                    >
                      Kick
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {isDealer ? (
            <>
              <button onClick={handleShuffle} className="px-2.5 py-1.5 sm:px-3 rounded bg-slate-800 text-white text-xs sm:text-sm hover:bg-slate-700">
                Shuffle Deck
              </button>

              <div className="flex items-center rounded bg-amber-600 text-white text-xs sm:text-sm overflow-hidden">
                <button
                  onClick={handleDeal}
                  className="px-2.5 py-1.5 sm:px-3 font-medium hover:bg-amber-700"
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
                  className="w-11 sm:w-12 py-1 px-1 text-center text-slate-900 bg-amber-50 border-x border-amber-700 focus:outline-none"
                />
                <button
                  onClick={handleDeal}
                  className="px-2.5 py-1.5 sm:px-3 font-medium hover:bg-amber-700"
                >
                  Cards
                </button>
              </div>

              <button onClick={handleDrawCard} className="px-2.5 py-1.5 sm:px-3 rounded bg-slate-800 text-white text-xs sm:text-sm hover:bg-slate-700">
                Draw 1 Card
              </button>

              <button onClick={handleReset} className="px-2.5 py-1.5 sm:px-3 rounded bg-red-600 text-white text-xs sm:text-sm hover:bg-red-700">
                Reset Table
              </button>
            </>
          ) : (
            <>
              <span className="px-2.5 py-1.5 sm:px-3 rounded bg-slate-200 text-slate-600 text-xs">
                {dealerName ? `Dealer: ${dealerName}` : 'No Dealer Assigned'}
              </span>

              <button onClick={handleDrawCard} className="px-2.5 py-1.5 sm:px-3 rounded bg-slate-800 text-white text-xs sm:text-sm hover:bg-slate-700">
                Draw 1 Card
              </button>
            </>
          )}
        </div>
      </div>

      {/* Shared Central Table + Real-Time Action Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-9 space-y-2.5">
          <PlayerSeats
            seats={topSeats}
            currentSocketId={currentId}
            hostId={roomData.hostId}
            dealerId={roomData.dealerId}
            handCounts={gameState?.handCounts || {}}
            scores={gameState?.scores || {}}
          />

          <Table
            tableCards={tableCards}
            deckCount={deckCount}
            actionLog={gameState?.actionLog || []}
            backStyle={cardBack}
            tableRef={tableRef}
            handRef={handRef}
            onHandHoverChange={setIsHandDropTarget}
            onMoveCard={handleMoveCard}
            onFlipCard={handleFlipCard}
            onPickupCard={handlePickupCard}
            onDrawCard={handleDrawCard}
          />

          <PlayerSeats
            seats={bottomSeats}
            currentSocketId={currentId}
            hostId={roomData.hostId}
            dealerId={roomData.dealerId}
            handCounts={gameState?.handCounts || {}}
            scores={gameState?.scores || {}}
          />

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
                    el.play()
                      .then(() => {
                        if (!loggedPlayingRef.current.has(remotePeerId)) {
                          loggedPlayingRef.current.add(remotePeerId);
                          logVoiceDebug('audio_playing', { remotePeerId });
                        }
                      })
                      .catch((err) =>
                        logVoiceDebug('audio_play_failed', {
                          remotePeerId,
                          name: err?.name,
                          message: err?.message,
                        })
                      );
                  } else {
                    remoteAudioRefs.current.delete(remotePeerId);
                  }
                }}
              />
            ))}
          </div>
        </div>
        <div className="lg:col-span-3">
          <ActionLog actionLog={gameState?.actionLog || []} />
        </div>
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

      {/* Fixed Bottom Private Hand Overlay */}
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
  );
}