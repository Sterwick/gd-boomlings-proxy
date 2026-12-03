
module.exports = async function handler(req, res) {
  const origin = req.headers.origin || "*";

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

  // Only permit the official Geometry Dash API.
  const target = new URL(req.query.url);

};

module.exports.config = {
  api: {
    bodyParser: false,
  },
};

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
  try {
    const headers = {
      "User-Agent": "",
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
      "text/plain; charset=utf-8"
    );

    return res.status(upstream.status).send(responseBody);

  } catch (error) {
    console.error(error);
    return res.status(502).send("Upstream request failed");
  }
}
