const http = require("http");
const https = require("https");
const { URL } = require("url");

const targetBase = process.env.TARGET_URL;
if (!targetBase) {
  console.error("TARGET_URL is required (e.g. http://localhost:8000)");
  process.exit(1);
}

const maxConcurrent = Number.parseInt(process.env.MAX_CONCURRENT || "1", 10);
if (!Number.isFinite(maxConcurrent) || maxConcurrent < 1) {
  console.error("MAX_CONCURRENT must be a positive integer");
  process.exit(1);
}

const port = Number.parseInt(process.env.PORT || "3000", 10);
const targetUrl = new URL(targetBase);
const agent = targetUrl.protocol === "https:" ? https : http;

const queue = [];
let inFlight = 0;

function dequeue() {
  while (inFlight < maxConcurrent && queue.length > 0) {
    const entry = queue.shift();
    if (entry.aborted) {
      continue;
    }
    inFlight += 1;
    handleProxy(entry.req, entry.res)
      .catch((error) => {
        if (!entry.res.headersSent) {
          entry.res.statusCode = 502;
          entry.res.setHeader("content-type", "application/json");
          entry.res.end(
            JSON.stringify({ error: "Bad gateway", detail: String(error) })
          );
        }
      })
      .finally(() => {
        inFlight -= 1;
        dequeue();
      });
  }
}

function enqueue(req, res) {
  const entry = { req, res, aborted: false };
  req.pause();
  req.on("aborted", () => {
    entry.aborted = true;
  });
  req.on("close", () => {
    if (req.aborted) {
      entry.aborted = true;
    }
  });
  queue.push(entry);
  dequeue();
}

function buildTargetUrl(req) {
  const path = req.url || "/";
  return new URL(path, targetUrl);
}

function filterHeaders(headers) {
  const filtered = { ...headers };
  delete filtered.host;
  return filtered;
}

function handleProxy(req, res) {
  return new Promise((resolve, reject) => {
    const url = buildTargetUrl(req);

    const options = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: req.method,
      headers: filterHeaders(req.headers),
    };

    const proxyReq = agent.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
      proxyRes.on("end", resolve);
    });

    proxyReq.on("error", reject);
    res.on("close", () => {
      proxyReq.destroy();
    });

    req.resume();
    req.pipe(proxyReq);
  });
}

const server = http.createServer((req, res) => {
  const startedAt = Date.now();
  console.log(`-> ${req.method} ${req.url}`);
  res.once("finish", () => {
    const durationMs = Date.now() - startedAt;
    console.log(`<- ${req.method} ${req.url} ${res.statusCode} ${durationMs}ms`);
  });
  if (req.url === "/health") {
    res.statusCode = 200;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ status: "ok", inFlight, queued: queue.length }));
    return;
  }

  enqueue(req, res);
});

server.listen(port, () => {
  console.log(
    `API proxy queue listening on :${port} -> ${targetUrl.origin} (max ${maxConcurrent})`
  );
});
