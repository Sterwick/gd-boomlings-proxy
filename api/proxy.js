
module.exports = async function handler(req, res) {
  const allowedMethods = ["GET", "POST", "OPTIONS"];

  // CORS
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type"
  );
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!allowedMethods.includes(req.method)) {
    return res.status(405).send("Method not allowed");
  }

  try {
    if (!req.query.url || typeof req.query.url !== "string") {
      return res.status(400).send("Missing url parameter");
    }

    const target = new URL(req.query.url);

    // Allowed destinations
    const isBoomlings =
      target.hostname === "www.boomlings.com" &&
      target.pathname.startsWith("/database/");

    const isNewgrounds =
      target.hostname === "www.newgrounds.com" &&
      target.pathname.startsWith("/audio/download/");

    if (
      target.protocol !== "https:" ||
      target.port !== "" ||
      target.username ||
      target.password ||
      (!isBoomlings && !isNewgrounds)
    ) {
      return res.status(403).send("Destination not allowed");
    }

    if (isNewgrounds && req.method !== "GET") {
      return res.status(405).send("Method not allowed");
    }

    // Forward request headers
    const headers = {
      "User-Agent": req.headers["user-agent"] || "Mozilla/5.0",
      "Accept": req.headers["accept"] || "*/*"
    };

    if (req.headers["content-type"]) {
      headers["Content-Type"] = req.headers["content-type"];
    }

    // Build upstream request
    const options = {
      method: req.method,
      headers,
      redirect: "manual"
    };

    if (req.method === "POST") {
      const chunks = [];

      for await (const chunk of req) {
        chunks.push(chunk);
      }

      options.body = Buffer.concat(chunks);
    }

    // Request upstream
    const upstream = await fetch(target.toString(), options);

    // Handle Newgrounds redirects safely
    if (
      upstream.status >= 300 &&
      upstream.status < 400 &&
      isNewgrounds
    ) {
      const location = upstream.headers.get("location");

      if (!location) {
        return res.status(upstream.status).end();
      }

      const redirectTarget = new URL(location, target);

      const allowedAudioRedirect =
        redirectTarget.protocol === "https:" &&
        (
          redirectTarget.hostname === "www.newgrounds.com" ||
          redirectTarget.hostname === "audio.ngfiles.com" ||
          redirectTarget.hostname === "uploads.ungrounded.net"
        );

      if (!allowedAudioRedirect) {
        return res.status(403).send("Audio redirect destination not allowed");
      }

      const audioResponse = await fetch(redirectTarget.toString(), {
        method: "GET",
        headers: {
          "User-Agent": headers["User-Agent"],
          "Accept": "*/*"
        },
        redirect: "follow"
      });

      res.status(audioResponse.status);

      for (const name of [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges"
      ]) {
        const value = audioResponse.headers.get(name);
        if (value) res.setHeader(name, value);
      }

      const audioBuffer = Buffer.from(
        await audioResponse.arrayBuffer()
      );

      return res.send(audioBuffer);
    }

    // Forward upstream response headers
    res.status(upstream.status);

    for (const name of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges"
    ]) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }

    // Preserve binary data (including audio)
    const responseBuffer = Buffer.from(
      await upstream.arrayBuffer()
    );

    return res.send(responseBuffer);

  } catch (error) {
    console.error("Proxy error:", error);

    return res.status(500).send(
      "Proxy error: " + (error.message || "Unknown error")
    );
  }
};

// Disable Vercel's automatic body parsing for POST forwarding
module.exports.config = {
  api: {
    bodyParser: false
  }
};
