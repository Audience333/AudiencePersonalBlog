set -e
echo '--- route checks (port 3001) ---'
for u in \
  / \
  /2026/11/19/post-20261119-igqw/ \
  /2026/10/24/performance-works/ \
  /2026/10/01/rhine-archive-terminal/ \
  /2026/09/17/site-begins-here/ \
  /2026/01/01/personal-website/ \
  /categories/%E6%96%87%E7%AB%A0/ \
  /categories/%E4%BD%9C%E5%93%81/ \
  /tags/%E5%B7%A5%E7%A8%8B%E7%A7%91/ \
  /archives/ /archives/2026/11/ \
  /about/ /resource/ /link/ \
  /search.xml /atom.xml /rss2.xml /sitemap.xml /robots.txt \
  /css/audience.css /css/site.css /css/admin.css \
  /js/audience.js /js/site.js /js/admin.js \
  /fonts/misans.css /img/avatar.jpg /img/favicon.svg /sw.js \
  /admin/login; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:3001$u")
  echo "$code $u"
done
echo '--- UTC-date redirect must be 301 ---'
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://127.0.0.1:3001/2026/11/18/post-20261119-igqw/
echo '--- CSP header ---'
curl -sI http://127.0.0.1:3001/ | grep -iE 'content-security-policy|x-frame-options|x-content-type-options' | cut -c1-140
