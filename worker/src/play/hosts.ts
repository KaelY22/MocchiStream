export const STREAM_ALLOWED_HOSTS = [
  'vimeos.net',
  'vimeos.zip',
  'streamtape.com',
  'streamtape.net',
  'streamtape.xyz',
  'watchadsontape.com',
  'shavetape.cash',
  'embed69.org',
  'vidhidepro.com',
  'vidhide.*',
  'morencius.com',
  'pelispedia.is',
  'pelispedia.mov',
  'pelispedia.ink',
  'fastream.to',
  'pelisplus.vip',
  'paulinito.com',
  '9bg.net',
  'seriesflix.vip',
  'nupload.my',
  'ibra.lat',
  'monoschinos.st',
  'mp4upload.com',
  'mixdrop.*',
  'miixdrop.top',
  'mixdroop.net',
  'mxdrop.to',
  'mxdrop.top',
  'mdy48tn97.com',
  'mxcontent.net',
  'yourupload.com',
  'vidcache.net',
  'pelisplushd.bz',
  't.me',
  'telesco.pe',
  'telegram.org',
  'ep-distribution.miraculous.to',
  'miraculous.to',
];

export const SITE_ALLOWED_HOSTS = [
  'pelisplus.vip',
  'seriesflix.vip',
  'pelispedia.is',
  'pelispedia.mov',
  'pelispedia.ink',
  'monoschinos.st',
  'pelisplushd.bz',
  'miraculous.to',
  'tioanime.com',
];

export const IFRAME_HOSTS = [
  'mega.nz',
  'voe.sx',
  'hglink.to',
  'ok.ru',
  'pelispedia.is',
  'pelispedia.mov',
  'pelispedia.ink',
  'monoschinos.st',
  'fastream.to',
  'mp4upload.com',
  'streamtape.com',
  'streamtape.net',
  'streamtape.xyz',
  'yourupload.com',
  'vidcache.net',
  'vimeos.net',
  'vimeos.zip',
  'filemoon.sx',
  'filemoon.top',
  'pelisplushd.bz',
  'pelisplus.vip',
  'paulinito.com',
  '9bg.net',
];

export const FAST_PRIORITY = [
  /mixdrop\w*\.\w+|miixdrop\.top|mixdroop\.net|mxdrop\.(?:to|top)|mdy48tn97\.com/i,
  /yourupload\.com/i,
  /mp4upload\.com/i,
  /embed69\.org/i,
  /vimeos\.(?:net|zip)/i,
  /streamtape\.(?:com|net|xyz)|watchadsontape\.com|shavetape\.cash/i,
  /vidhide\w*\.\w+|morencius\.com/i,
  /paulinito\.com|9bg\.net/i,
];

export function fastRank(u: string): number {
  for (let i = 0; i < FAST_PRIORITY.length; i++) {
    if (FAST_PRIORITY[i].test(u)) return i;
  }
  return -1;
}

export function sortEmbeds(embeds: string[]): string[] {
  return embeds.slice().sort((a, b) => {
    const ra = fastRank(a);
    const rb = fastRank(b);
    if (ra === -1 && rb === -1) return 0;
    if (ra === -1) return 1;
    if (rb === -1) return -1;
    return ra - rb;
  });
}
