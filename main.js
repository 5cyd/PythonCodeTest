import {basicSetup} from 'codemirror'
import {EditorView} from '@codemirror/view'
import {EditorState,Compartment} from '@codemirror/state'
import {python} from '@codemirror/lang-python'
import {indentUnit,syntaxHighlighting,HighlightStyle,ensureSyntaxTree,syntaxTree} from '@codemirror/language'
import {tags as t} from '@lezer/highlight'
import {setDiagnostics} from '@codemirror/lint'
import {undo,redo,indentMore,indentLess,cursorCharLeft,cursorCharRight} from '@codemirror/commands'
import {createIcons,SquareTerminal,RotateCcw,Copy,Play,Square,FileCode2,Undo2,Redo2,Settings2,Maximize,Minimize,LogIn,ClipboardPaste,Trash2,Terminal,Timer,IndentIncrease,IndentDecrease,ChevronLeft,ChevronRight,PanelsTopLeft} from 'lucide'
const $=id=>document.getElementById(id)
const icon=name=>'<i data-lucide="'+name+'"></i>'
const draw=()=>createIcons({icons:{SquareTerminal,RotateCcw,Copy,Play,Square,FileCode2,Undo2,Redo2,Settings2,Maximize,Minimize,LogIn,ClipboardPaste,Trash2,Terminal,Timer,IndentIncrease,IndentDecrease,ChevronLeft,ChevronRight,PanelsTopLeft}})
const main=document.querySelector('main'), input=$('stdin'), key='PyPad.v1'
// iPad Safari may use a desktop Mac user agent. Keep WebAssembly out of the editing path.
const ipad=/iPad/.test(navigator.userAgent)||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1)
let stored={}
try{stored=JSON.parse(localStorage.getItem(key))||{}}catch{}
input.value=stored.input??'5\n1 2 3 4 5'
const prefs={size:'18',spaces:'4',limit:'5',...stored.prefs}
const unit=new Compartment()
const sample=`n = int(input())
a = list(map(int, input().split()))

total = 0
for i in range(n):
    total += a[i]

print(total)
`
let worker,busy=false,loaded=false,timer,lintTimer,rev=0,toastTimer,tab='out',result,selected='source'
function notify(text){
  $('toast').textContent=text
  $('toast').hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>$('toast').hidden=true,2100)
}
function save(){
  try{
    localStorage.setItem(key,JSON.stringify({source:view.state.doc.toString(),input:input.value,prefs}))
    $('save').textContent=''
  }catch{$('save').textContent='保存できません'}
}
function position(state){
  const head=state.selection.main.head,line=state.doc.lineAt(head)
  $('pos').textContent=line.number+' 行, '+(head-line.from+1)+' 列'
}
const view=new EditorView({parent:$('editor'),doc:stored.source??sample,extensions:[
  basicSetup,python(),unit.of(indentUnit.of(' '.repeat(+prefs.spaces))),
  EditorState.tabSize.of(4),
  EditorView.contentAttributes.of({autocorrect:'off',autocapitalize:'off',spellcheck:'false','aria-label':'Pythonコード'}),
  syntaxHighlighting(HighlightStyle.define([
    {tag:t.keyword,color:'#8d3bc4'},{tag:[t.number,t.bool],color:'#c15014'},
    {tag:t.string,color:'#008367'},{tag:t.comment,color:'#748799'},
    {tag:[t.function(t.variableName),t.standard(t.variableName)],color:'#145ece'},
    {tag:t.operator,color:'#ae3979'}
  ])),
  EditorView.updateListener.of(u=>{
    if(u.docChanged){save();check()}
    if(u.docChanged||u.selectionSet)position(u.state)
  })
]})
function editorCheck(){
  const {state}=view
  const tree=ensureSyntaxTree(state,state.doc.length,35)??syntaxTree(state)
  const cursor=tree.cursor()
  do{
    if(!cursor.type.isError)continue
    const line=state.doc.lineAt(cursor.from)
    const col=cursor.from-line.from+1
    const parent=cursor.node.parent?.name
    let msg='この付近の構文を確認してください'
    if(parent==='ArgList'||parent==='Subscript')msg='括弧の対応や中身を確認してください'
    if(parent==='String')msg='引用符を確認してください'
    if(parent==='Body')msg='コロンやインデントを確認してください'
    return [line.number,col,col+Math.max(1,cursor.to-cursor.from),msg]
  }while(cursor.next())
  return null
}
function check(){
  rev++
  clearTimeout(lintTimer)
  $('issue').hidden=true
  lintTimer=setTimeout(()=>{
    if(ipad){lint(editorCheck());return}
    if(loaded&&!busy)worker.postMessage({type:'check',source:view.state.doc.toString(),id:rev})
  },280)
}
function lint(issue){
  let diagnostics=[]
  if(issue){
    const [num,col,end,msg]=issue,doc=view.state.doc,line=doc.line(Math.min(doc.lines,num||1))
    const from=Math.min(line.to,line.from+Math.max(0,(col||1)-1))
    const to=Math.min(line.to,Math.max(from+1,line.from+(end||1)-1))
    diagnostics=[{from,to,message:msg,severity:'error'}]
    $('issue').textContent='⚠ '+line.number+' 行目　'+msg
    $('issue').onclick=()=>{view.focus();view.dispatch({selection:{anchor:from},scrollIntoView:true})}
  }
  $('issue').hidden=!issue
  view.dispatch(setDiagnostics(view.state,diagnostics))
}
function show(){
  for(const id of ['out','err'])$(id).classList.toggle('active',tab===id)
  $('err').classList.toggle('bad',!!result?.err)
  $('empty').hidden=!!result||busy
  $('output').hidden=!$('empty').hidden
  $('output').classList.toggle('bad',tab==='err')
  $('output').textContent=busy?(loaded?'実行中…':'Python を準備中…'):result?.[tab]||'出力なし'
  $('time').textContent=result?.ms==null?'—':result.ms.toFixed(1)+' ms'
  $('status').textContent=busy?'実行中':result?.label??(result?(result.code===0?'正常終了':'エラー'):'')
  $('status').classList.toggle('bad',!!result&&result.code!==0)
  $('run').innerHTML=busy?icon('square')+'停止':icon('play')+'実行'
  $('run').classList.toggle('stop',busy)
  draw()
}
function finish(r){
  clearTimeout(timer)
  worker?.terminate()
  worker=null
  busy=loaded=false
  result=r
  tab=r?.err?'err':'out'
  show()
  if(!ipad&&r&&!r.failed)start()
}
function failure(error){
  $('runtime').classList.remove('ready')
  finish({err:'Python を起動または実行できませんでした。再実行してください。\n'+error,failed:true})
}
function start(){
  const url=new URL('worker.js?v=5',document.baseURI)
  if(ipad&&navigator.maxTouchPoints>1)url.searchParams.set('touch',navigator.maxTouchPoints)
  const w=worker=new Worker(url)
  w.onerror=e=>{if(w===worker)failure(e.message)}
  w.onmessage=({data:d})=>{
    if(w!==worker)return
    if(d.type==='ready'){
      loaded=true
      $('runtime').classList.add('ready')
      $('version').textContent=d.version
      if(!busy)check()
    }
    if(d.type==='lint'&&d.id===rev&&!busy)lint(d.issue)
    if(d.type==='failed')failure(d.error)
    if(d.type==='started'){
      show()
      clearTimeout(timer)
      timer=setTimeout(()=>finish({label:'時間超過',err:'実行時間が '+prefs.limit+' 秒を超えたため停止しました。',code:9,ms:1000*prefs.limit}),1000*prefs.limit)
    }
    if(d.type==='result')finish(d)
  }
}
$('run').onclick=()=>{
  if(busy){finish({label:'停止',err:'実行を停止しました。',code:9});return}
  view.contentDOM.blur();input.blur()
  zoom(false);select('result')
  if(!worker)start()
  busy=true;result=null;tab='out';show()
  timer=setTimeout(()=>failure('読み込みがタイムアウトしました。'),60000)
  worker.postMessage({type:'run',source:view.state.doc.toString(),input:input.value})
}
for(const id of ['out','err'])$(id).onclick=()=>{tab=id;show()}
async function copy(text){
  if(!text)return notify('コピーする内容がありません')
  try{await navigator.clipboard.writeText(text);notify('コピーしました')}
  catch{notify('コピーできませんでした。選択してコピーしてください')}
}
$('copy').onclick=()=>copy(view.state.doc.toString())
$('copyOut').onclick=()=>copy(result?.[tab])
$('paste').onclick=async()=>{
  try{input.value=await navigator.clipboard.readText();save()}
  catch{input.focus();notify('標準入力を長押しして貼り付けてください')}
}
input.oninput=save
$('clear').onclick=()=>{input.value='';save()}
$('reset').onclick=()=>{$('confirmReset').returnValue='';$('confirmReset').showModal()}
$('confirmReset').onclose=()=>{
  if($('confirmReset').returnValue!=='reset')return
  if(busy){finish(null);if(!ipad)start()}
  input.value=''
  view.dispatch({changes:{from:0,to:view.state.doc.length,insert:''}})
  lint(null);result=null;tab='out';show();save();select('source')
}
$('settings').onclick=()=>$('prefs').showModal()
function settings(){
  document.documentElement.style.setProperty('--font',prefs.size+'px')
  $('indent').textContent='スペース '+prefs.spaces
  view.dispatch({effects:unit.reconfigure(indentUnit.of(' '.repeat(+prefs.spaces)))})
  view.requestMeasure()
}
for(const id of Object.keys(prefs)){
  $(id).value=prefs[id]
  $(id).onchange=()=>{prefs[id]=$(id).value;settings();save()}
}
function select(id){
  selected=id
  for(const section of main.children)section.classList.toggle('current',section.id===id)
  view.requestMeasure()
}
function zoom(value){
  main.classList.toggle('zoom',value)
  $('full').innerHTML=icon(value?'minimize':'maximize');draw()
  select('source')
}
$('full').onclick=()=>zoom(!main.classList.contains('zoom'))
$('undo').onclick=()=>undo(view)
$('redo').onclick=()=>redo(view)
$('reset').insertAdjacentHTML('beforebegin','<button id="switch" aria-label="コード・入力・結果を切り替え">'+icon('panels-top-left')+'</button>')
$('switch').onclick=()=>{
  let next={source:'input',input:'result',result:'source'}[selected]
  zoom(false);select(next)
  if(next==='input')input.focus()
  if(next==='source')view.focus()
}
for(const [label,name,action] of [
  ['インデント','indent-increase',indentMore],['インデント解除','indent-decrease',indentLess],
  ['左','chevron-left',cursorCharLeft],['右','chevron-right',cursorCharRight],
  ...['(',')','[',']',':','=','+','-','*','/','%','<','>','_','"','{','}','&','|','^','~'].map(x=>[x])
]){
  const btn=document.createElement('button')
  if(name){btn.innerHTML=icon(name);btn.className='special';btn.setAttribute('aria-label',label)}
  else btn.textContent=label
  btn.onmousedown=e=>e.preventDefault()
  btn.onclick=()=>{
    if(document.activeElement===input){
      if(action===cursorCharLeft||action===cursorCharRight){
        const p=Math.max(0,input.selectionStart+(action===cursorCharLeft?-1:1))
        input.setSelectionRange(p,p)
      }else if(!name||action===indentMore){input.setRangeText(name?' '.repeat(+prefs.spaces):label,input.selectionStart,input.selectionEnd,'end');save()}
      return
    }
    select('source');view.focus()
    if(action)action(view)
    else view.dispatch(view.state.replaceSelection(label))
    view.dispatch({scrollIntoView:true})
  }
  $('keys').append(btn)
}
const vv=window.visualViewport
let resizeFrame=0,lastHeight=0
function scheduleResize(){
  if(!resizeFrame)resizeFrame=requestAnimationFrame(resize)
}
function resize(){
  resizeFrame=0
  const h=vv?.height||innerHeight,w=vv?.width||innerWidth
  const app=$('app')
  if(vv&&vv.scale>1.05)return
  app.style.height=h+'px'
  app.style.top=(vv?.pageTop||0)+'px'
  app.classList.toggle('compact',h<600)
  app.classList.toggle('single',h<480||((w<=800||innerHeight>=innerWidth)&&h<700))
  if(view.hasFocus&&(!ipad||h!==lastHeight))view.dispatch({scrollIntoView:true})
  lastHeight=h
}
view.contentDOM.addEventListener('focus',()=>select('source'))
input.onfocus=()=>select('input')
for(const e of ['resize','scroll'])vv?.addEventListener(e,ipad?scheduleResize:resize)
window.addEventListener('resize',ipad?scheduleResize:resize)
for(const btn of document.querySelectorAll('button[aria-label]'))btn.title=btn.ariaLabel||btn.getAttribute('aria-label')
settings();select('source');position(view.state);save();resize();draw()
if(ipad){
  $('runtime').classList.add('ready')
  $('version').textContent='3.13'
  check()
}else start()

