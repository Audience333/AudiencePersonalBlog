// 清理旧站 RhineLab PWA 遗留的 Service Worker：
// 新站是纯静态站点，不需要 SW；此文件放在旧 SW 的同一路径 /sw.js，
// 当旧站页面触发 SW 更新检查时，会安装本 SW，随后清空缓存并注销自身。
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // 删除旧站所有缓存（rhine-lab: 前缀等）
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      // 注销本 Service Worker，之后不再拦截任何请求
      await self.registration.unregister();
    })(),
  );
});
