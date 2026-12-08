/**
 * Official Lichess Open Challenge API.
 * Creates an instant public invite link (no OAuth required) that you can
 * send to any friend to play on Lichess.org.
 */
export async function createLichessInvite({ clockLimit = 600, clockIncrement = 5, rated = false } = {}) {
  const body = new URLSearchParams();
  body.set('clock.limit', String(clockLimit));
  body.set('clock.increment', String(clockIncrement));
  body.set('rated', rated ? 'true' : 'false');
  body.set('variant', 'standard');

  const res = await fetch('https://lichess.org/api/challenge/open', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error(`Lichess API error (${res.status})`);
  }

  const data = await res.json();
  return {
    id: data.challenge?.id || data.id,
    url: data.challenge?.url || data.url,
    urlWhite: data.urlWhite,
    urlBlack: data.urlBlack,
  };
}
