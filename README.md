ELIS GD WEBPORT — VERCEL PROXY DEPLOYMENT
========================================

This is a Vercel-compatible replacement for the existing /api/proxy endpoint.
It keeps the same public request format:
  https://YOUR-VERCEL-DOMAIN/api/proxy?url=<URL-encoded-target>

FILES
-----
api/proxy.js   Vercel serverless function (the deployable endpoint)
proxy.js       Same function as a standalone copy for convenience
vercel.json    Function runtime settings
package.json  Node.js runtime declaration
.env.example  Optional environment-variable template

ROUTING
-------
Boomlings requests:
  1. If GD_HOME_RELAY_URL and GD_RELAY_TOKEN are configured, try the
     authenticated home relay for ordinary (non-account) API requests.
  2. If the relay is unavailable, blocked, or returns a recognized gateway
     failure, fall back to a direct Boomlings request from Vercel.
  3. Account/login/password requests never go through the home relay; they use
     the direct Vercel path.

Newgrounds audio requests continue to use the existing Vercel Newgrounds path,
including the supported redirect hosts. The existing browser URL does not need
changing if this deployment replaces the current Vercel project.

DEPLOY
------
1. Put this folder's contents at the root of the Vercel project.
2. Deploy the project. Vercel will expose api/proxy.js at /api/proxy.
3. If you are not using a home relay, no environment variables are required.
4. To enable the optional relay, configure these Vercel Project Environment
   Variables (Production, and Preview if desired):

     GD_HOME_RELAY_URL = your relay's public HTTPS URL
     GD_RELAY_TOKEN    = the same secret configured on the relay server

5. Redeploy after changing environment variables.

HOME RELAY COMPATIBILITY
------------------------
The optional relay must accept GET/POST requests with:
  ?url=<encoded https://www.boomlings.com/database/... URL>
  x-gd-relay-token: <secret>

It must only forward official Boomlings database paths and should bind locally
behind a secure HTTPS tunnel. Do not expose an unauthenticated open proxy.

IMPORTANT NOTES
---------------
- This preserves the existing Vercel endpoint contract and Newgrounds behavior.
- It does not guarantee that Boomlings will accept requests from either network.
- If the home relay is not configured, behavior is the normal direct Vercel path.
- The reference repository's getGJDailyLevel binaryVersion/chk rewriting is not
  enabled here. It changes request data and should only be added if testing
  identifies a specific compatibility issue with that endpoint.
- Route diagnostics are exposed in the X-GD-Proxy-Route response header:
    home-relay, vercel-fallback, vercel-direct, vercel-account, vercel-newgrounds
