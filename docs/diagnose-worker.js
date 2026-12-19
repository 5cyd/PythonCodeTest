if(new URL(self.location.href).searchParams.has('ping')){
  postMessage({type:'ping'})
}else{
  // Record progress on the parent page while running the production bootstrap.
  const load=self.importScripts.bind(self)
  self.importScripts=(...paths)=>{
    if(!paths[0].endsWith('/pyodide.js'))return load(...paths)
    postMessage({type:'step',detail:'Pyodide のスクリプトを読み込み中'})
    load(...paths)
    const boot=self.loadPyodide
    self.loadPyodide=async options=>{
      postMessage({type:'step',detail:'loadPyodide 実行中（WebAssembly と標準ライブラリ）'})
      const py=await boot(options)
      postMessage({type:'step',detail:'Python の入出力を初期化中'})
      return py
    }
  }
  load('worker.js?v=7')
}
