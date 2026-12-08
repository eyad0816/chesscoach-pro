import { ChessSiteAdapter } from './siteAdapter.js';

/**
 * Official Chess.com Public Data API integration.
 * Uses documented public endpoints (https://api.chess.com/pub/) to import
 * finished games (PGN) for coaching and post-game analysis.
 */
export class ChessComAdapter extends ChessSiteAdapter {
  get id() {
    return 'chess.com';
  }

  get name() {
    return 'Chess.com';
  }

  async fetchRecentGames(username, limit = 10) {
    const cleanUser = (username || '').trim().toLowerCase();
    if (!cleanUser) {
      throw new Error('Please enter a Chess.com username.');
    }

    const archivesRes = await fetch(
      `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`
    );

    if (archivesRes.status === 404) {
      throw new Error(`Chess.com user "${cleanUser}" not found.`);
    }
    if (!archivesRes.ok) {
      throw new Error(`Chess.com API error (${archivesRes.status})`);
    }

    const archivesData = await archivesRes.json();
    const archives = archivesData.archives || [];
    if (archives.length === 0) {
      return [];
    }

    // Fetch the most recent monthly archive
    const latestUrl = archives[archives.length - 1];
    const gamesRes = await fetch(latestUrl);
    if (!gamesRes.ok) {
      throw new Error(`Failed to fetch archive (${gamesRes.status})`);
    }

    const gamesData = await gamesRes.json();
    const rawGames = (gamesData.games || []).filter((g) => Boolean(g.pgn));

    return rawGames
      .slice(-limit)
      .reverse()
      .map((g, idx) => ({
        id: g.uuid || `${g.end_time}-${idx}`,
        white: g.white?.username || 'White',
        black: g.black?.username || 'Black',
        whiteRating: g.white?.rating,
        blackRating: g.black?.rating,
        result: formatChessComResult(g.white?.result, g.black?.result),
        timeClass: g.time_class || 'standard',
        endTime: g.end_time ? g.end_time * 1000 : Date.now(),
        pgn: g.pgn,
        url: g.url,
      }));
  }
}

function formatChessComResult(wResult, bResult) {
  if (wResult === 'win') return '1-0';
  if (bResult === 'win') return '0-1';
  if (wResult && bResult) return '½-½';
  return '*';
}
