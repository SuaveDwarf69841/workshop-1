// Drives Workshop and the stand-in Square app on a test phone (emulator), and reports what each build does.
const {execFileSync}=require('child_process');const fs=require('fs');
const OUT=__dirname+'/out';const PKG='au.workshop.app';
const adb=(...a)=>execFileSync('adb',a,{encoding:'utf8',maxBuffer:5e7}).trim();
const sh=c=>{try{return adb('shell',c)}catch(e){return String(e.stdout||'')}};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=20000,what='')=>{const t=Date.now();let e;while(Date.now()-t<ms){try{const v=await f();if(v)return v}catch(x){e=x}await wait(400)}throw new Error('timed out: '+what+(e?' '+e.message:''))};
async function js(expr,raw){const pid=sh('pidof '+PKG);if(!pid)throw new Error('not running');
  adb('forward','tcp:9333','localabstract:webview_devtools_remote_'+pid);
  const list=await(await fetch('http://127.0.0.1:9333/json')).json();const pg=list.find(p=>p.type==='page');if(!pg)throw new Error('no page');
  return await new Promise((ok,no)=>{const w=new WebSocket(pg.webSocketDebuggerUrl);const t=setTimeout(()=>{w.close();no(new Error('no reply from page'))},15000);
    w.onopen=()=>w.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:raw?expr:`window.__t(${JSON.stringify(expr)})`,awaitPromise:true,returnByValue:true}}));
    w.onerror=()=>{clearTimeout(t);no(new Error('socket'))};
    w.onmessage=m=>{const d=JSON.parse(m.data);if(d.id!==1)return;clearTimeout(t);w.close();const r=d.result;if(r.exceptionDetails)no(new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text));else ok(r.result.value)}})}
