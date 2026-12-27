import { type Site, type SiteItem } from '../sites';
import { decodeEntities } from '../../lib/security';

export const PelisPlusVip: Site = {
  name: 'PelisPlusVip',
  domains: ['pelisplus.vip'],
  searchPath: (q) => '/buscar/?q=' + encodeURIComponent(q),
  parse: (html) => {
    const items: SiteItem[] = [];
    const regex = /<article class="movie-card">([\s\S]*?)<\/article>/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      const card = match[1];
      const hrefMatch = card.match(/href="(\/pelicula\/[^"]+)"/);
      const titleMatch = card.match(/<h3>([\s\S]*?)<\/h3>/);
      const yearMatch = card.match(/<p class="year">(\d{4})<\/p>/);
      if (hrefMatch && titleMatch) {
        items.push({
          url: hrefMatch[1],
          title: decodeEntities(titleMatch[1].replace(/<[^>]*>/g, '').trim()),
          type: 'movie',
          year: yearMatch ? parseInt(yearMatch[1], 10) : null,
        });
      }
    }
    return items;
  },
  embeds: (html: string) => {
    const embeds: string[] = [];
    const regex = /data-initial-player="([^"]+)"/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      try {
        const data = JSON.parse(decodeEntities(match[1]));
        const urls = data.urls || (data.url ? [data.url] : []);
        embeds.push(...urls);
      } catch (e) {
        // ignore
      }
    }
    return embeds;
  }
};
