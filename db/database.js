const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

// Render Persistent Disk mount tại /data, fallback về thư mục db/ khi dev local
const DB_DIR = process.env.DB_PATH
  ? path.dirname(process.env.DB_PATH)
  : __dirname;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'olympia.db');

// Tạo thư mục nếu chưa tồn tại (cần cho Persistent Disk lần đầu)
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

let db = null;
let SQL = null;

async function initDB() {
  SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  createTables();
  saveDB();
  return db;
}

function saveDB() {
  if (db) {
    const data = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(data));
  }
}

function createTables() {
  db.run(`
    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round TEXT NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      options TEXT,
      time_limit INTEGER DEFAULT 15,
      score INTEGER DEFAULT 10,
      image_url TEXT,
      hint TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT DEFAULT 'waiting',
      current_round TEXT DEFAULT 'khoiding',
      current_question_idx INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS game_players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      school TEXT,
      score INTEGER DEFAULT 0,
      position INTEGER DEFAULT 0,
      socket_id TEXT,
      FOREIGN KEY(game_id) REFERENCES games(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS game_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL,
      question_id INTEGER NOT NULL,
      player_id INTEGER NOT NULL,
      answer TEXT,
      is_correct INTEGER DEFAULT 0,
      time_taken REAL DEFAULT 0,
      score_awarded INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

function getDB() {
  return db;
}

function query(sql, params = []) {
  try {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  } catch (e) {
    console.error('Query error:', e.message, sql);
    return [];
  }
}

function run(sql, params = []) {
  try {
    db.run(sql, params);
    saveDB();
    // get last inserted id
    const r = query('SELECT last_insert_rowid() as id');
    return { lastID: r[0] ? r[0].id : null };
  } catch (e) {
    console.error('Run error:', e.message, sql);
    return { lastID: null };
  }
}

module.exports = { initDB, getDB, query, run, saveDB };
