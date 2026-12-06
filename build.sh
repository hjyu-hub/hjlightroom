#!/bin/bash
# src/ 의 조각을 아티팩트용 단일 HTML(dist/index.html)로 합친다.
set -e
cd "$(dirname "$0")"
mkdir -p dist
{
  cat src/head.html
  echo "<style>"; cat src/style.css src/ux.css; echo "</style>"
  cat src/body.html
  if [ -f dist/ort.min.js ] && [ -f src/ai.js ]; then echo '<script src="ort.min.js"></script>'; fi
  echo "<script>"; cat src/gl.js src/xmp.js; [ -f src/ai.js ] && cat src/ai.js; cat src/app.js src/lib.js src/lut.js src/focal.js src/sort.js src/sync.js src/supa.js src/ruler.js src/ux.js src/local.js; echo "</script>"
} > dist/index.html
# 로컬 미리보기용: 아티팩트가 감싸는 것과 같은 뼈대
{
  echo '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style></head><body>'
  cat dist/index.html
  echo '</body></html>'
} > dist/preview.html
# GitHub Pages(독립 PWA, https://hjyu-hub.github.io/hjlightroom/): docs/ 에 완전한 HTML + manifest + 서비스 워커 + 아이콘.
# 모델·ort wasm은 docs/에만 커밋(dist/는 아티팩트용 사본, git 제외)
mkdir -p docs
[ -d dist/models ] || cp -r docs/models docs/ort-wasm-simd.wasm dist/ 2>/dev/null || true
{
  echo '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  echo '<meta name="theme-color" content="#101011"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="현상소">'
  echo '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png">'
  echo '<style>:root{padding-top:env(safe-area-inset-top,0px)}body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style></head><body>'
  cat dist/index.html
  echo "<script>if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js'))</script>"
  echo '</body></html>'
} > docs/index.html
cp pwa/sw.js pwa/manifest.webmanifest pwa/icon-*.png docs/; touch docs/.nojekyll
wc -c dist/index.html docs/index.html
