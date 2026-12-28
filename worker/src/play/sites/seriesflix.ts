import { type Site, type SiteItem, type EpisodeLink } from '../sites';
import { decodeEntities } from '../../lib/security';

export const SeriesFlix: Site = {
  name: 'SeriesFlix',
  domains: ['seriesflix.vip'],
  searchPath: (q) => `/buscar/?q=${encodeURIComponent(q)}`,
  parse: (html) => {
    const items: SiteItem[] = [];
    const regex = /<div class="movie-item">([\s\S]*?)<\/div>/gi;
    let match;
    while ((match = regex.exec(html)) !== null) {
      const block = match[1];
      const linkMatch = block.match(/href="([^"]*\/serie\/[^"]*|[^"]*\/pelicula\/[^"]*)"/);
      const titleMatch = block.match(/<div class="item-detail"><p>([\s\S]*?)<\/p><\/div>/);
      if (linkMatch && titleMatch) {
        items.push({
          url: linkMatch[1],
          title: decodeEntities(titleMatch[1].trim()),
          type: linkMatch[1].includes('/serie/') ? 'tv' : 'movie',
          year: null, // Year is not reliable in this dump
        });
      }
    }
    return items;
  },
  embeds: async (html: string, _pageUrl: string) => {
    const embeds: string[] = [];
    // Standard embed extraction for seriesflix, need to check if it's in the page
    for (const m of html.matchAll(/(?:src|data-src)=["'](https?:\/\/[^"']+)["']/gi)) {
      if (!embeds.includes(m[1])) embeds.push(m[1]);
    }
    return embeds;
  },
  episodeLinks: (html: string, baseUrl: string) => {
    const links: EpisodeLink[] = [];
    // Need to verify this pattern. Based on standard SeriesFlix structure:
    const re = /href="([^"]*\/ver\/[^"]*?)"/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const u = new URL(m[1], baseUrl).href;
      // Extract season/episode from URL, e.g., .../ver/serie-s1e1 or .../ver/serie-1x01
      const epMatch = u.match(/s(\d+)e(\d+)|(\d+)x(\d+)/i);
      if (epMatch) {
        links.push({
          url: u,
          season: parseInt(epMatch[1] || epMatch[3], 10),
          episode: parseInt(epMatch[2] || epMatch[4], 10),
        });
      }
    }
    return links;
  },
  hasEpisodes: true,
};
