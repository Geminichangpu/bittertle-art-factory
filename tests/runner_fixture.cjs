'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const final=path.join(root,'bittertle-art-factory.user.js');
const deep=value=>value==null?value:JSON.parse(JSON.stringify(value));
function runnerFactory(script){
  const source=fs.readFileSync(script,'utf8').replace(/\r\n/g,'\n'),a=source.indexOf('  function createArtRunner(env) {'),b=source.indexOf('  function projectHome() {',a);
  if(a<0||b<a)throw Error('Runner source boundary missing');
  return vm.runInNewContext('('+source.slice(a,b).trim()+')',{URL,Date},{filename:script});
}
function setup(script=final,options={}){
  let now=10000,currentText='',busy=false,busyEpoch=0,attachments=false,currentPath=options.initialPath||'/c/regression',emptyControl='idle',ready=true;
  let control=null,editRevision=0,navigationRevision=0;const saved=new Map(),fills=[],clears=[],sends=[],history=[],changes=[],sleepHooks=[];
  const env={
    tabId:'tab-a',instanceId:'page-a',now:()=>now,
    timing:{idleStable:10,unseenStable:20,minimum:0,cooldown:0,fillWait:1,sendReadyTimeout:100,maxSampleGap:1000,timeout:5000,routeStable:10,navigationTimeout:100,chatLimit:10,...options.timing},
    load:nonce=>deep(saved.get(nonce)),persist:value=>saved.set(value.controlNonce,deep(value)),loadControl:()=>deep(control),persistControl:value=>{control=deep(value);},
    acquire:async()=>true,release(){},path:()=>currentPath,href:()=>`https://chatgpt.com${currentPath}`,home:()=>{const project=currentPath.match(/^\/g\/g-p-[^/]+/);return project?`https://chatgpt.com${project[0]}/project`:'https://chatgpt.com/';},isLanding:()=>currentPath==='/'||/^\/g\/g-p-[^/]+(?:\/project)?\/?$/.test(currentPath),visible:()=>true,
    text:()=>currentText,
    snapshot:()=>({composerPresent:true,composerEditable:ready,composerEmpty:!currentText,control:busy?'busy':currentText?'send':emptyControl,controlEnabled:true,busy,busyEpoch,attachments,limit:false,error:'',userEditRevision:editRevision}),
    clearDraft(){clears.push({text:currentText,busy,attachments,at:now});currentText='';},
    fill(text){fills.push(text);if(options.fill)return options.fill(text,{setText:value=>{currentText=value;},env});currentText=text;},
    canSend:()=>ready&&!busy&&!!currentText,
    clickSend(){sends.push(currentText);if(options.clearOnSend!==false)currentText='';if(options.busyOnSend!==false){busy=true;busyEpoch++;}},
    sleep:async ms=>{now+=ms;const hook=sleepHooks.shift();if(hook)await hook(ms);},
    randomIntervalMs:()=>0,navigate:url=>{currentPath=new URL(url).pathname;currentText='';},
    onComplete:entry=>history.push(deep(entry)),onChange:state=>changes.push(deep(state)),
    userEditVersion:()=>editRevision,editVersion:()=>editRevision,composerRevision:()=>editRevision,navigationRevision:()=>navigationRevision,
  };
  const runner=runnerFactory(script)(env);
  return {env,runner,fills,clears,sends,history,changes,sleepHooks,
    get text(){return currentText;},setText(value){currentText=value;},
    get busy(){return busy;},setBusy(value){if(value&&!busy)busyEpoch++;busy=value;},
    setAttachments(value){attachments=value;},setEditable(value){ready=value;},setEmptyControl(value){emptyControl=value;},
    setPath(value){currentPath=value;},
    userNavigate(value){navigationRevision++;currentPath=value;},
    userInput(value){currentText=value;editRevision++;runner.userEdit?.();},
    advance(ms){now+=ms;},
    async tick(ms=0){now+=ms;await runner.tick();},
    async start(prompts=['TEST SCRIPT PROMPT']){runner.create(prompts.map((prompt,index)=>({prompt,category:'真人写真',template:'fixture-'+index,theme:'三次元真人'})),{newChatAt10:false});await runner.start();},
    async idle(ms=11){busy=false;await runner.tick();now+=ms;await runner.tick();},
  };
}
module.exports={root,final,deep,setup};
