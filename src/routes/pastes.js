const express = require('express');
const { createPaste, getPaste } = require('../controllers/pastesController');

const router = express.Router();

// POST /api/pastes — create a new paste
router.post('/', createPaste);

// GET /api/pastes/:slug — retrieve a paste by its slug
router.get('/:slug', getPaste);

module.exports = router;
