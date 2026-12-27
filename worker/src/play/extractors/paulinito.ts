import { type StreamResult } from '../util';
import { fetchFollowPage } from '../util';
import { STREAM_ALLOWED_HOSTS } from '../hosts';

const FETCH_TIMEOUT = 12000;

export async function extractPaulinito(url: string): Promise<StreamResult | null> {
  const page = await fetchFollowPage(url, { 
    allowed: STREAM_ALLOWED_HOSTS, 
    timeout: FETCH_TIMEOUT, 
    headers: { Referer: 'https://pelisplus.vip/' } 
  });
  const m = page.text.match(/["']file["']\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
  if (!m) return null;
  const hlsUrl = new URL(m[1], url).href;
  return { type: 'hls', url: hlsUrl, referer: 'https://paulinito.com/' };
}
