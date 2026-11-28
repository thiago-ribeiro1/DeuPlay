import { fetchShortEpg } from './xtreamClient.js';
import { logger } from '../utils/logger.js';

// Credenciais do painel por canal, so em memoria no servidor. O frontend
// pede a programacao pelo id do canal e nunca recebe usuario ou senha.
const xtreamSources = new Map();
const cache = new Map();

const CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_REFETCH_MS = 60 * 1000;

export function registerXtreamSource(channels, { baseUrl, username, password }) {
  for (const channel of channels) {
    const streamId = channel.metadata && channel.metadata.streamId;
    if (!streamId) continue;
    xtreamSources.set(channel.id, { baseUrl, username, password, streamId });
  }
}

/**
 * Devolve o programa atual e o proximo do canal, com horarios em epoch ms
 * (UTC). A conversao para o fuso do usuario fica com o navegador.
 */
export async function getChannelEpg(channelId) {
  const source = xtreamSources.get(channelId);
  if (!source) return { available: false, reason: 'no_source' };

  const now = Date.now();
  const cached = cache.get(channelId);
  let listings = cached && cached.listings;

  const stale = !cached || now - cached.fetchedAt > CACHE_TTL_MS;
  const exhausted =
    cached && !pickNowNext(listings, now).next && now - cached.fetchedAt > MIN_REFETCH_MS;

  if (stale || exhausted) {
    try {
      const raw = await fetchShortEpg(source);
      listings = normalizeListings(raw);
      cache.set(channelId, { fetchedAt: now, listings });
    } catch (err) {
      logger.warn('epg_fetch_failed', { channelId, code: err.code });
      if (!listings) return { available: false, reason: 'unreachable' };
    }
  }

  const { current, next } = pickNowNext(listings, now);
  if (!current) return { available: false, reason: 'no_listings' };
  return { available: true, now: current, next };
}

export function normalizeListings(raw) {
  return (raw || [])
    .map((item) => ({
      title: decodeTitle(item.title),
      start: toEpochMs(item.start_timestamp),
      end: toEpochMs(item.stop_timestamp),
    }))
    .filter((item) => item.title && item.start && item.end && item.end > item.start)
    .sort((a, b) => a.start - b.start);
}

export function pickNowNext(listings, now) {
  const list = listings || [];
  const current = list.find((item) => item.start <= now && now < item.end) || null;
  const next = current ? list.find((item) => item.start >= current.end) || null : null;
  return { current, next };
}

// Paineis Xtream mandam o titulo em base64; alguns mandam texto puro.
export function decodeTitle(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0) {
    const decoded = Buffer.from(text, 'base64').toString('utf8').trim();
    if (decoded && !decoded.includes('\uFFFD')) return decoded;
  }
  return text;
}

// Usa so start_timestamp/stop_timestamp: os campos "start"/"end" em texto vem
// no fuso do servidor do painel e nao dizem qual e.
function toEpochMs(seconds) {
  const value = Number.parseInt(seconds, 10);
  return Number.isNaN(value) || value <= 0 ? null : value * 1000;
}
