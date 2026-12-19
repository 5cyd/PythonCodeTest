const fs=require('fs')
fs.mkdirSync('docs',{recursive:true})
for(const f of ['index.html','style.css','worker.js']) fs.copyFileSync(f,'docs/'+f)
const runtime='docs/pyodide-'+require('./node_modules/pyodide/package.json').version+'/'
fs.mkdirSync(runtime,{recursive:true})
for(const f of ['pyodide.js','pyodide.asm.js','pyodide.asm.wasm','pyodide-lock.json','python_stdlib.zip']) fs.copyFileSync('node_modules/pyodide/'+f,runtime+f)
fs.writeFileSync('docs/.nojekyll','')
require('esbuild').buildSync({entryPoints:['main.js'],bundle:true,minify:true,outfile:'docs/app.js',target:'safari16'})
