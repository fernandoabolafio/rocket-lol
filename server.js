import { createServer } from 'http'
import { Server } from 'socket.io'

const httpServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept')

  if (req.method === 'OPTIONS') {
    res.writeHead(200)
    res.end()
    return
  }

  res.writeHead(404)
  res.end('Not found')
})

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  },
  allowEIO3: true
})

// roomId -> { hostId: string | null, players: Map<playerId, {name, team, slotIndex}>, teams: {team1: [], team2: []}, state: any }
const rooms = new Map()

io.on('connection', (socket) => {
  const clientUUID = socket.handshake.query.clientUUID
  console.log('New client connected:', socket.id, 'UUID:', clientUUID)
  let currentRoom = null

  socket.on('join_room', ({ roomId, name, preferredTeam }) => {
    console.log('Client', socket.id, 'joining room:', roomId, 'as', name, 'preferred team:', preferredTeam)
    if (!roomId) return
    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        hostId: null,
        players: new Map(),
        teams: { team1: [], team2: [] },
        state: null
      })
    }
    const room = rooms.get(roomId)

    // Check if room is full (max 4 players)
    if (room.players.size >= 4) {
      socket.emit('room_full')
      return
    }

    socket.join(roomId)
    currentRoom = roomId

    // Assign team (try to honor preference, but balance if needed)
    const team1Count = room.teams.team1.length
    const team2Count = room.teams.team2.length
    let assignedTeam = preferredTeam || 'team1'

    // Force balance if teams are very uneven
    if (assignedTeam === 'team1' && team1Count > team2Count + 1) {
      assignedTeam = 'team2'
    } else if (assignedTeam === 'team2' && team2Count > team1Count + 1) {
      assignedTeam = 'team1'
    }

    const slotIndex = room.players.size

    // Add player to room
    room.players.set(socket.id, {
      name: name || `Player${room.players.size + 1}`,
      team: assignedTeam,
      slotIndex: slotIndex
    })
    room.teams[assignedTeam].push(socket.id)

    // Elect host if none
    if (!room.hostId) {
      room.hostId = socket.id
    }

    // Notify all players about room update
    const playerList = Array.from(room.players.entries()).map(([id, data]) => ({
      id,
      name: data.name,
      team: data.team,
      slotIndex: data.slotIndex
    }))

    console.log('Sending room_update to room', roomId, 'with', room.players.size, 'players')
    console.log('Host is:', room.hostId)

    io.to(roomId).emit('room_update', {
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
    })

    // Always sync existing state to new players, regardless of host status
    if (room.state) {
      socket.emit('state_sync', room.state)
    }
    
    // If this player becomes the new host and there's no state, request initial state from any player
    if (room.hostId === socket.id && !room.state && room.players.size > 1) {
      // Request initial state from the first non-host player
      const otherPlayer = Array.from(room.players.keys()).find(id => id !== socket.id)
      if (otherPlayer) {
        io.to(otherPlayer).emit('request_state')
      }
    }
  })

  socket.on('leave_room', () => {
    if (!currentRoom) return
    const room = rooms.get(currentRoom)
    if (room) {
      const playerData = room.players.get(socket.id)
      if (playerData) {
        // Remove from team
        const teamArray = room.teams[playerData.team]
        const teamIndex = teamArray.indexOf(socket.id)
        if (teamIndex !== -1) {
          teamArray.splice(teamIndex, 1)
        }
        // Remove from players
        room.players.delete(socket.id)
      }
      
      // Reassign host if needed
      if (room.hostId === socket.id) {
        const remainingPlayers = Array.from(room.players.keys())
        const newHostId = remainingPlayers[0] || null
        room.hostId = newHostId
        
        // Notify new host that they are now the host
        if (newHostId) {
          io.to(newHostId).emit('host_assigned')
        }
      }
      
      if (room.players.size === 0) {
        rooms.delete(currentRoom)
      } else {
        // Update all remaining players about the room state
        const playerList = Array.from(room.players.entries()).map(([id, data]) => ({
          id,
          name: data.name,
          team: data.team,
          slotIndex: data.slotIndex
        }))

        io.to(currentRoom).emit('room_update', {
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
        })
      }
    }
    socket.leave(currentRoom)
    currentRoom = null
  })

  // Host authoritative state broadcast
  socket.on('host_state', (payload) => {
    if (!currentRoom) return
    const room = rooms.get(currentRoom)
    if (!room || room.hostId !== socket.id) return
    room.state = payload
    socket.to(currentRoom).emit('state_sync', payload)
  })

  // Player state passthrough to others in room (only for players in the room)
  socket.on('player_state', (payload) => {
    if (!currentRoom) return
    const room = rooms.get(currentRoom)
    if (!room) return
    if (!room.players.has(socket.id)) return
    const playerData = room.players.get(socket.id)
    socket.to(currentRoom).emit('player_state', {
      playerId: socket.id,
      team: playerData.team,
      slotIndex: playerData.slotIndex,
      ...payload
    })
  })

  // Player input updates (non-authoritative) – relay to host only
  socket.on('player_input', (payload) => {
    if (!currentRoom) return
    const room = rooms.get(currentRoom)
    if (!room) return
    if (room.hostId) {
      io.to(room.hostId).emit('player_input', { playerId: socket.id, ...payload })
    }
  })

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id)
    if (!currentRoom) return
    const room = rooms.get(currentRoom)
    if (room) {
      const playerData = room.players.get(socket.id)
      if (playerData) {
        // Remove from team
        const teamArray = room.teams[playerData.team]
        const teamIndex = teamArray.indexOf(socket.id)
        if (teamIndex !== -1) {
          teamArray.splice(teamIndex, 1)
        }
        // Remove from players
        room.players.delete(socket.id)
      }
      
      // Reassign host if needed
      if (room.hostId === socket.id) {
        const remainingPlayers = Array.from(room.players.keys())
        const newHostId = remainingPlayers[0] || null
        room.hostId = newHostId
        
        // Notify new host that they are now the host
        if (newHostId) {
          io.to(newHostId).emit('host_assigned')
        }
      }
      
      if (room.players.size === 0) {
        rooms.delete(currentRoom)
      } else {
        // Update all remaining players about the room state
        const playerList = Array.from(room.players.entries()).map(([id, data]) => ({
          id,
          name: data.name,
          team: data.team,
          slotIndex: data.slotIndex
        }))

        io.to(currentRoom).emit('room_update', {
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
        })
      }
    }
  })
})

const PORT = process.env.PORT || 5174
httpServer.listen(PORT, () => {
  console.log(`Socket.IO server listening on :${PORT}`)
})