const top=()=>{const m=sh('dumpsys activity activities').match(/topResumedActivity=.*? u0 (\S+)/);return m?m[1]:''};
const mains=()=>new Set((sh('dumpsys activity activities').match(/Hist\s+#\d+: ActivityRecord\{\S+ u0 au\.workshop\.app\/\.MainActivity/g)||[]).map(x=>x.match(/\{(\S+)/)[1])).size;
const onSquare=()=>/squareup/.test(top());
async function tap(text){const p=await until(()=>{sh('uiautomator dump /sdcard/u.xml');const x=sh('cat /sdcard/u.xml');const m=x.match(new RegExp('text="'+text+'"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"','i'));return m&&m.slice(1).map(Number)},25000,'find '+text);
  sh(`input tap ${(p[0]+p[2])>>1} ${(p[1]+p[3])>>1}`)}
const icon=()=>sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -f 0x10200000 -n ${PKG}/.MainActivity`);
const home=async()=>{sh('input keyevent KEYCODE_HOME');await wait(1500)};
const ready=()=>until(()=>js(`!!window.__t&&window.__t('recsReady')&&!!window.squareResult`,1),60000,'page ready');
const shot=n=>{try{fs.writeFileSync(`${OUT}/${n}.png`,execFileSync('adb',['exec-out','screencap','-p'],{maxBuffer:5e7}))}catch(e){}};
async function fresh(apk){sh('am force-stop com.squareup');try{adb('uninstall',PKG)}catch(e){}adb('install','-r',apk);sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
  sh('logcat -c');icon();try{await ready()}catch(e){shot(CUR+'-start');console.log(e.message,'| pid',sh('pidof '+PKG),'| top',top());console.log(sh('logcat -d -v brief').split('\n').filter(l=>/AndroidRuntime|DEBUG|chromium|cr_|WebView|lowmemory|lmkd|au\.workshop|libc/i.test(l)).slice(-90).join('\n'));icon();await ready()}await wait(3500);
  await js(`(async()=>{if(dlg.open)dlg.close();await putSettings({sqOn:true,sqApp:'sq0idp-test',name:'Test'});await put('events',{id:'ev1',name:'Test market',date:today()});return 1})()`)}
async function charge(desc){await js(`(async()=>{if(dlg.open)dlg.close();location.hash='market';await new Promise(r=>setTimeout(r,600));cart.length=0;cart.push({item:'',desc:${JSON.stringify(desc)},qty:1,price:25});drawCart();sqBusy=0;sqCharge();return 1})()`);
  await until(onSquare,15000,'Square opens')}
const state=async desc=>JSON.parse(await js(`JSON.stringify({sale:S.sales.filter(s=>s.lines.some(l=>l.desc===${JSON.stringify(desc)})).map(s=>({paid:s.paid,tx:s.sqTx||'',total:saleCalc(s).total})),dlg:dlg.open?dlg.querySelector('h2,h3')?.textContent||dlg.innerText.slice(0,80):'',why:dlg.open?(dlg.querySelector('p')?.textContent||''):'',pend:!!localStorage.getItem('sqPend')})`));
async function settle(desc){await until(()=>!onSquare(),15000,'back in Workshop');await ready();await wait(4000);const s=await state(desc);
  return s.sale.length===1&&s.sale[0].tx==='server-1'?'RECORDED':/go through/.test(s.dlg)?'ASKED: '+s.why:'OTHER: '+JSON.stringify(s)}
const T={
  async 'New sale tapped in Square'(){await charge('t-a');await tap('New sale');return settle('t-a')},
  async 'Square returns by itself'(){await charge('t-b AUTO');return settle('t-b AUTO')},
  async 'Payment cancelled in Square'(){await charge('t-c');await tap('Cancel payment');await until(()=>!onSquare(),15000,'back');await wait(2500);const s=await state('t-c');return !s.sale.length&&!s.dlg&&!s.pend?'NOTHING RECORDED':JSON.stringify(s)},
  async 'Home, then Workshop icon, then New sale'(){await charge('t-d');await wait(1500);await home();icon();await wait(2500);shot(CUR+'-icon');const sq=onSquare();if(sq)await tap('New sale');return (sq?'Square still open, ':'Square was closed, ')+await settle('t-d')},
  async 'Home, then recent apps, then New sale'(){await charge('t-e');await wait(1500);await home();sh('input keyevent KEYCODE_APP_SWITCH');await wait(2500);const [w,h]=sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);sh(`input tap ${w>>1} ${Math.round(h*.45)}`);await wait(2500);const sq=onSquare();if(sq)await tap('New sale');return (sq?'Square still open, ':'Square was closed, ')+await settle('t-e')},
  async 'Workshop killed by the phone during payment, then New sale'(){await charge('t-f');await wait(2500);const a=sh('pidof '+PKG);sh('am kill '+PKG);await wait(1500);const b=sh('pidof '+PKG);await tap('New sale');return (a!==b?'killed, ':'NOT killed, ')+await settle('t-f')},
  async 'Receipt shared, no payment open'(){await home();sh('am start -W -n com.squareup/com.squareup.fake.Share');await wait(2500);await ready();const i=await until(()=>js(`(()=>{const d=[...document.querySelectorAll('dialog[open]')].map(x=>x.innerText).join(' ');return AndroidBridge.sharedInfo()||d})()`),20000,'share arrives');const r=top()+' '+String(i).replace(/\s+/g,' ').slice(0,110);await js(`(()=>{try{AndroidBridge.sharedDone()}catch(e){}document.querySelectorAll('dialog[open]').forEach(d=>d.close());return 1})()`);return r},
  async 'Receipt shared while Square is open, then New sale'(){await charge('t-g');await wait(1000);sh('am start -W -n com.squareup/com.squareup.fake.Share');await wait(2500);shot(CUR+'-share');const sq=onSquare();if(sq)await tap('New sale');return (sq?'Square still open, ':'Square was closed, ')+await settle('t-g')},
  async 'Reminder tapped, no payment open'(){await js(`location.hash='home';1`);await home();await notif('Fire the kiln');await wait(2500);return top()+' '+await js('location.hash')},
  async 'Reminder tapped while Square is open, then New sale'(){await charge('t-h');await wait(1000);await notif('Check the pickle');await wait(2500);const sq=onSquare();if(sq)await tap('New sale');return (sq?'Square still open, ':'Square was closed, ')+await settle('t-h')},
  async 'App first opened by a share, then icon, payment, icon again'(){sh('am force-stop '+PKG);await wait(800);sh('am start -W -n com.squareup/com.squareup.fake.Share');await wait(1500);await ready();await wait(4000);await js(`(()=>{try{AndroidBridge.sharedDone()}catch(e){}document.querySelectorAll('dialog[open]').forEach(d=>d.close());return 1})()`);await home();icon();await wait(2000);const one=top();await charge('t-i');await wait(1500);await home();icon();await wait(2500);const sq=onSquare();if(sq)await tap('New sale');return one+', '+(sq?'Square still open, ':'Square was closed, ')+await settle('t-i')},
  async 'Swiped away during payment, opened again, receipt shared'(){await charge('t-j');await home();const id=(sh('dumpsys activity activities').match(/Task\{\S+ #(\d+) [^\n]*au\.workshop\.app/)||[])[1];sh('am stack remove '+id);await wait(2000);icon();await ready();await wait(4000);const s=await state('t-j');await js('dlg.close();1');sh('am start -W -n com.squareup/com.squareup.fake.Share');await wait(2500);const i=await until(()=>js(`(()=>{const d=[...document.querySelectorAll('dialog[open]')].map(x=>x.innerText).join(' ');return AndroidBridge.sharedInfo()||d})()`),20000,'share arrives');return `task ${id}; `+(/go through/.test(s.dlg)?'ASKED: '+s.why:JSON.stringify(s))+'; share: '+String(i).replace(/\s+/g,' ').slice(0,60)},
};
let N=20;async function notif(title){N++;sh(`am broadcast -n ${PKG}/.Reminders -a au.workshop.app.REMIND --ei id ${N} --es title "${title}" --es body "Test"`);await wait(1500);sh('cmd statusbar expand-notifications');await wait(1500);await tap(title)}
let CUR='';
(async()=>{try{adb('root')}catch(e){}adb('wait-for-device');await wait(2000);
  sh('settings put global window_animation_scale 0;settings put global transition_animation_scale 0;settings put global animator_duration_scale 0');
  adb('install','-r',OUT+'/square.apk');const res=[];
  for(const v of (process.argv[2]||'old,new').split(',')){CUR=v;console.log(`\n=== ${v} (Android ${sh('getprop ro.build.version.release')}) ===`);await fresh(`${OUT}/workshop-${v}.apk`);
    for(const n in T){let r;try{r=await T[n]()}catch(e){r='ERROR '+e.message;shot(v+'-error-'+Object.keys(T).indexOf(n))}
      let m='?';try{m=mains()}catch(e){}const line=`${v} | ${n} | ${r} | Workshop screens open: ${m}`;console.log(line);console.log('::notice title='+v+'::'+line);
      try{sh('cmd statusbar collapse');if(onSquare()||/ERROR/.test(r)){sh('am force-stop com.squareup');sh('am force-stop '+PKG);icon();await ready();await wait(3500)}await js('document.querySelectorAll("dialog[open]").forEach(d=>d.close());1')}catch(e){console.log('  (reset: '+e.message+')')}}}
})().catch(e=>{console.error(e);process.exit(1)});
