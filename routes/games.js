const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { query, run } = require('../db/database');

// GET all games
router.get('/', (req, res) => {
  const rows = query('SELECT * FROM games ORDER BY created_at DESC');
  res.json(rows);
});

// POST create game
router.post('/', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });
  const id = uuidv4().substring(0, 8).toUpperCase();
  run('INSERT INTO games (id, name) VALUES (?,?)', [id, name]);
  res.json({ id, name, status: 'waiting' });
});

// GET game details with players
router.get('/:id', (req, res) => {
  const game = query('SELECT * FROM games WHERE id = ?', [req.params.id]);
  if (!game.length) return res.status(404).json({ error: 'Not found' });
  const players = query('SELECT * FROM game_players WHERE game_id = ? ORDER BY position', [req.params.id]);
  res.json({ ...game[0], players });
});

// DELETE game
router.delete('/:id', (req, res) => {
  run('DELETE FROM game_answers WHERE game_id = ?', [req.params.id]);
  run('DELETE FROM game_players WHERE game_id = ?', [req.params.id]);
  run('DELETE FROM games WHERE id = ?', [req.params.id]);
  res.json({ message: 'Deleted' });
});

module.exports = router;
