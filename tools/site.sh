#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tools/build.sh
mkdir -p dist/web
cp -R site/. dist/web/
cp knowledge/lab.html dist/web/development.html
cp dist/SateLink.html dist/web/station.html
cp dist/SateLink.zip dist/web/
node --input-type=module <<'JS'
import fs from 'node:fs'
const lab="dist/web/development.html"
const assets='<link rel="stylesheet" href="arduino-code.css"><script src="arduino-code.js"></script>'
fs.writeFileSync(lab,fs.readFileSync(lab,"utf8").replace("<title>",assets+"<title>"))
const root='arduino/SateLink/examples'
const examples=Object.fromEntries(fs.readdirSync(root).filter(n=>fs.existsSync(root+'/'+n+'/'+n+'.ino')).sort().map(n=>[n,fs.readFileSync(root+'/'+n+'/'+n+'.ino','utf8')]))
examples.RadioTemperature = fs.readFileSync('site/RadioTemperature/RadioTemperature.ino','utf8')
fs.writeFileSync('dist/web/examples.js','const examples = '+JSON.stringify(examples))
JS
(cd dist/web && zip -qr ../SateLink-site.zip . -x '*/.DS_Store' '.DS_Store')
