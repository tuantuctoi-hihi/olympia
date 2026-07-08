const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const { query, run } = require('../db/database');

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, '../uploads')),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

// GET all questions (with optional round filter)
router.get('/', (req, res) => {
  const { round } = req.query;
  let rows;
  if (round) {
    rows = query('SELECT * FROM questions WHERE round = ? ORDER BY id', [round]);
  } else {
    rows = query('SELECT * FROM questions ORDER BY round, id');
  }
  res.json(rows);
});

// GET single question
router.get('/:id', (req, res) => {
  const rows = query('SELECT * FROM questions WHERE id = ?', [req.params.id]);
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// POST create question
router.post('/', (req, res) => {
  const { round, question, answer, options, time_limit, score, image_url, hint } = req.body;
  if (!round || !question || !answer) {
    return res.status(400).json({ error: 'round, question and answer are required' });
  }
  const result = run(
    'INSERT INTO questions (round, question, answer, options, time_limit, score, image_url, hint) VALUES (?,?,?,?,?,?,?,?)',
    [round, question, answer, options || null, time_limit || 15, score || 10, image_url || null, hint || null]
  );
  res.json({ id: result.lastID, message: 'Created' });
});

// PUT update question
router.put('/:id', (req, res) => {
  const { round, question, answer, options, time_limit, score, image_url, hint } = req.body;
  run(
    'UPDATE questions SET round=?, question=?, answer=?, options=?, time_limit=?, score=?, image_url=?, hint=? WHERE id=?',
    [round, question, answer, options || null, time_limit || 15, score || 10, image_url || null, hint || null, req.params.id]
  );
  res.json({ message: 'Updated' });
});

// DELETE question
router.delete('/:id', (req, res) => {
  run('DELETE FROM questions WHERE id = ?', [req.params.id]);
  res.json({ message: 'Deleted' });
});

// POST import from Excel
router.post('/import/excel', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  try {
    const wb = XLSX.readFile(req.file.path);
    let imported = 0;
    let errors = [];

    wb.SheetNames.forEach(sheetName => {
      const ws = wb.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(ws, { defval: '' });

      // Map sheet name to round
      const roundMap = {
        'Khoi dong': 'khoiding',
        'Khởi động': 'khoiding',
        'khoiding': 'khoiding',
        'Vuot chướng ngại vật': 'vuotcnv',
        'VCNV': 'vuotcnv',
        'vuotcnv': 'vuotcnv',
        'Tang toc': 'tangtoc',
        'Tăng tốc': 'tangtoc',
        'tangtoc': 'tangtoc',
        'Ve dich': 'vedich',
        'Về đích': 'vedich',
        'vedich': 'vedich'
      };
      const round = roundMap[sheetName] || sheetName.toLowerCase().replace(/\s/g, '');

      data.forEach((row, idx) => {
        const question = row['question'] || row['câu hỏi'] || row['cau hoi'] || row['Question'];
        const answer = row['answer'] || row['đáp án'] || row['dap an'] || row['Answer'];
        const options = row['options'] || row['lựa chọn'] || row['lua chon'] || '';
        const time_limit = parseInt(row['time_limit'] || row['thời gian'] || 15);
        const score = parseInt(row['score'] || row['điểm'] || row['diem'] || 10);
        const hint = row['hint'] || row['gợi ý'] || row['goi y'] || '';

        if (!question || !answer) {
          errors.push(`Sheet "${sheetName}" row ${idx + 2}: missing question or answer`);
          return;
        }

        run(
          'INSERT INTO questions (round, question, answer, options, time_limit, score, hint) VALUES (?,?,?,?,?,?,?)',
          [round, String(question), String(answer), String(options), time_limit, score, String(hint)]
        );
        imported++;
      });
    });

    res.json({ imported, errors });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
