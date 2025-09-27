import { WebSocketServer } from 'ws';

const wss = new WebSocketServer({ port: 5174 });

const rooms = new Map();
const clients = new Map();

console.log('🚀 WebSocket server listening on :5174');

function broadcast(roomId, message, excludeClient = null) {
  const room = rooms.get(roomId);
  if (!room) return;

  room.players.forEach((playerData, clientId) => {
    const client = clients.get(clientId);
    if (client && client !== excludeClient && client.readyState === 1) {
      client.send(JSON.stringify(message));
    }
  });
}

wss.on('connection', function connection(ws) {
  const clientId = `client-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  clients.set(clientId, ws);
  console.log('✅ Client connected:', clientId);

  ws.on('message', function message(data) {
    try {
      const msg = JSON.parse(data.toString());

      if (msg.type === 'join_room') {
        const { roomId, name, preferredTeam } = msg;

        if (!rooms.has(roomId)) {
          rooms.set(roomId, {
            hostId: null,
            players: new Map(),
            teams: { team1: [], team2: [] },
            state: null
          });
        }

        const room = rooms.get(roomId);

        if (room.players.size >= 4) {
          ws.send(JSON.stringify({ type: 'room_full' }));
          return;
        }

        // Assign team
        const team1Count = room.teams.team1.length;
        const team2Count = room.teams.team2.length;
        let assignedTeam = preferredTeam || 'team1';

        if (assignedTeam === 'team1' && team1Count > team2Count + 1) {
          assignedTeam = 'team2';
        } else if (assignedTeam === 'team2' && team2Count > team1Count + 1) {
          assignedTeam = 'team1';
        }

        // Set host if first player
        if (!room.hostId) {
          room.hostId = clientId;
        }

        // Add player
        room.players.set(clientId, {
          name: name || `Player${room.players.size + 1}`,
          team: assignedTeam,
          slotIndex: room.players.size,
          roomId: roomId
        });
        room.teams[assignedTeam].push(clientId);

        console.log(`Player ${name} joined room ${roomId} as ${assignedTeam}`);

        // Send room update to all
        const playerList = Array.from(room.players.entries()).map(([id, data]) => ({
          id,
          name: data.name,
          team: data.team,
          slotIndex: data.slotIndex
        }));

        const roomUpdate = {
          type: 'room_update',
          players: playerList,
          hostId: room.hostId,
          teams: {
            team1: room.teams.team1.map(id => ({
              id,
              name: room.players.get(id).name
            })),
            team2: room.teams.team2.map(id => ({
              id,
              name: room.players.get(id).name
            }))
          }
        };

        // Send to everyone in room including sender
        room.players.forEach((_, playerId) => {
          const client = clients.get(playerId);
          if (client && client.readyState === 1) {
            client.send(JSON.stringify(roomUpdate));
          }
        });

        // Send state sync to new player if host has state
        if (room.state && clientId !== room.hostId) {
          ws.send(JSON.stringify({
            type: 'state_sync',
            ...room.state
          }));
        }
      }

      else if (msg.type === 'host_state') {
        // Find player's room
        let playerRoom = null;
        for (const [roomId, room] of rooms) {
          if (room.players.has(clientId) && room.hostId === clientId) {
            playerRoom = { roomId, room };
            break;
          }
        }

        if (playerRoom) {
          playerRoom.room.state = msg;
          broadcast(playerRoom.roomId, {
            type: 'state_sync',
            score: msg.score,
            ball: msg.ball,
            celebration: msg.celebration
          }, ws);
        }
      }

      else if (msg.type === 'player_state') {
        // Find player's room
        let playerRoom = null;
        for (const [roomId, room] of rooms) {
          if (room.players.has(clientId)) {
            playerRoom = { roomId, room };
            break;
          }
        }

        if (playerRoom) {
          const playerData = playerRoom.room.players.get(clientId);
          broadcast(playerRoom.roomId, {
            type: 'player_state',
            playerId: clientId,
            team: playerData.team,
            slotIndex: playerData.slotIndex,
            ...msg
          }, ws);
        }
      }
    } catch (error) {
      console.error('Message parse error:', error);
    }
  });

  ws.on('close', function() {
    console.log('❌ Client disconnected:', clientId);
    clients.delete(clientId);

    // Remove from all rooms
    for (const [roomId, room] of rooms) {
      if (room.players.has(clientId)) {
        const playerData = room.players.get(clientId);

        // Remove from team
        const teamArray = room.teams[playerData.team];
        const teamIndex = teamArray.indexOf(clientId);
        if (teamIndex !== -1) {
          teamArray.splice(teamIndex, 1);
        }

        room.players.delete(clientId);

        // Reassign host if needed
        if (room.hostId === clientId) {
          const remainingPlayers = Array.from(room.players.keys());
          room.hostId = remainingPlayers[0] || null;
        }

        if (room.players.size === 0) {
          rooms.delete(roomId);
        } else {
          // Send room update to remaining players
          const playerList = Array.from(room.players.entries()).map(([id, data]) => ({
            id,
            name: data.name,
            team: data.team,
            slotIndex: data.slotIndex
          }));

          broadcast(roomId, {
            type: 'room_update',
            players: playerList,
            hostId: room.hostId,
            teams: {
              team1: room.teams.team1.map(id => ({
                id,
                name: room.players.get(id).name
              })),
              team2: room.teams.team2.map(id => ({
                id,
                name: room.players.get(id).name
              }))
            }
          });
        }
        break;
      }
    }
  });
});