// Live updates for phones and browsers that have the app or website open.
// GET /api/events keeps a Server-Sent Events stream open; when a note is saved,
// every open stream gets an event straight away and fetches what changed.
// It only says that something changed, never what the note says.

function createLive({ heartbeatMs = 25000 } = {}) {
  const clients = new Set();

  // A comment line now and then keeps Azure and phone networks from closing a quiet stream.
  const heartbeat = setInterval(() => {
    for (const res of clients) res.write(': ping\n\n');
  }, heartbeatMs);
  heartbeat.unref();

  function handler(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n: connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
  }

  function noteSaved(note) {
    const data = JSON.stringify({ id: note.id, receivedAt: note.receivedAt });
    for (const res of clients) res.write(`event: note\ndata: ${data}\n\n`);
  }

  function close() {
    clearInterval(heartbeat);
    for (const res of clients) res.end();
    clients.clear();
  }

  return { handler, noteSaved, close, get count() { return clients.size; } };
}

module.exports = { createLive };
