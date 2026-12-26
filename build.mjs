import {build} from 'vite'
import {readFile,writeFile,copyFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {dirname,join} from 'node:path'

const movie=await readFile('video_1220/Q7.mp4')
const result=await build({
  configFile:false,
  publicDir:false,
  base:'./',
  define:{
    'process.env.NODE_ENV':'"production"',
    __Q7_BYTES__:String(movie.length),
    __Q7_DIGEST__:JSON.stringify(createHash('sha256').update(movie).digest('hex'))
  },
  build:{
    target:'es2022',
    emptyOutDir:true,
    lib:{entry:'src/main.jsx',name:'FieldScout',formats:['iife']},
    rollupOptions:{output:{entryFileNames:'assets/fieldscout-[hash].js',assetFileNames:'assets/fieldscout-[hash][extname]'}}
  }
})
const {output}=Array.isArray(result)?result[0]:result
const js=output.find(a=>a.type==='chunk'&&a.isEntry)
const css=output.find(a=>a.fileName.endsWith('.css'))
if(!js||!css||js.imports.length||js.dynamicImports.length)throw Error('Expected one self-contained JS bundle plus CSS')
const packages=['react','react-dom','scheduler','lucide-react','mediabunny']
// pnpm can install scheduler only within react-dom's dependency tree.
const fromReactDOM=createRequire(import.meta.resolve('react-dom'))
const notices=(await Promise.all(packages.map(async name=>{
  const manifest=name==='scheduler'?fromReactDOM.resolve('scheduler/package.json'):join('node_modules',name,'package.json')
  const version=JSON.parse(await readFile(manifest,'utf8')).version
  const license=await readFile(join(dirname(manifest),'LICENSE'),'utf8')
  return name+' '+version+'\nSource: https://registry.npmjs.org/'+name+'/-/'+name+'-'+version+'.tgz\n'+license
}))).join('\n\n')

const page=(styles,scripts)=>`<!doctype html>
<html lang="zh-CN" data-mode="browser">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#080e19">
<title>FieldScout · FTC 比赛分析</title>
<link rel="icon" href="data:,">
${styles}
</head>
<body style="margin:0;background:#070d18">
<div id="root"><div class="loading">正在载入 FieldScout…<noscript>请用支持 JavaScript 的浏览器打开本页。</noscript></div></div>
${scripts}
</body></html>\n`

const site=page(`<link rel="stylesheet" href="./${css.fileName}">`,`<script src="./${js.fileName}"></script>`)
// A classic script and an embedded video avoid file:// module and fetch restrictions.
const single=page(`<style>${css.source}</style>`,
  `<script type="text/plain" id="third-party-licenses">${notices}</script>
<script type="application/octet-stream" id="sample-mp4">${movie.toString('base64')}</script>
<script>${js.code.replace(/<\/script/ig,'<\\/script')}</script>`)
await Promise.all([
  writeFile('dist/index.html',site),writeFile('dist/THIRD-PARTY.txt',notices),
  copyFile('video_1220/Q7.mp4','dist/Q7.mp4'),writeFile('index.html',single)
])
