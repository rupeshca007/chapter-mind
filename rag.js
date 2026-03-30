// rag.js
// Handles two things:
//   1. Indexing — split chapter into chunks, embed each chunk, store them
//   2. Retrieval — embed the question, find the most relevant chunks

const voyageai = require('voyageai');
const { addChunk, topChunks, clearStore } = require('./vectorStore');

// Initialize Voyage AI client using key from .env
const vo = new voyageai.VoyageAIClient({ apiKey: process.env.VOYAGE_API_KEY });

/**
 * Split text into overlapping chunks of ~200 words.
 * Overlap means the last 20 words of one chunk appear at the start
 * of the next — this prevents losing context at chunk boundaries.
 *
 * @param {string} text - Full chapter text
 * @param {number} chunkSize - Words per chunk
 * @param {number} overlap - Words to overlap between chunks
 * @returns {string[]} - Array of text chunks
 */
function chunkText(text, chunkSize = 200, overlap = 20) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  let i = 0;
  while (i < words.length) {
    const chunk = words.slice(i, i + chunkSize).join(' ');
    if (chunk.trim().length > 0) chunks.push(chunk);
    i += chunkSize - overlap;
  }
  return chunks;
}

/**
 * Get embedding vector for a single piece of text (used for questions).
 * input_type "query" is optimized for search queries.
 */
async function embedQuery(text) {
  const result = await vo.embed({
    input: [text],
    model: 'voyage-3',
    inputType: 'query'
  });
  return result.data[0].embedding;
}

/**
 * Get embedding vectors for multiple chunks of text (used for documents).
 * input_type "document" is optimized for passages being indexed.
 * Batches requests to avoid rate limits (max 8 per batch).
 */
async function embedDocuments(texts) {
  const embeddings = [];
  const batchSize = 8;
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const result = await vo.embed({
      input: batch,
      model: 'voyage-3',
      inputType: 'document'
    });
    result.data.forEach(item => embeddings.push(item.embedding));
    // Small delay to respect rate limits
    if (i + batchSize < texts.length) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  return embeddings;
}

/**
 * INDEX: Called once when a user uploads a chapter.
 * - Clears old data
 * - Splits chapter into chunks
 * - Embeds all chunks
 * - Stores chunks + vectors in vectorStore
 *
 * @param {string} text - Full text of the uploaded chapter
 * @returns {number} - Number of chunks created
 */
async function indexChapter(text) {
  clearStore();
  const chunks = chunkText(text);
  if (chunks.length === 0) throw new Error('No text content found in file.');

  console.log(`Chunking complete: ${chunks.length} chunks. Embedding now...`);
  const vectors = await embedDocuments(chunks);

  chunks.forEach((chunk, i) => addChunk(chunk, vectors[i]));
  console.log(`Indexing complete: ${chunks.length} chunks stored.`);
  return chunks.length;
}

/**
 * RETRIEVE: Called every time a user asks a question.
 * - Embeds the question
 * - Finds the top 4 most relevant chunks from the store
 *
 * @param {string} question - The user's question
 * @returns {string[]} - Array of relevant text chunks
 */
async function retrieveContext(question) {
  const queryVector = await embedQuery(question);
  return topChunks(queryVector, 4);
}

module.exports = { indexChapter, retrieveContext };