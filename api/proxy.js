
module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Range"
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Range, Accept-Ranges"
  );
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!["GET", "POST"].includes(req.method)) {
    return res.status(405).send("Method not allowed");
  }

  const target = req.query.url;

  if (!target || typeof target !== "string") {
    return res.status(400).send("Missing URL");
  }

  let destination;

  try {
    destination = new URL(target);
  } catch {
    return res.status(400).send("Invalid URL");
  }

  const audioHosts = [
    "audio.ngfiles.com",
    "audio-download.ngfiles.com",
    "geometrydashcontent.b-cdn.com",
    "geometrydashcontent.b-cdn.net"
  ];

  // Upgrade known Geometry Dash hosts from HTTP to HTTPS.
  if (
    destination.protocol === "http:" &&
    (
      destination.hostname === "www.boomlings.com" ||
      destination.hostname === "www.newgrounds.com" ||
      audioHosts.includes(destination.hostname)
    )
  ) {
    destination.protocol = "https:";
  }

  const isBoomlings =
    destination.hostname === "www.boomlings.com" &&
    destination.pathname.startsWith("/database/");

  const isNewgrounds =
    destination.hostname === "www.newgrounds.com" &&
    destination.pathname.startsWith("/audio/download/");

  const isDirectAudio =
    audioHosts.includes(destination.hostname) &&
    /\.mp3$/i.test(destination.pathname);

  if (
    destination.protocol !== "https:" ||
    destination.port !== "" ||
    destination.username ||
    destination.password ||
    (!isBoomlings && !isNewgrounds && !isDirectAudio)
  ) {
    return res.status(403).send("Destination not allowed");
  }

  if ((isNewgrounds || isDirectAudio) && req.method !== "GET") {
    return res.status(405).send("Method not allowed");
  }

  try {
    // Fetch audio while checking every redirect destination.
    async function fetchAudio(startUrl) {
      let current = new URL(startUrl);

      for (let i = 0; i < 6; i++) {
        const validHost =
          audioHosts.includes(current.hostname) &&
          /\.mp3$/i.test(current.pathname);

        const validNewgrounds =
          current.hostname === "www.newgrounds.com" &&
          current.pathname.startsWith("/audio/download/");

        if (
          current.protocol !== "https:" ||
          current.port !== "" ||
          current.username ||
          current.password ||
          (!validHost && !validNewgrounds)
        ) {
          throw new Error("Audio redirect destination not allowed");
        }

        const headers = {
          "User-Agent": "Mozilla/5.0"
        };

        // Forward browser audio range requests.
        if (req.headers.range) {
          headers.Range = req.headers.range;
        }

        const response = await fetch(current.href, {
          method: "GET",
          headers,
          redirect: "manual"
        });

        if (
          response.status >= 300 &&
          response.status < 400
        ) {
          const location = response.headers.get("location");

          if (!location) {
            return response;
          }

          current = new URL(location, current);

          if (current.protocol === "http:") {
            current.protocol = "https:";
          }

          continue;
        }

        return response;
      }

      throw new Error("Too many audio redirects");
    }

    // Newgrounds download page: follow its redirect to the MP3.
    if (isNewgrounds || isDirectAudio) {
      const audio = await fetchAudio(destination.href);

      const audioBuffer = Buffer.from(
        await audio.arrayBuffer()
      );

      res.setHeader(
        "Content-Type",
        audio.headers.get("content-type") ||
        "audio/mpeg"
      );

      res.setHeader(
        "Content-Length",
        audioBuffer.length
      );

      const contentRange =
        audio.headers.get("content-range");

      if (contentRange) {
        res.setHeader("Content-Range", contentRange);
      }

      const acceptRanges =
        audio.headers.get("accept-ranges");

      if (acceptRanges) {
        res.setHeader("Accept-Ranges", acceptRanges);
      }

      return res.status(audio.status).send(audioBuffer);
    }

    // Boomlings database request.
    const headers = {
      "User-Agent": ""
    };

    const contentType = req.headers["content-type"];

    if (contentType) {
      headers["Content-Type"] = contentType;
    }

    let body;

    if (req.method === "POST") {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      body = Buffer.concat(chunks);
    }

    const upstream = await fetch(destination.href, {
      method: req.method,
      headers,
      body,
      redirect: "manual"
    });

    const responseBody = Buffer.from(
      await upstream.arrayBuffer()
    );

    res.setHeader(
      "Content-Type",
      upstream.headers.get("content-type") ||
      "application/octet-stream"
    );

    return res.status(upstream.status).send(responseBody);

  } catch (error) {
    console.error("Proxy error:", error);
    return res.status(502).send(error.message || "Upstream request failed");
  }
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
