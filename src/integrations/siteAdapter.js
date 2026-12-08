/**
 * Modular integration interface for external chess websites.
 * Designed for authorized API-based game import, post-game analysis,
 * and user-initiated FEN/PGN synchronization.
 */
export class ChessSiteAdapter {
  get id() {
    return 'base';
  }

  get name() {
    return 'Generic Chess Site';
  }

  /**
   * Fetch recent games for a given username.
   * @returns {Promise<Array<{ id: string, white: string, black: string, result: string, timeClass: string, endTime: number, pgn: string, url: string }>>}
   */
  async fetchRecentGames(_username) {
    throw new Error('fetchRecentGames() must be implemented by site adapter');
  }
}
