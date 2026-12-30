#!/usr/bin/env bash
# Responsive, accessibility and performance checks against the local demo server.
# usage: bash ui-check.sh <base-url> <out-dir>
set -u
base="$1"; out="$2"; mkdir -p "$out"
pages=(/ /programs/ai-ml /programs/compare /apply /learn /learn/bangla-ai-simulator /events /stories /login /signup /portals /admin /research /search /bn/)
widths=(360 390 768 1024 1440)
a11y='(()=>{const q=s=>[...document.querySelectorAll(s)];const name=e=>(e.getAttribute("aria-label")||e.getAttribute("title")||e.textContent||"").trim();const labelled=e=>e.getAttribute("aria-label")||e.getAttribute("aria-labelledby")||(e.id&&document.querySelector("label[for=\""+CSS.escape(e.id)+"\"]"))||e.closest("label");const r={unnamedControls:q("button,a[href],[role=button],input[type=submit]").filter(e=>!name(e)&&!e.querySelector("img[alt]:not([alt=\"\"])")).length,imagesWithoutAlt:q("img").filter(i=>!i.hasAttribute("alt")).length,unlabelledInputs:q("input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea").filter(e=>!labelled(e)).length,emptyLinks:q("a[href]").filter(a=>!name(a)&&!a.querySelector("img[alt]:not([alt=\"\"])")).length,smallTargets:q("a[href],button,input:not([type=hidden]),select").filter(e=>{const l=e.closest("label"),b=(l||e).getBoundingClientRect();return b.width>0&&b.height>0&&(b.height<24||b.width<24)}).length,textUnder12px:q("p,li,a,span,label,small,h1,h2,h3,h4,input,select,textarea,button,summary").filter(e=>[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&parseFloat(getComputedStyle(e).fontSize)<12).length,h1:q("h1").length,lang:document.documentElement.lang};const ids=q("[id]").map(e=>e.id);r.duplicateIds=ids.length-new Set(ids).size;return r})()'
vitals='(()=>{const n=performance.getEntriesByType("navigation")[0]||{};return {lcp:window.__lcp??null,cls:+performance.getEntriesByType("layout-shift").filter(e=>!e.hadRecentInput).reduce((a,e)=>a+e.value,0).toFixed(4),ttfb:Math.round(n.responseStart||0),load:Math.round(n.loadEventEnd||0)}})()'
printf '{"base":"%s","results":[' "$base" > "$out/results.json"
first=1
for w in "${widths[@]}"; do
  agent-browser set viewport "$w" 900 >/dev/null
  for p in "${pages[@]}"; do
    agent-browser open "$base$p" >/dev/null
    agent-browser eval "new PerformanceObserver(l=>{const e=l.getEntries();window.__lcp=e.length?Math.round(e.at(-1).startTime):null}).observe({type:'largest-contentful-paint',buffered:true});'ok'" >/dev/null
    sleep 0.6
    errors=$(agent-browser errors 2>&1 | grep -c "Error" || true)
    geometry=$(agent-browser eval "JSON.stringify({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:document.documentElement.scrollWidth>innerWidth})")
    a=$(agent-browser eval "$a11y")
    v=$(agent-browser eval "$vitals")
    [ $first = 1 ] || printf ',' >> "$out/results.json"; first=0
    printf '\n{"page":"%s","viewport":%s,"errors":%s,"geometry":%s,"a11y":%s,"vitals":%s}' "$p" "$w" "$errors" "$geometry" "$a" "$v" >> "$out/results.json"
    case "$p" in /|/apply|/learn|/portals|/admin) agent-browser screenshot "$out/$(echo "$p" | tr '/' '_')-$w.png" >/dev/null;; esac
  done
done
printf '\n]}\n' >> "$out/results.json"
node -e '
const r=require(process.argv[1]).results
for(const x of r){if(typeof x.geometry==="string")x.geometry=JSON.parse(x.geometry);if(typeof x.a11y==="string")x.a11y=JSON.parse(x.a11y);if(typeof x.vitals==="string")x.vitals=JSON.parse(x.vitals)}
const bad=r.filter(x=>x.geometry.overflow||x.errors||Object.entries(x.a11y).some(([k,v])=>!["h1","lang"].includes(k)&&v>0)||x.a11y.h1!==1||!x.a11y.lang)
console.log("checks:",r.length,"failing:",bad.length)
for(const x of bad)console.log(x.page,x.viewport,JSON.stringify({errors:x.errors,...x.geometry,...x.a11y}))
const lcp=r.map(x=>x.vitals.lcp).filter(Number.isFinite),cls=r.map(x=>x.vitals.cls)
console.log("LCP ms local: median",lcp.sort((a,b)=>a-b)[Math.floor(lcp.length/2)],"max",lcp.at(-1),"| CLS max",Math.max(...cls))
' "$out/results.json"
