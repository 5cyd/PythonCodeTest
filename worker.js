// The worker is replaced after each execution so imports and globals cannot leak into the next run.
let py
async function boot(){
  // WorkerNavigator lacks maxTouchPoints. Forward the page's value before both
  // Pyodide and CPython check for desktop-mode iPads (pyodide/pyodide#5695).
  const touch=Number(new URL(self.location.href).searchParams.get('touch'))
  if(touch>1&&navigator.maxTouchPoints!==touch){
    Object.defineProperty(navigator,'maxTouchPoints',{value:touch,configurable:true})
  }
  const indexURL=new URL('pyodide-0.27.0/',self.location.href).href
  importScripts(indexURL+'pyodide.js')
  py=await loadPyodide({indexURL})
  py.runPython(`
import sys, io, traceback, json, time, linecache, types
def check(source):
    try:
        compile(source, "main.py", "exec")
    except SyntaxError as e:
        return json.dumps([e.lineno, e.offset, e.end_offset, e.msg])
    except ValueError as e:
        return json.dumps([1,1,2,str(e)])
    return 'null'

class Buffer(io.BytesIO):
    def write(self, data):
        if self.tell()+len(data)>1024*1024:
            raise RuntimeError("出力が 1 MiB を超えました")
        return super().write(data)

def run(source, data):
    out, err = Buffer(), Buffer()
    stdin = io.TextIOWrapper(io.BytesIO(data.encode()), encoding='utf-8')
    stdout, stderr = [io.TextIOWrapper(b, encoding='utf-8', write_through=True) for b in (out,err)]
    old = sys.stdin,sys.stdout,sys.stderr
    sys.stdin,sys.stdout,sys.stderr = stdin,stdout,stderr
    sys.argv=['main.py']
    main=types.ModuleType('__main__')
    main.__file__='main.py'
    sys.modules['__main__']=main
    linecache.cache['main.py']=(len(source),None,source.splitlines(True),'main.py')
    code=0
    start=time.perf_counter()
    try:
        exec(compile(source,'main.py','exec'),main.__dict__)
    except SystemExit as e:
        code=0 if e.code is None else e.code
        if not isinstance(code,int):
            print(code,file=stderr)
            code=1
        code=int(code)
    except BaseException as e:
        code=-1 if isinstance(e,SyntaxError) else 1
        traceback.print_exception(type(e),e,e.__traceback__.tb_next,file=stderr)
    finally:
        ms=(time.perf_counter()-start)*1000
        sys.stdin,sys.stdout,sys.stderr=old
    return json.dumps(dict(out=out.getvalue().decode(errors='replace'),err=err.getvalue().decode(errors='replace'),code=code,ms=ms))
`)
  postMessage({type:'ready',version:py.runPython('sys.version.split()[0]')})
}
const init=boot().catch(e=>postMessage({type:'failed',error:String(e)}))
onmessage=async({data:d})=>{
  await init
  if(!py)return
  try{
    py.globals.set('source',d.source)
    if(d.type==='check'){
      postMessage({type:'lint',id:d.id,issue:JSON.parse(py.runPython('check(source)'))})
    }else{
      py.globals.set('data',d.input)
      postMessage({type:'started'})
      postMessage({type:'result',...JSON.parse(py.runPython('run(source,data)'))})
    }
  }catch(e){postMessage({type:'failed',error:String(e)})}
}
