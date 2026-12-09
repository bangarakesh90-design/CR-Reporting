import { Router } from 'express';
import axios from 'axios';
import { requireAuth } from '../middleware/auth';

const router = Router();

router.get('/models', requireAuth, async (req, res) => {
  const ollamaUrl = (req.query.ollamaUrl as string) || 'http://localhost:11434';
  try {
    const response = await axios.get(`${ollamaUrl}/api/tags`, { timeout: 5000 });
    const models: string[] = (response.data.models || []).map((m: { name: string }) => m.name);
    res.json({ models });
  } catch (err: unknown) {
    const msg = (err as { message?: string }).message || 'Unknown error';
    res.status(502).json({ error: `Could not connect to Ollama at ${ollamaUrl}: ${msg}` });
  }
});

router.post('/chat', requireAuth, async (req, res) => {
  const { ollamaUrl = 'http://localhost:11434', model, messages } = req.body as {
    ollamaUrl?: string;
    model: string;
    messages: Array<{ role: string; content: string }>;
  };

  if (!model || !Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'model and messages are required' });
    return;
  }

  let upstream: NodeJS.ReadableStream;
  try {
    const response = await axios.post(
      `${ollamaUrl}/api/chat`,
      {
        model,
        messages,
        stream: true,
        keep_alive: '30m',
        options: { num_predict: 400 },
      },
      { timeout: 300000, responseType: 'stream' },
    );
    upstream = response.data;
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number; data?: { error?: string } }; message?: string };
    const status = axiosErr.response?.status || 502;
    const message = axiosErr.response?.data?.error || axiosErr.message || 'Ollama request failed';
    res.status(status).json({ error: message });
    return;
  }

  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();

  upstream.on('data', (chunk: Buffer) => res.write(chunk));
  upstream.on('end', () => res.end());
  upstream.on('error', (err: Error) => {
    res.write(JSON.stringify({ error: err.message || 'Ollama stream failed' }) + '\n');
    res.end();
  });

  req.on('close', () => {
    if (!res.writableEnded) (upstream as unknown as { destroy: () => void }).destroy();
  });
});

export default router;
