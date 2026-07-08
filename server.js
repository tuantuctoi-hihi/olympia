const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { initDB, query, run } = require('./db/database');

const questionsRouter = require('./routes/questions');
const gamesRouter = require('./routes/games');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/questions', questionsRouter);
app.use('/api/games', gamesRouter);

// Serve main pages
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public/admin.html')));
app.get('/mc', (req, res) => res.sendFile(path.join(__dirname, 'public/mc.html')));
app.get('/player', (req, res) => res.sendFile(path.join(__dirname, 'public/player.html')));
app.get('/audience', (req, res) => res.sendFile(path.join(__dirname, 'public/audience.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

// ─── GAME STATE ────────────────────────────────────────────────────────────────
const gameRooms = {}; // gameId -> room state

const ROUNDS = ['khoiding', 'vuotcnv', 'tangtoc', 'vedich'];
const ROUND_NAMES = {
  khoiding: 'Khởi Động',
  vuotcnv: 'Vượt Chướng Ngại Vật',
  tangtoc: 'Tăng Tốc',
  vedich: 'Về Đích'
};

const ROUND_CONFIG = {
  khoiding: {
    description: 'Mỗi thí sinh trả lời 4 câu hỏi trong 15 giây',
    timeLimit: 15,
    baseScore: 10,
    answerType: 'text',
    questionCount: 4,
    hint: true
  },
  vuotcnv: {
    description: 'Nhìn hình đoán từ - Chướng ngại vật ẩn sau 4 hình',
    timeLimit: 20,
    baseScore: 20,
    answerType: 'image_guess',
    questionCount: 1,
    hint: false
  },
  tangtoc: {
    description: 'Nhiều câu hỏi nhanh, ai buzz trước được trả lời',
    timeLimit: 10,
    baseScore: 10,
    answerType: 'buzz',
    questionCount: 10,
    hint: false
  },
  vedich: {
    description: '4 thí sinh, lần lượt leo thang điểm',
    timeLimit: 30,
    baseScore: 40,
    answerType: 'mcq',
    questionCount: 4,
    hint: false
  }
};

function getRoomState(gameId) {
  if (!gameRooms[gameId]) {
    const game = query('SELECT * FROM games WHERE id = ?', [gameId]);
    if (!game.length) return null;
    const players = query('SELECT * FROM game_players WHERE game_id = ? ORDER BY position', [gameId]);
    gameRooms[gameId] = {
      game: game[0],
      players: players.map(p => ({
        id: p.id,
        name: p.player_name,
        school: p.school,
        score: p.score,
        position: p.position,
        socketId: p.socket_id
      })),
      currentRound: game[0].current_round || 'khoiding',
      currentQuestionIdx: game[0].current_question_idx || 0,
      questions: {},
      activeQuestion: null,
      timer: null,
      buzzQueue: [],
      roundState: 'idle', // idle | question | answered | finished
      khoiDongTurn: 0, // index of current player in khoiding
      khoiDongAnswered: {}, // playerId -> answered count
      vcnvRevealed: 0, // how many image hints revealed
      vcnvLetters: [], // revealed letters
      tangtocAnswered: 0,
      vedichTurn: 0,
      vedichScores: {},
      history: []
    };
    // preload questions for each round
    loadQuestions(gameId);
  }
  return gameRooms[gameId];
}

function loadQuestions(gameId) {
  const room = gameRooms[gameId];
  ROUNDS.forEach(round => {
    const qs = query('SELECT * FROM questions WHERE round = ? ORDER BY RANDOM()', [round]);
    room.questions[round] = qs;
  });
}

function broadcastState(gameId) {
  const room = gameRooms[gameId];
  if (!room) return;
  const state = buildPublicState(room);
  io.to(gameId).emit('state', state);
}

function buildPublicState(room) {
  const aq = room.activeQuestion;
  return {
    gameId: room.game.id,
    gameName: room.game.name,
    status: room.game.status,
    currentRound: room.currentRound,
    roundName: ROUND_NAMES[room.currentRound],
    roundConfig: ROUND_CONFIG[room.currentRound],
    roundState: room.roundState,
    currentQuestionIdx: room.currentQuestionIdx,
    players: room.players,
    activeQuestion: aq ? {
      id: aq.id,
      question: aq.question,
      options: aq.options,
      hint: aq.hint,
      time_limit: aq.time_limit,
      score: aq.score,
      round: aq.round,
      image_url: aq.image_url
    } : null,
    buzzQueue: room.buzzQueue,
    khoiDongTurn: room.khoiDongTurn,
    khoiDongAnswered: room.khoiDongAnswered,
    vcnvRevealed: room.vcnvRevealed,
    vcnvLetters: room.vcnvLetters,
    tangtocAnswered: room.tangtocAnswered,
    vedichTurn: room.vedichTurn,
    vedichScores: room.vedichScores,
    history: room.history.slice(-10),
    totalQuestions: room.questions[room.currentRound]?.length || 0
  };
}

// ─── SOCKET.IO ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);

  // Join a game room
  socket.on('join', ({ gameId, role, playerName, school }) => {
    const room = getRoomState(gameId);
    if (!room) {
      socket.emit('error', 'Game not found');
      return;
    }
    socket.join(gameId);
    socket.gameId = gameId;
    socket.role = role;

    if (role === 'player' && playerName) {
      // Check if player already exists
      let existing = room.players.find(p => p.name === playerName);
      if (!existing) {
        if (room.players.length >= 4) {
          socket.emit('error', 'Phòng đã đủ 4 thí sinh');
          return;
        }
        const position = room.players.length + 1;
        const result = run(
          'INSERT INTO game_players (game_id, player_name, school, position, socket_id) VALUES (?,?,?,?,?)',
          [gameId, playerName, school || '', position, socket.id]
        );
        const newPlayer = { id: result.lastID, name: playerName, school: school || '', score: 0, position, socketId: socket.id };
        room.players.push(newPlayer);
        socket.playerId = result.lastID;
        socket.playerName = playerName;
      } else {
        existing.socketId = socket.id;
        run('UPDATE game_players SET socket_id = ? WHERE id = ?', [socket.id, existing.id]);
        socket.playerId = existing.id;
        socket.playerName = playerName;
      }
    }

    socket.emit('joined', { gameId, role, playerId: socket.playerId });
    broadcastState(gameId);
  });

  // MC controls
  socket.on('mc:startGame', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    room.game.status = 'playing';
    run('UPDATE games SET status = ? WHERE id = ?', ['playing', gameId]);
    broadcastState(gameId);
    io.to(gameId).emit('notification', { type: 'info', message: 'Trò chơi bắt đầu!' });
  });

  socket.on('mc:setRound', ({ gameId, round }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    room.currentRound = round;
    room.currentQuestionIdx = 0;
    room.roundState = 'idle';
    room.activeQuestion = null;
    room.buzzQueue = [];
    run('UPDATE games SET current_round = ?, current_question_idx = 0 WHERE id = ?', [round, gameId]);
    broadcastState(gameId);
    io.to(gameId).emit('notification', { type: 'round', message: `Bắt đầu phần thi: ${ROUND_NAMES[round]}` });
  });

  socket.on('mc:nextQuestion', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    const qs = room.questions[room.currentRound];
    if (!qs || !qs.length) {
      socket.emit('error', 'Không có câu hỏi cho phần thi này');
      return;
    }
    const idx = room.currentQuestionIdx;
    if (idx >= qs.length) {
      room.roundState = 'finished';
      broadcastState(gameId);
      io.to(gameId).emit('notification', { type: 'info', message: 'Phần thi đã kết thúc!' });
      return;
    }
    room.activeQuestion = qs[idx];
    room.roundState = 'question';
    room.buzzQueue = [];
    clearTimer(room);
    startTimer(room, gameId);
    broadcastState(gameId);
  });

  socket.on('mc:revealAnswer', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room || !room.activeQuestion) return;
    clearTimer(room);
    room.roundState = 'answered';
    io.to(gameId).emit('revealAnswer', { answer: room.activeQuestion.answer });
    broadcastState(gameId);
  });

  socket.on('mc:awardScore', ({ gameId, playerId, score }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    const player = room.players.find(p => p.id == playerId);
    if (!player) return;
    player.score += score;
    run('UPDATE game_players SET score = ? WHERE id = ?', [player.score, playerId]);
    room.history.push({ type: 'score', playerName: player.name, score, total: player.score });
    broadcastState(gameId);
  });

  socket.on('mc:deductScore', ({ gameId, playerId, score }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    const player = room.players.find(p => p.id == playerId);
    if (!player) return;
    player.score = Math.max(0, player.score - score);
    run('UPDATE game_players SET score = ? WHERE id = ?', [player.score, playerId]);
    room.history.push({ type: 'deduct', playerName: player.name, score, total: player.score });
    broadcastState(gameId);
  });

  socket.on('mc:advanceQuestion', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    clearTimer(room);
    room.currentQuestionIdx++;
    room.roundState = 'idle';
    room.activeQuestion = null;
    room.buzzQueue = [];
    run('UPDATE games SET current_question_idx = ? WHERE id = ?', [room.currentQuestionIdx, gameId]);
    broadcastState(gameId);
  });

  // VCNV: reveal hint letter/image
  socket.on('mc:vcnvReveal', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    room.vcnvRevealed++;
    const aq = room.activeQuestion;
    if (aq && aq.answer) {
      // reveal letters of the answer gradually
      const ans = aq.answer.toUpperCase();
      const maxReveal = Math.min(room.vcnvRevealed, ans.length);
      room.vcnvLetters = ans.split('').map((ch, i) => i < maxReveal ? ch : '_');
    }
    broadcastState(gameId);
    io.to(gameId).emit('vcnv:hint', { revealed: room.vcnvRevealed, letters: room.vcnvLetters });
  });

  socket.on('mc:vcnvReset', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    room.vcnvRevealed = 0;
    room.vcnvLetters = [];
    broadcastState(gameId);
  });

  // Tăng Tốc: buzz
  socket.on('player:buzz', ({ gameId, playerId, playerName }) => {
    const room = getRoomState(gameId);
    if (!room || room.roundState !== 'question') return;
    if (room.buzzQueue.find(b => b.playerId == playerId)) return; // already buzzed
    room.buzzQueue.push({ playerId, playerName, time: Date.now() });
    broadcastState(gameId);
    io.to(gameId).emit('player:buzzed', { playerId, playerName });
  });

  // Player submits answer
  socket.on('player:answer', ({ gameId, playerId, answer }) => {
    const room = getRoomState(gameId);
    if (!room || !room.activeQuestion) return;
    const correct = answer.trim().toLowerCase() === room.activeQuestion.answer.trim().toLowerCase();
    const scoreAward = correct ? (room.activeQuestion.score || 10) : 0;
    if (correct) {
      const player = room.players.find(p => p.id == playerId);
      if (player) {
        player.score += scoreAward;
        run('UPDATE game_players SET score = ? WHERE id = ?', [player.score, playerId]);
        room.history.push({ type: 'answer', playerName: player.name, answer, correct, score: scoreAward });
      }
    }
    socket.emit('answer:result', { correct, scoreAward, correctAnswer: room.activeQuestion.answer });
    broadcastState(gameId);
  });

  socket.on('mc:endGame', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    clearTimer(room);
    room.game.status = 'finished';
    run('UPDATE games SET status = ? WHERE id = ?', ['finished', gameId]);
    broadcastState(gameId);
    const winner = [...room.players].sort((a, b) => b.score - a.score)[0];
    io.to(gameId).emit('gameEnd', { winner, players: room.players });
  });

  socket.on('mc:reloadQuestions', ({ gameId }) => {
    const room = getRoomState(gameId);
    if (!room) return;
    loadQuestions(gameId);
    socket.emit('notification', { type: 'success', message: 'Đã tải lại câu hỏi!' });
    broadcastState(gameId);
  });

  socket.on('disconnect', () => {
    const { gameId, playerId } = socket;
    if (gameId && playerId) {
      const room = gameRooms[gameId];
      if (room) {
        const player = room.players.find(p => p.id == playerId);
        if (player) player.socketId = null;
      }
    }
  });
});

function startTimer(room, gameId) {
  const limit = (room.activeQuestion?.time_limit || 15) * 1000;
  room.timerStart = Date.now();
  room.timerEnd = Date.now() + limit;
  room.timer = setTimeout(() => {
    if (room.roundState === 'question') {
      room.roundState = 'answered';
      io.to(gameId).emit('timerEnd', { answer: room.activeQuestion?.answer });
      broadcastState(gameId);
    }
  }, limit);
}

function clearTimer(room) {
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
}

// ─── START ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0'; // Render yêu cầu bind 0.0.0.0

initDB().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`\n🏆 Đường Lên Đỉnh Olympia Server`);
    console.log(`   Running at: http://localhost:${PORT}`);
    console.log(`   Admin:      http://localhost:${PORT}/admin`);
    console.log(`   MC:         http://localhost:${PORT}/mc`);
    console.log(`   Player:     http://localhost:${PORT}/player`);
    console.log(`   Audience:   http://localhost:${PORT}/audience\n`);
  });
});
