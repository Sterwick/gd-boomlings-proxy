# gd-boomlings-proxy

https://elisgdwebport.surge.sh

custom vercel proxy for bogs port, goonlings was blocking http from workers.dev

the proxy routes goonlings assets to the browser on vercel instead of the normal cloudflare workers.dev because goonlings blocked packets sent to workers.

the sound assets are still used on the default workers, which pull sound metadata from the vercel, take field 10, and decode it into a audio.ngfiles.com link which pulls the mp3
(sounds took FOREVER AHHH)

this is for the modified bog port ported to 2.2091 and bugfixed
their servers broke so i fixed it for them :D :D
