import { Router } from 'express';
import { getChannelEpg } from '../services/epgService.js';

export const epgRouter = Router();

// Sempre 200: falta de programacao nao e erro, o player so mostra
// "Programacao indisponivel".
epgRouter.get('/channels/:id/epg', async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  res.json(await getChannelEpg(req.params.id));
});
