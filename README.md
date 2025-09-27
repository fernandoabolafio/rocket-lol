# Rocket LOL 🚗⚽

A multiplayer 3D Rocket League-inspired football game built with Three.js and Socket.io.

## Features

- **Multiplayer**: Up to 4 players in real-time
- **Team-based**: Red vs Blue teams
- **3D Physics**: Car movement, ball physics, and collisions
- **Room System**: Join custom rooms for private matches

## Controls

- **WASD**: Move car
- **Mouse**: Boost
- **Space**: Jump

## Quick Start

```bash
# Install dependencies
npm install

# Start development server (client + server)
npm run dev:all

# Or run separately:
npm run dev      # Client (Vite)
npm run server   # WebSocket server
```

Open `http://localhost:5173` to play!

## Tech Stack

- **Frontend**: TypeScript, Three.js, Vite
- **Backend**: Node.js, Socket.io
- **Real-time**: WebSocket communication with host-authoritative networking