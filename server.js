// server.js
// Express backend — handles file uploads and question answering.

require('dotenv').config(); // Load .env variables first

const express    = require('express');
const multer     = require('multer');
const cors       = require('cors');
const Anthropic  = require('@anthropic-ai/sdk');
const { indexChapter, retrieveContext } = require('./rag');

const app    = express();
const upload = multer({
  storage: multer.memoryStorage(), // keep file in memory, not disk
  limits: { fileSize: 5 * 1024 * 1024 } // max 5MB
});
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

app.use(cors());
app.use(express.json());
app.use(express.static('public')); // serve frontend files from /public

// ─────────────────────────────────────────────
// ROUTE 1: POST /upload
// Receives a .txt file, chunks it, embeds it, stores it.
// ─────────────────────────────────────────────
app.post('/upload', upload.single('file'), async (req, res) => {
  try {
    // Validate file exists
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    // Validate file type
    const originalName = req.file.originalname.toLowerCase();
    if (!originalName.endsWith('.txt') && !originalName.endsWith('.md')) {
      return res.status(400).json({ error: 'Only .txt or .md files are allowed.' });
    }

    // Convert buffer to string
    const text = req.file.buffer.toString('utf-8').trim();

    if (text.length < 50) {
      return res.status(400).json({ error: 'File is too short or empty.' });
    }

    // Index the chapter (chunk → embed → store)
    const chunkCount = await indexChapter(text);

    res.json({
      success: true,
      chunkCount,
      wordCount: text.split(/\s+/).filter(Boolean).length,
      fileName: req.file.originalname
    });

  } catch (err) {
    console.error('Upload error:', err.message);
    res.status(500).json({ error: 'Failed to process file: ' + err.message });
  }
});

// ─────────────────────────────────────────────
// ROUTE 2: POST /ask
// Receives a question + chat history.
// Retrieves relevant chunks, sends to Claude, returns answer.
// ─────────────────────────────────────────────
app.post('/ask', async (req, res) => {
  try {
    const { question, history } = req.body;

    // Validate question
    if (!question || question.trim().length === 0) {
      return res.status(400).json({ error: 'Question cannot be empty.' });
    }

    // Retrieve the most relevant chunks for this question
    const relevantChunks = await retrieveContext(question);

    if (relevantChunks.length === 0) {
      return res.status(400).json({ error: 'No chapter uploaded yet. Please upload a chapter first.' });
    }

    // Build the context string from retrieved chunks
    const context = relevantChunks
      .map((chunk, i) => `[Excerpt ${i + 1}]\n${chunk}`)
      .join('\n\n');

    // System prompt — tells Claude its role and gives it the context
    const systemPrompt = `You are a helpful study assistant. A student has uploaded a textbook chapter and is asking questions about it.

Answer questions using ONLY the excerpts provided below. Do not use outside knowledge.
If the answer cannot be found in the excerpts, say: "I couldn't find information about that in this chapter."

Be clear, educational, and concise. Use simple language. If listing multiple points, number them.

--- CHAPTER EXCERPTS ---
${context}
--- END OF EXCERPTS ---`;

    // Build messages array — include previous conversation history
    const messages = [
      ...(history || []),
      { role: 'user', content: question }
    ];

    // Call Claude API
    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      system: systemPrompt,
      messages
    });

    const answer = response.content[0].text;
    res.json({ answer });

  } catch (err) {
    console.error('Ask error:', err.message);
    res.status(500).json({ error: 'Failed to get answer: ' + err.message });
  }
});

// ─────────────────────────────────────────────
// ROUTE 3: GET /health
// Simple check to confirm server is running.
// ─────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n✅ Server running at http://localhost:${PORT}`);
  console.log(`   Upload a chapter, then ask questions!\n`);
});