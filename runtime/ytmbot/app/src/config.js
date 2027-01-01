import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
dotenv.config({ path: join(ROOT, '.env'), quiet: true });

function number(name, fallback, min, max) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export const config = {
  token: process.env.DISCORD_TOKEN?.trim(),
  clientId: process.env.DISCORD_CLIENT_ID?.trim(),
  guildId: process.env.DISCORD_GUILD_ID?.trim(),
  allowedUsers: new Set((process.env.ALLOWED_USER_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean)),
  panelPort: number('PANEL_PORT', 7788, 1024, 65535),
  // På xhu gaming server körs allt i en container: egen ljudutgång, ingen kontrollpanel, ingen egen tunnel.
  server: process.env.XHU_SERVER === '1',
  dataDir: process.env.XHU_DATA?.trim() || join(ROOT, 'data'),
  screenSocket: process.env.XHU_SCREEN_SOCKET?.trim() || '',
  webCode: process.env.WEB_CODE?.trim() || '',
  web: process.env.XHU_SERVER === '1' || process.env.WEB_PLAYER?.trim() === '1',
  webPort: number('WEB_PORT', 7789, 1024, 65535),
  tunnelToken: process.env.CLOUDFLARE_TUNNEL_TOKEN?.trim() || '',
  publicUrl: process.env.WEB_PUBLIC_URL?.trim().replace(/\/+$/, '') || '',
  volume: number('VOLUME', 100, 0, 150),
  ytmProcess: process.env.YTM_PROCESS?.trim() || 'ytm-rs.exe',
  aloneMinutes: number('LEAVE_WHEN_ALONE_MINUTES', 5, 0, 1440),
  bridgePath: process.env.YTM_LOOPBACK_PATH?.trim() || join(ROOT, 'bin', 'ytm-process-loopback.exe'),
  ytdlpPath: process.env.YTDLP_PATH?.trim() || (process.platform === 'win32' ? join(ROOT, 'yt-dlp.exe') : 'yt-dlp'),
  ffmpegPath: process.env.FFMPEG_PATH?.trim() || 'ffmpeg',
  cookiesBrowser: process.env.YTDLP_COOKIES_BROWSER?.trim() || '',
};
