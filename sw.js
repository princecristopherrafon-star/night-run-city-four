
const CACHE_NAME = "cs-fire-v2";

const CORE_FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./js/main.js",
  "./js/models/Player.js",
  "./js/models/Enemy.js",
  "./js/models/Weapon.js",
  "./js/models/Score.js",
  "./js/dao/SaveDAO.js",
  "./js/views/GameView.js",
  "./js/controllers/GameController.js"
];

// Install and cache available files individually.
self.addEventListener("install", event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      const results = await Promise.allSettled(
        CORE_FILES.map(async file => {
          const response = await fetch(file, {
            cache: "reload"
          });

          if (!response.ok) {
            throw new Error(
              `Failed to cache ${file}: ${response.status}`
            );
          }

          await cache.put(file, response);
        })
      );

      results.forEach((result, index) => {
        if (result.status === "rejected") {
          console.warn(
            "CS FIRE cache skipped:",
            CORE_FILES[index],
            result.reason
          );
        }
      });

      await self.skipWaiting();
    })()
  );
});

// Remove old CS FIRE caches and activate the new worker.
self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key => key.startsWith("cs-fire-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      );

      await self.clients.claim();
    })()
  );
});

// Handle same-origin GET requests.
self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Leave external requests, including the Three.js CDN,
  // to the browser's normal network handling.
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // Navigation: try network first, then cached page.
      if (request.mode === "navigate") {
        try {
          const response = await fetch(request);

          if (response.ok) {
            await cache.put("./index.html", response.clone());
          }

          return response;
        } catch (error) {
          const cachedPage = await cache.match("./index.html");

          if (cachedPage) return cachedPage;

          return new Response(
            "CS FIRE is offline. Please reconnect and try again.",
            {
              status: 503,
              headers: {
                "Content-Type": "text/plain; charset=utf-8"
              }
            }
          );
        }
      }

      // Static resources: use cache first.
      const cachedResponse = await cache.match(request);

      if (cachedResponse) {
        // Update the cache in the background.
        event.waitUntil(
          fetch(request)
            .then(response => {
              if (response.ok) {
                return cache.put(request, response.clone());
              }
            })
            .catch(() => {})
        );

        return cachedResponse;
      }

      // Resource not cached: try the network.
      try {
        const response = await fetch(request);

        if (response.ok) {
          await cache.put(request, response.clone());
        }

        return response;
      } catch (error) {
        return new Response(
          "Resource unavailable offline.",
          {
            status: 503,
            headers: {
              "Content-Type": "text/plain; charset=utf-8"
            }
          }
        );
      }
    })()
  );
});
  
