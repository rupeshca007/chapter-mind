// vectorStore.js
const store = [];

function addChunk(text, vector) {
  store.push({ text, vector });
}

function cosineSimilarity(a, b) {
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot  += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function topChunks(queryVector, topK = 4) {
  if (store.length === 0) return [];
  return store
    .map(item => ({
      text: item.text,
      score: cosineSimilarity(queryVector, item.vector)
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(item => item.text);
}

function clearStore() {
  store.length = 0;
}

function getChunkCount() {
  return store.length;
}

module.exports = { addChunk, topChunks, clearStore, getChunkCount };