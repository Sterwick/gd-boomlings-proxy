
'use strict';

// Vercel-compatible port of the project's proxy plus optional home-relay-first
// routing. Existing endpoint remains: /api/proxy?url=<encoded target>.
//
// Environment variables (optional):
//   GD_HOME_RELAY_URL=https://your-owned-tunnel.example/
//   GD_RELAY_TOKEN=<same secret configured on home-relay/server.js>

const MAX_BODY_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 20000;

const AUDIO_REDIRECT_HOSTS = new Set([
  'www.newgrounds.com',
  'audio.ngfiles.com',
  'audio-download.ngfiles.com',
  'geometrydashcontent.b-cdn.com',
  'geometrydashcontent.b-cdn.net'
]);

function setBaseHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'X-GD-Proxy-Route');
  res.setHeader('Cache-Control', 'no-store');
}

function sendText(res, status, message, route) {
  if (route) res.setHeader('X-GD-Proxy-Route', route);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.status(status).send(message);
}

function parseTarget(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;

  let destination;

  try {
    destination = new URL(raw);
  } catch {
    return null;
  }

  // Older GD clients may specify HTTP for the official Boomlings API.
  if (
    destination.protocol === 'http:' &&
    destination.hostname.toLowerCase() === 'www.boomlings.com' &&
    !destination.port &&
    destination.pathname.toLowerCase().startsWith('/database/')
  ) {
    destination.protocol = 'https:';
  }

  const host = destination.hostname.toLowerCase();
  const path = destination.pathname.toLowerCase();

  const isBoomlings =
    host === 'www.boomlings.com' &&
    path.startsWith('/database/');

  const isNewgrounds =
    host === 'www.newgrounds.com' &&
    path.startsWith('/audio/download/');

  // NEW: Allow direct NGFiles MP3 requests.
  const isAudio =
    (
      host === 'audio.ngfiles.com' ||
      host === 'audio-download.ngfiles.com'
    ) &&
    path.endsWith('.mp3');

  if (
    destination.protocol !== 'https:' ||
    destination.port !== '' ||
    destination.username ||
    destination.password ||
    (!isBoomlings && !isNewgrounds && !isAudio)
  ) {
    return null;
  }

  return {
    destination,
    isBoomlings,
    isNewgrounds,
    isAudio
  };
}

async function readRequestBody(req) {
  if (req.method !== 'POST') return Buffer.alloc(0);

  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk);

    size += part.length;

    if (size > MAX_BODY_BYTES) {
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }

    chunks.push(part);
  }

  return Buffer.concat(chunks);
}

function isSensitiveAccountRequest(destination, body) {
  const path = destination.pathname.toLowerCase();

  if (/account|login|register|password/i.test(path)) {
    return true;
  }

  const text = body.toString('utf8');

  return /(^|&)(gjp2?|password|email)=/i.test(text);
}

function getHomeRelayUrl(target) {
  const configured = process.env.GD_HOME_RELAY_URL;
  const token = process.env.GD_RELAY_TOKEN;

  if (!configured || !token) return null;

  try {
    const relay = new URL(configured);

    if (
      relay.protocol !== 'https:' ||
      relay.username ||
      relay.password ||
      relay.hash
    ) {
      return null;
    }

    relay.searchParams.set('url', target.href);

    return relay;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url, options) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
}

async function isRelayFailure(response) {
  if ([401, 403, 429, 502, 503, 504].includes(response.status)) {
    return true;
  }

  const type = (
    response.headers.get('content-type') || ''
  ).toLowerCase();

  if (!type.includes('text/html')) return false;

  const preview = (
    await response.clone().text()
  ).slice(0, 3000);

  return /cloudflare|cf-error|error\s*1027|sorry, you have been blocked|access denied/i.test(preview);
}

async function sendFetchResponse(res, response, route) {
  res.setHeader('X-GD-Proxy-Route', route);

  res.setHeader(
    'Content-Type',
    response.headers.get('content-type') ||
    'application/octet-stream'
  );

  const bytes = Buffer.from(
    await response.arrayBuffer()
  );

  return res.status(response.status).send(bytes);
}

