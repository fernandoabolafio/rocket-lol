import { io } from 'socket.io-client';

console.log('🚀 Starting Socket.IO Test Client...');

const client1 = io('http://localhost:5174', {
  transports: ['polling', 'websocket'],
  forceNew: true
});

const client2 = io('http://localhost:5174', {
  transports: ['polling', 'websocket'],
  forceNew: true
});

client1.on('connect', () => {
  console.log('✅ CLIENT 1 CONNECTED:', client1.id);
  client1.emit('join_room', { roomId: 'test', name: 'TestPlayer1', preferredTeam: 'team1' });
});

client2.on('connect', () => {
  console.log('✅ CLIENT 2 CONNECTED:', client2.id);
  client2.emit('join_room', { roomId: 'test', name: 'TestPlayer2', preferredTeam: 'team2' });
});

client1.on('disconnect', () => {
  console.log('❌ CLIENT 1 DISCONNECTED');
});

client2.on('disconnect', () => {
  console.log('❌ CLIENT 2 DISCONNECTED');
});

client1.on('room_update', (data) => {
  console.log('🎮 CLIENT 1 ROOM UPDATE:', data.players.length, 'players');
});

client2.on('room_update', (data) => {
  console.log('🎮 CLIENT 2 ROOM UPDATE:', data.players.length, 'players');
});

client1.on('connect_error', (error) => {
  console.log('💥 CLIENT 1 ERROR:', error);
});

client2.on('connect_error', (error) => {
  console.log('💥 CLIENT 2 ERROR:', error);
});

setTimeout(() => {
  console.log('🔍 FINAL STATE:');
  console.log('Client 1 connected:', client1.connected);
  console.log('Client 2 connected:', client2.connected);
  process.exit(0);
}, 5000);