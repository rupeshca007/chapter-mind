// public/app.js
// Handles all frontend logic:
//   - File upload → POST /upload
//   - Asking questions → POST /ask
//   - Rendering messages in the chat UI

// ─────────────────────────────────────────────
// DOM REFERENCES
// ─────────────────────────────────────────────
const uploadZone    = document.getElementById('uploadZone');
const fileInput     = document.getElementById('fileInput');
const fileCard      = document.getElementById('fileCard');
const fileNameEl    = document.getElementById('fileName');
const fileMetaEl    = document.getElementById('fileMeta');
const statsSection  = document.getElementById('statsSection');
const statWords     = document.getElementById('statWords');
const statChunks    = document.getElementById('statChunks');
const statPages     = document.getElementById('statPages');
const clearBtn      = document.getElementById('clearBtn');
const emptyState    = document.getElementById('emptyState');
const messagesEl    = document.getElementById('messages');
const chips         = document.getElementById('chips');
const questionInput = document.getElementById('questionInput');
const sendBtn       = document.getElementById('sendBtn');

// ─────────────────────────────────────────────
// STATE
// ─────────────────────────────────────────────
let chatHistory = []; // Stores { role, content } pairs for multi-turn conversation
let isLoading   = false;

// ─────────────────────────────────────────────
// FILE UPLOAD — Drag & Drop + Click
// ─────────────────────────────────────────────
uploadZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  uploadZone.classList.add('over');
});

uploadZone.addEventListener('dragleave', () => {
  uploadZone.classList.remove('over');
});

uploadZone.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadZone.classList.remove('over');
  const file = e.dataTransfer.files[0];
  if (file) handleUpload(file);
});

fileInput.addEventListener('change', (e) => {
  if (e.target.files[0]) handleUpload(e.target.files[0]);
});

/**
 * Upload the selected file to the backend /upload route.
 * On success, update the UI and enable the chat.
 */
async function handleUpload(file) {
  // Validate file type on frontend too
  if (!file.name.match(/\.(txt|md)$/i)) {
    showError('Please upload a .txt or .md file.');
    return;
  }

  // Show uploading state
  sendBtn.disabled = true;
  questionInput.disabled = true;
  questionInput.placeholder = 'Processing chapter…';
  uploadZone.style.opacity = '0.5';
  uploadZone.style.pointerEvents = 'none';

  try {
    const formData = new FormData();
    formData.append('file', file);

    const res  = await fetch('/upload', { method: 'POST', body: formData });
    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Upload failed.');
    }

    // ── Success: update sidebar ──
    fileNameEl.textContent = data.fileName;
    fileMetaEl.textContent = `${(file.size / 1024).toFixed(1)} KB · just uploaded`;
    fileCard.classList.add('visible');

    statWords.textContent  = data.wordCount.toLocaleString();
    statChunks.textContent = data.chunkCount;
    statPages.textContent  = Math.ceil(data.wordCount / 250);
    statsSection.style.display = 'flex';
    statsSection.style.flexDirection = 'column';

    clearBtn.style.display = 'block';

    // ── Enable chat ──
    emptyState.style.display = 'none';
    messagesEl.style.display = 'flex';
    chips.style.display = 'flex';
    questionInput.disabled = false;
    questionInput.placeholder = 'Ask anything about this chapter…';
    sendBtn.disabled = false;
    questionInput.focus();

    // Reset chat history for new chapter
    chatHistory = [];
    messagesEl.innerHTML = '';

    // Welcome message
    addBubble('ai',
      `📚 <strong>Chapter loaded!</strong> I've indexed <strong>${data.chunkCount} chunks</strong> from <em>${data.fileName}</em>.<br><br>` +
      `Ask me anything — summaries, definitions, quiz questions, or deeper explanations.`
    );

  } catch (err) {
    showError('Upload error: ' + err.message);
  } finally {
    uploadZone.style.opacity = '';
    uploadZone.style.pointerEvents = '';
  }
}

