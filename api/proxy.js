
module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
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

  const isBoomlings =
    destination.hostname === "www.boomlings.com" &&
    destination.pathname.startsWith("/database/");

  const isNewgrounds =
    destination.hostname === "www.newgrounds.com" &&
    destination.pathname.startsWith("/audio/download/");

  if (
    destination.protocol !== "https:" ||
    destination.port !== "" ||
    destination.username ||
    destination.password ||
    (!isBoomlings && !isNewgrounds)
  ) {
    return res.status(403).send("Destination not allowed");
  }

  if (isNewgrounds && req.method !== "GET") {
    return res.status(405).send("Method not allowed");
  }

  try {
    // Preserve the original Boomlings request headers.
    const headers = isBoomlings
      ? { "User-Agent": "" }
      : { "User-Agent": "Mozilla/5.0" };

    const contentType = req.headers["content-type"];

    if (contentType && isBoomlings) {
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

    // Handle Newgrounds redirects separately.
    if (
      isNewgrounds &&
      upstream.status >= 300 &&
      upstream.status < 400
    ) {
      const location = upstream.headers.get("location");

      if (!location) {
        return res.status(upstream.status).end();
      }

      const redirected = new URL(location, destination);

      const allowedRedirect =
        redirected.protocol === "https:" &&
        [
          "www.newgrounds.com",
          "audio.ngfiles.com",
          "audio-download.ngfiles.com",
          "geometrydashcontent.b-cdn.com"
        ].includes(redirected.hostname);

      if (!allowedRedirect) {
        return res.status(403).send("Audio redirect destination not allowed");
      }

      const audio = await fetch(redirected.href, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0"
        },
        redirect: "follow"
      });

      res.setHeader(
        "Content-Type",
        audio.headers.get("content-type") || "application/octet-stream"
      );

      const audioBuffer = Buffer.from(await audio.arrayBuffer());

      return res.status(audio.status).send(audioBuffer);
    }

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
    return res.status(502).send("Upstream request failed");
  }
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
