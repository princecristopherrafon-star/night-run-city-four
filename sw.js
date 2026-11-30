
const CACHE_NAME = "cs-fire-v8";

const CORE_FILES = [
  "./",
  "./index.html",
  "./manifest.webmanifest",

  "./icon-192.png",
  "./icon-512.png",
  "./icon.svg",

  "./css/style.css",

  // MAIN GAME
  "./js/main.js",
  "./js/CollisionOptimizer.js",

  // PLAYER MODELS
  "./js/models/Player.js",
  "./js/models/PlayerAvatar.js",
  "./js/models/GhillieSniper.glb",
  "./js/models/AssaultTeamLeader.glb",
  "./js/models/ConvictCommando.glb",
  "./js/models/BlackOpsOperator.glb",

  // ENEMY AND WEAPON MODELS
  "./js/models/Enemy.js",
  "./js/models/Weapon.js",
  "./js/models/Score.js",

  // GAME DATA
  "./js/dao/SaveDAO.js",

  // GAME VIEW
  "./js/views/GameView.js",

  // CONTROLLERS
  "./js/controllers/GameController.js",
  "./js/controllers/AudioManager.js",

  // AUDIO ASSETS
  "./assets/gun.mp3",
  "./assets/reload.mp3",
  "./assets/hit.mp3",
  "./assets/BG music.mp3",
  "./assets/Busing.mp3",
  "./assets/hehe.mp3",
  "./assets/speed.mp3"
];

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

self.addEventListener("activate", event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();

      await Promise.all(
        keys
          .filter(key =>
            key.startsWith("cs-fire-") &&
            key !== CACHE_NAME
          )
          .map(key => caches.delete(key))
      );

      await self.clients.claim();

      console.log(
        "CS FIRE Service Worker activated:",
        CACHE_NAME
      );
    })()
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      if (request.mode === "navigate") {
        try {
          const response = await fetch(request);

          if (response.ok) {
            await cache.put(
              "./index.html",
              response.clone()
            );
          }

          return response;
        } catch (error) {
          const cachedPage = await cache.match(
            "./index.html"
          );

          if (cachedPage) return cachedPage;

          return new Response(
            "CS FIRE is offline. Please reconnect and try again.",
            {
              status: 503,
              headers: {
                "Content-Type":
                  "text/plain; charset=utf-8"
              }
            }
          );
        }
      }

      const cachedResponse = await cache.match(request);

      if (cachedResponse) {
        event.waitUntil(
          fetch(request)
            .then(response => {
              if (response.ok) {
                return cache.put(
                  request,
                  response.clone()
                );
              }
            })
            .catch(() => {})
        );

        return cachedResponse;
      }

      try {
        const response = await fetch(request);

        if (response.ok) {
          await cache.put(
            request,
            response.clone()
          );
        }

        return response;
      } catch (error) {
        return new Response(
          "Resource unavailable offline.",
          {
            status: 503,
            headers: {
              "Content-Type":
                "text/plain; charset=utf-8"
            }
          }
        );
      }
    })()
  );
});
                