// ─────────────────────────────────────────────
// CLEAR CHAPTER
// ─────────────────────────────────────────────
clearBtn.addEventListener('click', () => {
  chatHistory = [];
  fileInput.value = '';
  fileCard.classList.remove('visible');
  statsSection.style.display = 'none';
  clearBtn.style.display = 'none';
  chips.style.display = 'none';
  messagesEl.innerHTML = '';
  messagesEl.style.display = 'none';
  emptyState.style.display = 'flex';
  questionInput.disabled = true;
  questionInput.placeholder = 'Upload a chapter first…';
  sendBtn.disabled = true;
});

// ─────────────────────────────────────────────
// SEND QUESTION
// ─────────────────────────────────────────────
sendBtn.addEventListener('click', sendQuestion);

questionInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!sendBtn.disabled) sendQuestion();
  }
});

// Auto-resize textarea as user types
questionInput.addEventListener('input', () => {
  questionInput.style.height = 'auto';
  questionInput.style.height = Math.min(questionInput.scrollHeight, 130) + 'px';
});

async function sendQuestion() {
  const question = questionInput.value.trim();
  if (!question || isLoading) return;

  isLoading = true;
  questionInput.value = '';
  questionInput.style.height = 'auto';
  sendBtn.disabled = true;
  questionInput.disabled = true;

  // Show user's message
  addBubble('user', escapeHtml(question));

  // Show typing indicator
  const typingEl = addTyping();

  try {
    const res  = await fetch('/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, history: chatHistory })
    });

    const data = await res.json();

    typingEl.remove();

    if (!res.ok) {
      throw new Error(data.error || 'Something went wrong.');
    }

    // Add to history for next turn
    chatHistory.push({ role: 'user',      content: question     });
    chatHistory.push({ role: 'assistant', content: data.answer  });

    // Keep history from getting too long (last 10 exchanges = 20 messages)
    if (chatHistory.length > 20) {
      chatHistory = chatHistory.slice(chatHistory.length - 20);
    }

    addBubble('ai', formatMarkdown(data.answer));

  } catch (err) {
    typingEl.remove();
    addBubble('ai', `⚠️ ${escapeHtml(err.message)}`);
  }

  isLoading = false;
  sendBtn.disabled = false;
  questionInput.disabled = false;
  questionInput.focus();
}

// ─────────────────────────────────────────────
// SUGGESTION CHIPS
// ─────────────────────────────────────────────
function useChip(btn) {
  questionInput.value = btn.textContent;
  questionInput.focus();
  questionInput.dispatchEvent(new Event('input')); // trigger auto-resize
}

// ─────────────────────────────────────────────
// UI HELPERS
// ─────────────────────────────────────────────

/** Add a chat bubble to the messages area */
function addBubble(role, html) {
  const msg    = document.createElement('div');
  msg.className = `msg ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = role === 'user' ? 'U' : '✦';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.innerHTML  = html;

  msg.appendChild(avatar);
  msg.appendChild(bubble);
  messagesEl.appendChild(msg);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return msg;
}

/** Add an animated typing indicator */
function addTyping() {
  const msg    = document.createElement('div');
  msg.className = 'msg ai';

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = '✦';

  const bubble = document.createElement('div');
  bubble.className = 'bubble typing-dots';
  bubble.innerHTML  = '<span></span><span></span><span></span>';

  msg.appendChild(avatar);
  msg.appendChild(bubble);
  messagesEl.appendChild(msg);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return msg;
}

/** Show an error message in the chat */
function showError(message) {
  if (messagesEl.style.display !== 'flex') {
    alert(message);
    return;
  }
  addBubble('ai', `⚠️ ${escapeHtml(message)}`);
}

/** Escape HTML to prevent XSS in user-typed content */
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
}

/**
 * Very basic markdown → HTML formatter for AI responses.
 * Handles: **bold**, *italic*, numbered lists, newlines.
 */
function formatMarkdown(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/\n\n/g, '<br><br>')
    .replace(/\n(\d+)\.\s/g, '<br>$1. ')
    .replace(/\n/g, '<br>')
    .replace(/^<br>/, '');
}