async function fetchBoomlings(destination, method, body, contentType) {
  const headers = {
    'User-Agent': '',
    'Accept': '*/*'
  };

  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  return fetchWithTimeout(destination.href, {
    method,
    headers,
    body: method === 'POST' ? body : undefined,
    redirect: 'manual'
  });
}

async function fetchNewgrounds(destination) {
  const upstream = await fetchWithTimeout(destination.href, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0'
    },
    redirect: 'manual'
  });

  if (
    upstream.status < 300 ||
    upstream.status >= 400
  ) {
    return upstream;
  }

  const location = upstream.headers.get('location');

  if (!location) return upstream;

  const redirected = new URL(location, destination);

  if (
    redirected.protocol !== 'https:' ||
    !AUDIO_REDIRECT_HOSTS.has(
      redirected.hostname.toLowerCase()
    )
  ) {
    const error = new Error(
      'Audio redirect destination not allowed'
    );

    error.statusCode = 403;
    throw error;
  }

  return fetchWithTimeout(redirected.href, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0'
    },
    redirect: 'follow'
  });
}

module.exports = async function handler(req, res) {
  setBaseHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (!['GET', 'POST'].includes(req.method)) {
    return sendText(res, 405, 'Method not allowed');
  }

  const parsed = parseTarget(
    req.query && req.query.url
  );

  if (!parsed) {
    return sendText(
      res,
      400,
      'Missing, invalid, or disallowed URL'
    );
  }

  const {
    destination,
    isBoomlings,
    isNewgrounds,
    isAudio
  } = parsed;

  if (
    (isNewgrounds || isAudio) &&
    req.method !== 'GET'
  ) {
    return sendText(res, 405, 'Method not allowed');
  }

  let body;

  try {
    body = await readRequestBody(req);
  } catch (error) {
    return sendText(
      res,
      error.statusCode || 400,
      error.statusCode === 413
        ? error.message
        : 'Could not read request body'
    );
  }

  const contentType =
    req.headers['content-type'] ||
    (
      isBoomlings
        ? 'application/x-www-form-urlencoded'
        : undefined
    );

  try {
    if (isBoomlings) {
      const sensitive = isSensitiveAccountRequest(
        destination,
        body
      );

      const relayUrl = sensitive
        ? null
        : getHomeRelayUrl(destination);

      // Non-account API traffic tries the optional
      // user-controlled relay first.
      if (relayUrl) {
        try {
          const relayResponse = await fetchWithTimeout(
            relayUrl.href,
            {
              method: req.method,
              headers: {
                'Accept': '*/*',
                'x-gd-relay-token':
                  process.env.GD_RELAY_TOKEN,
                ...(contentType
                  ? { 'Content-Type': contentType }
                  : {})
              },
              body: req.method === 'POST'
                ? body
                : undefined,
              redirect: 'manual'
            }
          );

          if (!(await isRelayFailure(relayResponse))) {
            return sendFetchResponse(
              res,
              relayResponse,
              'home-relay'
            );
          }
        } catch (relayError) {
          console.warn(
            'Home relay unavailable; using direct Boomlings fallback:',
            relayError.message
          );
        }
      }

      const direct = await fetchBoomlings(
        destination,
        req.method,
        body,
        contentType
      );

      return sendFetchResponse(
        res,
        direct,
        sensitive
          ? 'vercel-account'
          : (relayUrl
            ? 'vercel-fallback'
            : 'vercel-direct')
      );
    }

    // Newgrounds audio redirects and direct NGFiles MP3 requests.
    const audio = isNewgrounds
      ? await fetchNewgrounds(destination)
      : await fetchWithTimeout(destination.href, {
          method: 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0',
            'Accept': '*/*'
          },
          redirect: 'follow'
        });

    return sendFetchResponse(
      res,
      audio,
      isAudio
        ? 'vercel-ngfiles-audio'
        : 'vercel-newgrounds'
    );

  } catch (error) {
    console.error('Proxy error:', error);

    return sendText(
      res,
      error.statusCode || 502,
      error.statusCode
        ? error.message
        : 'Upstream request failed'
    );
  }
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
