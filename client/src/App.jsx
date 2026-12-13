import React, { useState, useEffect } from 'react';
import Lobby from './components/Lobby';
import { socket } from './components/Lobby'; // Import shared socket instance
import Room from './components/Room';
import './index.css';

const USER_STORAGE_KEY = 'sandcards_google_user';

export default function App() {
  const [roomData, setRoomData] = useState(null);
  const [mySocketId, setMySocketId] = useState(() => socket?.id || '');
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(USER_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const handleLoginSuccess = (verifiedUser) => {
    setUser(verifiedUser);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(verifiedUser));
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem(USER_STORAGE_KEY);
  };

  useEffect(() => {
    if (!socket) return;

    const syncSocketId = () => setMySocketId(socket.id || '');
    socket.on('connect', syncSocketId);

    // Keep listener active for all incoming room updates (joins/leaves/kicks)
    socket.on('room_updated', (data) => {
      setMySocketId(socket.id || '');
      if (data?.roomCode && window.location.pathname !== `/room/${data.roomCode}`) {
        window.history.replaceState(null, '', `/room/${data.roomCode}`);
      }
      setRoomData((prev) => ({
        ...prev,
        ...data,
        gameState: data.gameState ?? prev?.gameState,
      }));
    });

    // Listen for live card/table state changes (shuffle, deal, play, move, flip, reset)
    socket.on('game_state_updated', (updatedGameState) => {
      setRoomData((prev) => (prev ? { ...prev, gameState: updatedGameState } : prev));
    });

    return () => {
      socket.off('connect', syncSocketId);
      socket.off('room_updated');
      socket.off('game_state_updated');
    };
  }, []);

  useEffect(() => {
    if (!roomData?.roomCode) {
      document.title = 'SandCards';
      return;
    }
    const roomTitle = roomData.roomName || roomData.gameState?.roomName;
    document.title = roomTitle
      ? `${roomTitle} (${roomData.roomCode}) — SandCards`
      : `Room ${roomData.roomCode} — SandCards`;

    return () => {
      document.title = 'SandCards';
    };
  }, [roomData?.roomCode, roomData?.roomName, roomData?.gameState?.roomName]);

  const handleLeaveRoom = () => {
    if (roomData?.roomCode) {
      socket?.emit('leave_room', { roomCode: roomData.roomCode });
    }
    window.history.replaceState(null, '', '/');
    setRoomData(null);
    window.location.reload();
  };

  return (
    <main className="app-container">
      {!roomData ? (
        <Lobby
          user={user}
          onLoginSuccess={handleLoginSuccess}
          onLogout={handleLogout}
        />
      ) : (
        <Room
          roomData={roomData}
          mySocketId={mySocketId}
          user={user}
          onLoginSuccess={handleLoginSuccess}
          onLogout={handleLogout}
          onLeaveRoom={handleLeaveRoom}
        />
      )}
    </main>
  );
}