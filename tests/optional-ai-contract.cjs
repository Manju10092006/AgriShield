// Exact source VM tests; no actual network, provider, browser storage or audio.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=name=>fs.readFileSync(path.join(__dirname,'../frontend',name),'utf8');
const main=src('js/main.js'),origin=src('dashboard/api-origin.js'),advisory=src('js/geminiAdvisory.js'),chat=src('js/chatbotService.js'),voice=src('js/voiceAssistant.js');
const take=(start,end)=>{const i=main.indexOf(start),j=main.indexOf(end,i);assert.ok(i>=0&&j>i);return main.slice(i,j);};
function configuration(hostname,value){
 const window={location:{hostname},AGRISHIELD_PUBLIC_AI_ORIGIN:value};
 vm.runInNewContext(origin,{window,URL});return window.resolveAgriShieldAiBase();
}
for(const host of ['localhost','127.0.0.1','preview.example.invalid']){
 assert.equal(configuration(host,undefined),null);assert.equal(configuration(host,'invalid'),null);
 assert.equal(configuration(host,'https://ai.example.invalid'),'https://ai.example.invalid/ai');
}
assert.equal(configuration('127.0.0.1','http://127.0.0.1:4000'),'http://127.0.0.1:4000/ai');
assert.equal(configuration('preview.example.invalid','http://127.0.0.1:4000'),null);
assert.equal(configuration('preview.example.invalid','https://localhost'),null);
function setupVoice(base,stored){
 const pending=[],audio=[],notices=[],storage=new Map(Object.entries(stored)),window={};
 const context={window,AI_ORIGIN:base?'https://ai.example.invalid':null,AI_BASE:base,
  prepareTextForSpeech:x=>x,LANGUAGE_VOICE_MAP:{English:'en'},LANGUAGE_CONFIG:{en:{label:'English'}},
  AbortController,URL:{createObjectURL:()=>'blob:fixture',revokeObjectURL:()=>{}},
  Audio:class{constructor(){audio.push(this)}addEventListener(){}pause(){this.paused=true}play(){return Promise.resolve()}},
  fetch:(url,options)=>new Promise(resolve=>pending.push({url,options,resolve})),
  toast:msg=>notices.push(msg),setTimeout,clearTimeout,
  localStorage:{getItem:key=>storage.get(key)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
 };
 vm.createContext(context);
 vm.runInContext(take('  // Voice output is opt-in','  /* ═══════ STATE')+
  take('  /* ═══════ STATE','  /* ═══════ PLANT KNOWLEDGE'),context);
 return {context,pending,audio,storage,notices,run:code=>vm.runInContext(code,context)};
}
function reply(){return {ok:true,headers:{get:()=> 'audio/wav'},blob:async()=>({size:200})};}
(async()=>{
 let v=setupVoice('https://ai.example.invalid/ai',{'agrishield_voice_muted':'false','agrishield_openai_key':'fictional-browser-key'});
 assert.equal(v.run('voiceEnabled'),false);assert.equal(await v.run('speakAI("crop candidate","English")'),false);assert.equal(v.pending.length,0);
 v=setupVoice('https://ai.example.invalid/ai',{'agrishield_voice_origin_v1':'https://other.example.invalid'});
 assert.equal(v.run('voiceEnabled'),false);
 v=setupVoice(null,{'agrishield_voice_origin_v1':'https://ai.example.invalid'});
 assert.equal(v.run('voiceEnabled'),false);assert.equal(await v.run('speakAI("crop candidate","English")'),false);
 v=setupVoice('https://ai.example.invalid/ai',{'agrishield_voice_origin_v1':'https://ai.example.invalid','agrishield_voice_muted':'true'});
 assert.equal(v.run('voiceEnabled'),false);
 v=setupVoice('https://ai.example.invalid/ai',{'agrishield_voice_origin_v1':'https://ai.example.invalid'});
 assert.equal(v.run('voiceEnabled'),true);
 const first=v.run('speakAI("fixture candidate","English")');assert.equal(v.pending.length,1);
 assert.equal(v.pending[0].url,'https://ai.example.invalid/ai/speak');
 assert.deepEqual(JSON.parse(v.pending[0].options.body),{text:'fixture candidate',language:'en'});
 assert.equal(v.pending[0].options.credentials,'omit');
 v.run('voiceEnabled=false; stopVoiceOutput()');assert.equal(v.pending[0].options.signal.aborted,true);
 v.pending[0].resolve(reply());assert.equal(await first,false);assert.equal(v.audio.length,0);
 v.run('voiceEnabled=true');const next=v.run('speakAI("allowed","English")');v.pending[1].resolve(reply());assert.equal(await next,true);assert.equal(v.audio.length,1);
 v.run('voiceEnabled=false; stopVoiceOutput()');assert.equal(v.audio[0].paused,true);
 // Auxiliary services must neither fetch nor silently use Puter when unavailable.
 for(const base of [null,'https://ai.example.invalid/ai']){
  let requests=[],fallback=0;
  const window={resolveAgriShieldAiBase:()=>base,AgriShieldAI:{generatePuterAdvisory:()=>{fallback++;},chatWithPuter:()=>{fallback++;}}};
  const ctx={window,console:{log(){},warn(){},error(){}},fetch:async(url,options)=>{requests.push({url,options});return {ok:false,status:503};}};
  vm.createContext(ctx);vm.runInContext(advisory,ctx);vm.runInContext(chat,ctx);
  await assert.rejects(window.GeminiAdvisory.getAdvisory('Tomato','Late blight',91,'India','English'));
  const response=await window.ChatbotService.sendChatMessage('How do I check tomato crop disease?',{crop:'Tomato'},'English');
  assert.match(response,/not configured|unavailable/);assert.equal(fallback,0);
  assert.equal(requests.length,base?2:0);
  if(base)assert.ok(requests.every(x=>x.url.startsWith(base)&&x.options.credentials==='omit'));
 }
 let recognition,transcript='',calls=0,speech=0;
 const window={SpeechRecognition:class{constructor(){recognition=this}start(){this.onstart?.()}stop(){this.onend?.()}},
  confirm:()=>true,resolveAgriShieldAiBase:()=> 'https://ai.example.invalid/ai',
  ChatbotService:{sendChatMessage:async()=>{calls++;return 'Fixture reply'}},
  AgriShieldVoice:{isEnabled:()=>false,speak:()=>{speech++},stop(){}}};
 vm.runInNewContext(voice,{window,console:{log(){},error(){}}});
 const assistant=window.VoiceAssistant.create({onTranscript:v=>{transcript=v}});
 assistant.startListening();recognition.onresult({results:[[{transcript:'Review crop question'}]]});
 assert.equal(transcript,'Review crop question');assert.equal(calls,0);
 await assistant.sendQuestion(transcript);assert.equal(calls,1);assert.equal(speech,0);
 console.log('PASS optional AI config, default/old/mismatched voice consent, abort + stale speech, configured-only advisory/chat, deliberate microphone Send');
})().catch(e=>{console.error(e);process.exitCode=1});
