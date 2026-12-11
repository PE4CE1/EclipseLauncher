const { app,BrowserWindow,session,protocol,ipcMain }=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const load=require('./download-loader.cjs')
const root=path.resolve(__dirname,'..'),output=path.join(root,'.cache/clip-studio'),temporary=process.env.ECLIPSE_SMOKE_TEMP
app.setAppPath(root)
for(const name of ['userData','sessionData','videos','temp']){const directory=path.join(temporary,name);fs.mkdirSync(directory,{recursive:true});app.setPath(name,directory)}
protocol.registerSchemesAsPrivileged([{scheme:'local-media',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true,corsEnabled:true}}])
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),errors=[],toasts=[],ranges=[],toastEvents=[]
let window,exportNumber=0,libraryReads=0

app.whenReady().then(async()=>{
  fs.mkdirSync(output,{recursive:true})
  for(const name of ['export-1.mp4','export-2.mp4','export-3.mp4','export-4.mp4']){
    try{fs.unlinkSync(path.join(output,name))}catch(error){if(error.code!=='ENOENT')throw error}
  }
  fs.writeFileSync(path.join(app.getPath('userData'),'clip_settings.json'),JSON.stringify({enabled:true,replayDurationSeconds:5,hotkey:'F8',qualityPreset:'custom',quality:'720p',fps:60,bitrate:'3M',videoEncoder:'cpu',format:'mp4',captureMic:true,micSensitivity:-60,micVolume:80,audioOutputVolume:100,notifyOnClip:true,playSoundOnClip:false,screenRecordingOnAppStart:false,autoStartOnGame:false}))
  const media=load()('electron/clipMedia.ts')
  const service=load({
    './microphoneCapture':{initMicrophoneCapture(){ipcMain.handle('microphone:list',()=>({supported:false,inputs:[]}))}},
    './clipMedia':{...media,exportEditedClip:async(...args)=>{try{return await media.exportEditedClip(...args)}catch(error){try{console.error('Export diagnostics',JSON.stringify({options:args[3],facts:await media.inspectMedia(args[0],args[2])}))}catch{}throw error}}},
    electron:{...require('electron'),globalShortcut:{register:()=>true,unregister(){}},desktopCapturer:{getSources:async()=>[]},
      dialog:{showSaveDialog:async()=>({canceled:false,filePath:path.join(output,`export-${++exportNumber}.mp4`)})}},
    './ipcSecurity':{ipcMain:{handle:(name,handler)=>ipcMain.handle(name,(...args)=>{if(name==='clips:list')libraryReads++;if(name==='clips:save')toastEvents.push({phase:'encode',requestId:args[1].toastRequestId});return handler(...args)})}},'./overlayManager':{showClipSavedToast:value=>{toasts.push(value);toastEvents.push({...value,phase:'complete'})}},
    'child_process':{...require('node:child_process'),execFile:(file,args,options,callback)=>{
      if(file==='powershell'&&args.some(value=>String(value).includes('Set-Clipboard'))){callback(null,'','');return}
      return require('node:child_process').execFile(file,args,options,callback)
    }},
  })('electron/clipService.ts')
  const {serveLocalMedia}=load()('electron/localMediaProtocol.ts')
  protocol.handle('local-media',async request=>{const response=await serveLocalMedia(request,[path.join(app.getPath('videos'),'Eclipse Clips')]);response.headers.set('Access-Control-Allow-Origin','*');ranges.push({range:request.headers.get('Range'),status:response.status});return response})
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>callback({cancel:/^https?:/.test(details.url)}))
  ipcMain.on('account:get-identity-sync',event=>{event.returnValue=null})
  ipcMain.handle('settings:set',()=>({success:true}))
  ipcMain.handle('sources:get-all-cached',()=>[])
  ipcMain.handle('games:current',()=>null)
  ipcMain.handle('overlay:show-clip-toast',(_event,data)=>{toastEvents.push({...data,phase:'immediate'});return{success:true}})
  window=new BrowserWindow({show:false,frame:false,width:1360,height:940,webPreferences:{preload:path.join(root,'dist-electron/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:true}})
  window.webContents.setAudioMuted(true)
  service.initClipsIPC(window)
  const {initRendererPermissions}=load({'./ipcSecurity':{isTrustedWebContents:contents=>contents===window.webContents}})('electron/rendererPermissions.ts')
  initRendererPermissions(session.defaultSession)
  window.webContents.on('console-message',event=>{if(event.level==='error'&&!/ERR_|Failed to load resource|404/.test(event.message))errors.push(event.message)})
  window.webContents.on('render-process-gone',(_event,details)=>errors.push(details.reason))
  await window.loadFile(path.join(output,'fixture/tests/clip-studio-fixture.html'))
  const evaluate=(code,gesture=false)=>window.webContents.executeJavaScript(code,gesture)
  const until=async(code,timeout=30000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await evaluate(code))return;await wait(50)}throw new Error('Clip studio timeout: '+code)}
  const capture=async name=>{for(let i=0;i<3;i++){window.webContents.invalidate();await window.webContents.capturePage();await wait(60)}fs.writeFileSync(path.join(output,name),(await window.webContents.capturePage()).toPNG())}
  window.webContents.debugger.attach('1.3')
  const pointer=async(type,point,extra={})=>window.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type,...point,...extra})
  const position=async(selector,x=.5,y=.5)=>evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width*${x},y:r.y+r.height*${y}}})()`)
  const click=async(selector,x=.5,y=.5)=>{const point=await position(selector,x,y);await pointer('mouseMoved',point);await pointer('mousePressed',point,{button:'left',clickCount:1});await pointer('mouseReleased',point,{button:'left',clickCount:1});await wait(100)}
  await until('!!window.__clipFixture && window.__clipFixture.state().settings.replayDurationSeconds===5')
  if (process.env.ECLIPSE_CLIP_DELETE_UI === '1') {
    const directory = path.join(app.getPath('videos'), 'Eclipse Clips')
    const ids = ['clip_delete_card', 'clip_delete_editor', 'clip_delete_cleanup', 'clip_protected']
    const clips = ids.map(id => ({
      id, fileName: id + '.mp4', title: id, gameTitle: 'Rocket League', createdAt: Date.now(),
      protectedFromDeletion: id === 'clip_protected', thumbnailUrl: '',
    }))
    for (const clip of clips) fs.writeFileSync(path.join(directory, clip.fileName), Buffer.alloc(800))
    fs.writeFileSync(path.join(app.getPath('userData'), 'clips_metadata.json'), JSON.stringify(Object.fromEntries(clips.map(clip => [clip.id, clip]))))
    const invoke = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click();true')
    const card = id => '[data-clip-card="' + id + '"]'
    const exists = id => fs.existsSync(path.join(directory, id + '.mp4'))
    const waitForCard = (id, visible) => until((visible ? '!!' : '!') + 'document.querySelector(' + JSON.stringify(card(id)) + ')')
    await evaluate('window.confirm=()=>{throw new Error("Unexpected confirmation")};window.__clipFixture.language("en");window.__clipFixture.refresh()')
    await waitForCard(ids[0], true)
    assert.equal(await evaluate('!!document.querySelector("[data-open-clip-trash]")'), false)
    const menu = '#clip-menu-' + ids[0]
    const openMenu = menu + '[data-state="open"]'
    const actions = () => evaluate('Array.from(document.querySelectorAll(' + JSON.stringify(openMenu + ' [role="menuitem"]') + '), button => button.textContent.trim())')
    await invoke('[data-clip-actions="' + ids[0] + '"]')
    const expectedActions = await actions()
    assert.ok(expectedActions.includes('Delete'))
    await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
    const point = await position(card(ids[0]) + ' .clip-library-preview')
    for (const type of ['mousePressed', 'mouseReleased']) await pointer(type, point, { button: 'right', clickCount: 1 })
    await until('!!document.querySelector(' + JSON.stringify(openMenu) + ')')
    assert.deepEqual(await actions(), expectedActions)
    assert.equal(await evaluate('!!document.querySelector("[data-clip-delete]")'), false)
    const placement = await evaluate('(() => {const menu = document.querySelector(' + JSON.stringify(openMenu) + '); return [menu.offsetLeft, menu.offsetTop, menu.offsetWidth, menu.offsetHeight, innerWidth, innerHeight]})()')
    const [left, top, width, height, viewportWidth, viewportHeight] = placement
    assert.ok(left >= 8 && top >= 8 && left + width <= viewportWidth - 8 && top + height <= viewportHeight - 8)
    assert.ok(Math.abs(left - point.x) <= 1 || Math.abs(left + width - point.x) <= 1)
    await invoke(menu + ' .clip-library-delete')
    await waitForCard(ids[0], false)
    assert.equal(exists(ids[0]), false)

    await evaluate('window.__clipFixture.open(' + JSON.stringify(ids[1]) + ')')
    await until('!!document.querySelector("[data-clip-delete]")')
    await invoke('[data-clip-delete]')
    await until('!document.querySelector("[data-clip-delete]")')
    await waitForCard(ids[1], false)
    assert.equal(exists(ids[1]), false)

    await invoke('[data-clip-select-mode]')
    await until('!!document.querySelector("[data-clip-select-largest]")')
    await invoke('[data-clip-select-largest]')
    await invoke('[data-clip-delete-selection]')
    await waitForCard(ids[2], false)
    assert.equal(exists(ids[2]), false)
    assert.equal(exists(ids[3]), true)
    assert.deepEqual(errors, [])
    console.log('PASS Clip card, editor and cleanup delete immediately and preserve protected clips')
    window.destroy();app.exit(0);return
  }
  if(process.env.ECLIPSE_MIC_RECOVERY==='1'){
    const result=await require('./microphone-recovery-smoke.cjs')({window,evaluate,until,wait,click,media,errors})
    console.log(JSON.stringify(result));window.destroy();app.exit(0);return
  }
  if (process.env.ECLIPSE_CLIP_BRANDING === '1') {
    const id = 'clip_brand_fixture'
    const first = { id, fileName: id+'.mp4', title: 'Eclipse branding fixture', gameTitle: 'Gameplay',
      duration: 4, width: 640, height: 360, fps: 30, createdAt: Date.now(), thumbnailUrl: '', outroByDefault: true }
    const source = path.join(app.getPath('videos'), 'Eclipse Clips', first.fileName)
    require('node:child_process').execFileSync(require('ffmpeg-static'), ['-y','-loglevel','error',
      '-f','lavfi','-i','testsrc2=size=640x360:rate=30','-f','lavfi','-i','sine=frequency=600:sample_rate=48000',
      '-t','4','-c:v','libx264','-preset','veryfast','-crf','18','-c:a','aac',source], { windowsHide:true })
    fs.writeFileSync(path.join(app.getPath('userData'), 'clips_metadata.json'), JSON.stringify({ [id]: first }))
    await evaluate(`window.__clipFixture.language("en");window.__clipFixture.open(${JSON.stringify(id)}).then(()=>true)`)
    await until('document.querySelector("[data-clip-stage] video")?.readyState >= 2')
    const layout = () => evaluate(`(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
      const workspace = document.querySelector('.clip-editor-workspace')
      return {
        dialog: box('.clip-editor'), stage: box('[data-clip-stage]'), timeline: box('.clip-editor-timeline'),
        inspector: box('.clip-inspector'), exportButton: box('[data-clip-export]'),
        wide: workspace.scrollWidth > workspace.clientWidth + 1,
        scrollable: workspace.scrollHeight > workspace.clientHeight,
      }
    })()`)
    let largeDialog
    for (const [width, height, zoom, stacked] of [[1920,1030,1,false],[1400,900,1,false],[900,500,1,false],[625,620,1,true],[820,590,1.25,true],[390,590,1,true]]) {
      window.setContentSize(width, height)
      await until(`innerWidth === ${width} && innerHeight === ${height}`)
      await evaluate(`document.documentElement.style.zoom = ${zoom};true`)
      const result = await layout()
      assert.ok(result.dialog.width < width && result.dialog.height < height, JSON.stringify(result))
      assert.ok(Math.abs(result.dialog.left - (width - result.dialog.right)) < 1 && Math.abs(result.dialog.top - (height - result.dialog.bottom)) < 1, JSON.stringify(result))
      if (width === 1920) {
        largeDialog = result.dialog
        assert.ok(result.dialog.width >= 1360 && result.dialog.width <= 1380 && result.dialog.height >= 900 && result.dialog.height <= 920, JSON.stringify(result))
      } else if (width === 1400) {
        assert.ok(result.dialog.width > 1000 && result.dialog.width < largeDialog.width * .83 && result.dialog.height > 730 && result.dialog.height < largeDialog.height * .9, JSON.stringify(result))
      }
      assert.ok(result.dialog.top >= 0 && result.dialog.bottom <= height + 1 && result.exportButton.right < result.dialog.right, JSON.stringify(result))
      assert.ok(result.stage.height >= 80 && result.timeline.top >= result.stage.bottom && !result.wide, JSON.stringify(result))
      if (stacked) {
        assert.ok(result.inspector.top >= result.timeline.bottom - 1 && result.scrollable, JSON.stringify(result))
      } else {
        assert.ok(result.inspector.left >= result.stage.right - 1 && result.timeline.bottom <= result.dialog.bottom + 1, JSON.stringify(result))
      }
      if (width === 1920 || width === 1400) await capture(`clip-layout-${width}.png`)
    }
    window.setContentSize(820, 1040)
    await until('innerWidth === 820 && innerHeight === 1040')
    await evaluate('document.querySelector("[data-clip-open-editor]").click();true')
    const aspect = value => evaluate(`(() => {
      const select = document.querySelector('[data-clip-output]')
      select.value = ${JSON.stringify(value)}
      select.dispatchEvent(new Event('change', { bubbles:true }))
      return true
    })()`)
    for (const [value, ratio] of [['square', 1], ['portrait', 9/16]]) {
      await aspect(value)
      await until(`Math.abs(document.querySelector('[data-clip-stage] > video').getBoundingClientRect().width / document.querySelector('[data-clip-stage] > video').getBoundingClientRect().height - ${ratio}) < .01`)
    }
    await aspect('source')
    await evaluate('document.querySelector("[data-clip-open-editor]").click();true')
    window.setContentSize(1360, 940)
    await evaluate('document.documentElement.style.removeProperty("zoom");true')
    await until('innerWidth === 1360 && innerHeight === 940')
    const selectLogo = async side => {
      const option = `.clip-branding-positions input[value=${side}]`
      await evaluate(`document.querySelector(${JSON.stringify(option)}).click();true`)
    }
    assert.equal(await evaluate('document.querySelector(".clip-branding-positions input:checked").value'), 'off')
    assert.equal(await evaluate('document.querySelector(".clip-branding [role=switch]").getAttribute("aria-checked")'), 'true')
    assert.equal(await evaluate('!!document.querySelector(".clip-timeline-outro")'), true)
    await evaluate('document.querySelector(".clip-branding [role=switch]").click();true')
    await until('!document.querySelector(".clip-timeline-outro") && !!window.__clipFixture.state().active.editDraft')
    await evaluate('window.__clipFixture.close();true')
    await until('!document.querySelector("[data-clip-editor]")')
    await evaluate(`window.__clipFixture.open(${JSON.stringify(first.id)});true`)
    await until('document.querySelector(".clip-branding [role=switch]")?.getAttribute("aria-checked") === "false"')
    await selectLogo('left')
    await until('document.querySelector(".clip-brand-mark[data-side=left]")?.naturalWidth > 0')
    await selectLogo('right')
    await until('!!document.querySelector(".clip-brand-mark[data-side=right]")')
    assert.ok(await evaluate(`(() => {
      const frame = document.querySelector('.clip-brand-frame').getBoundingClientRect()
      const mark = document.querySelector('.clip-brand-mark').getBoundingClientRect()
      return mark.left > frame.left + frame.width / 2 && mark.bottom < frame.bottom && mark.width > frame.height * .07
    })()`))
    await evaluate('document.querySelector(".clip-branding [role=switch]").click();true')
    await until('!!document.querySelector(".clip-timeline-outro")')
    const tailOffset = () => evaluate(`(() => {
      const tail = document.querySelector('.clip-timeline-outro').getBoundingClientRect()
      const handle = document.querySelector('[data-trim-handle=end]').getBoundingClientRect()
      return tail.left - handle.right
    })()`)
    assert.ok(await tailOffset() >= 0 && await tailOffset() < 7)
    await evaluate(`(() => {
      const end = document.querySelector('[data-clip-trim-end]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(end,'2.5')
      end.dispatchEvent(new Event('input',{bubbles:true}))
      return true
    })()`)
    await until('parseFloat(document.querySelector(".clip-timeline-outro").style.left) < 70')
    assert.ok(await tailOffset() >= 0 && await tailOffset() < 7, 'The outro follows the selected end during trimming')
    await click('.clip-timeline-outro')
    await until('document.querySelector(".clip-brand-outro video")?.currentTime > .25')
    assert.equal(await evaluate('document.querySelector(".clip-brand-outro video").duration'), 2)
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-clip-stage] > video")).visibility'), 'hidden')
    await capture('clip-branding.png')
    await until('!document.querySelector(".clip-brand-outro video")')
    await evaluate('document.querySelector("[data-clip-reset-selection]").click();true')
    await until('window.__clipFixture.state().active.editDraft?.state.watermark === "right" && window.__clipFixture.state().active.editDraft?.state.outro === true')
    await evaluate('window.__clipFixture.close();true')
    await until('!document.querySelector("[data-clip-editor]")')
    await evaluate(`window.__clipFixture.open(${JSON.stringify(first.id)});true`)
    await until('document.querySelector(".clip-branding-positions input:checked")?.value === "right" && document.querySelector(".clip-branding [role=switch]")?.getAttribute("aria-checked") === "true" && !!document.querySelector(".clip-timeline-outro")')
    await evaluate('document.querySelector("[data-clip-export]").click();true')
    const exported = path.join(output, 'export-1.mp4')
    for (let attempt = 0; !fs.existsSync(exported) && attempt < 400; attempt++) {
      const error = await evaluate('document.querySelector(".clip-editor-error")?.textContent || ""')
      assert.equal(error, '')
      await wait(75)
    }
    const rendered = await media.inspectMedia(require('ffmpeg-static'), exported)
    assert.ok(Math.abs(rendered.duration - first.duration - 2) < .16, JSON.stringify(rendered))
    assert.ok(rendered.fileSize <= fs.statSync(source).size)
    await evaluate('document.querySelector("[data-clip-copy-discord]").click();true')
    await until('document.querySelector("[data-clip-share-message]")?.textContent.includes("File copied")', 45000)
    assert.deepEqual(errors, [])
    await evaluate('window.__clipFixture.close();window.__clipFixture.stop();true')
    console.log('Verified clip layout at six window sizes, 125% scaling, aspect ratios, local export and Discord copy.')
    window.destroy();app.exit(0);return
  }
  assert.equal(await evaluate('window.__clipFixture.start()',true),true)
  assert.equal(window.webContents.getBackgroundThrottling(),false,'Recording must keep audio timers and recorder callbacks responsive outside focus')
  // Leave headroom for the 1.5× PCM probe while still testing a clip shorter
  // than the requested five-second replay on its first save.
  await wait(4200)
  const firstCapture=await evaluate('window.__clipFixture.state().status')
  assert.equal(firstCapture.width,1280);assert.equal(firstCapture.height,720);assert.equal(firstCapture.fps,30);assert.equal(firstCapture.micAvailable,true)
  if(process.env.ECLIPSE_AUTO_CLIP_NATIVE==='1'){
    const rocket=process.env.ECLIPSE_ROCKET_LEAGUE_NATIVE==='1'
    const result=await require(rocket?'./rocket-league-recording-smoke.cjs':'./auto-clip-recording-smoke.cjs')({window,evaluate,until,capture,service,media,output,errors,toasts})
    fs.writeFileSync(path.join(output,rocket?'rocket-league-verification.json':'autoclip-verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2))
    window.destroy();app.exit(0);return
  }
  if(process.env.ECLIPSE_CLIP_QUEUE==='1'){
    await evaluate('window.__clipQueueResults=Promise.all([1,2,3,4].map(index=>window.__clipFixture.save({customTitle:"Queue "+index})));true',true)
    await until('window.__clipFixture.state().pending.length>=2',3000)
    const results=await evaluate('window.__clipQueueResults')
    assert.deepEqual(results,[true,true,true,false],'Accept three snapshots and explicitly reject overflow')
    const state=await evaluate('window.__clipFixture.state()')
    assert.equal(state.clips.length,3);assert.equal(state.pending.length,0);assert.equal(state.saving,false)
    assert.equal(state.active.title,'Queue 1','Queued completions cannot replace the clip currently being edited')
    for(const clip of state.clips){
      const facts=await media.inspectMedia(require('ffmpeg-static'),clip.filePath)
      assert.ok(facts.duration>=3&&facts.duration<=5.2,JSON.stringify({title:clip.title,duration:facts.duration}))
      assert.ok(clip.desktopAudioFileName&&clip.micFileName,'Each queued clip retains both audio tracks')
    }
    assert.equal(toasts.length,3);assert.deepEqual(errors,[])
    await wait(1500)
    await evaluate('window.__clipFixture.close();window.__spacedFirst=window.__clipFixture.save({customTitle:"Spaced 1"});true',true)
    await wait(700)
    await evaluate('window.__spacedSecond=window.__clipFixture.save({customTitle:"Spaced 2"});true',true)
    await wait(700)
    const spaced=await evaluate('Promise.all([window.__spacedFirst,window.__spacedSecond,window.__clipFixture.save({customTitle:"Spaced 3"})])',true)
    assert.deepEqual(spaced,[true,true,true])
    const later=await evaluate('window.__clipFixture.state().clips.filter(clip=>clip.title.startsWith("Spaced"))')
    for(const clip of later)assert.ok(clip.duration>=4.5&&clip.duration<=5.2,'Joined history must retain the full replay: '+JSON.stringify({title:clip.title,duration:clip.duration}))
    assert.equal(toasts.length,6);assert.deepEqual(errors,[])
    const verification={results,clips:[...state.clips,...later].map(clip=>({title:clip.title,duration:clip.duration,width:clip.width,height:clip.height})),toasts:toasts.length}
    fs.writeFileSync(path.join(output,'queue-verification.json'),JSON.stringify(verification,null,2))
    console.log(JSON.stringify(verification,null,2))
    await evaluate('window.__clipFixture.close();window.__clipFixture.stop();true');window.destroy();app.exit(0);return
  }
  await evaluate('window.__clipFixture.confirmationSound(true);true')
  const readsBeforeSave=libraryReads,saveStarted=performance.now()
  await click('#clips-save-now')
  await until('!!document.querySelector("[data-clip-pending]")',2000)
  assert.equal(await evaluate('window.__clipConfirmationSounds?.length'),1,'Play the confirmation sound immediately, while the clip is still preparing')
  const pendingVisibleMs=Math.round(performance.now()-saveStarted)
  assert.equal(await evaluate('document.querySelector("[data-clip-pending]").getAttribute("aria-busy")'),'true')
  assert.equal(await evaluate('document.querySelectorAll("[data-clip-pending] button").length'),0,'Unfinished clips must not expose playback or sharing')
  await capture('clip-preparing.png')
  await until('!!document.querySelector("[data-clip-editor]") && !document.querySelector(".clip-analysis-status") && document.querySelector("[data-clip-stage] video").readyState>=2',45000)
  const readyMs=Math.round(performance.now()-saveStarted)
  assert.equal(libraryReads,readsBeforeSave,'Saving a clip must not reload the whole library')
  assert.equal(await evaluate('!!document.querySelector("[data-clip-pending]")'),false)
  const first=await evaluate('({...window.__clipFixture.state().active,thumbnailUrl:"[omitted]"})')
  assert.equal(first.width,1280);assert.equal(first.height,720);assert.ok(first.averageFps>10&&first.averageFps<34,JSON.stringify(first));assert.ok(first.duration>2&&first.duration<=5.05,JSON.stringify(first))
  assert.ok(first.desktopAudioFileName&&first.micFileName,'Both pure audio tracks must be saved')
  const directory=path.dirname(first.filePath)
  const realSize=fs.statSync(first.filePath).size+fs.statSync(path.join(directory,first.desktopAudioFileName)).size+fs.statSync(path.join(directory,first.micFileName)).size
  assert.equal(first.fileSize,realSize,'Disk usage must include real audio sidecar bytes')
  assert.equal(toasts.length,1,'One save must generate exactly one clip notification')
  assert.equal(toastEvents[0].phase,'immediate','The toast must be sent before thumbnails and encoding')
  assert.equal(toastEvents[0].status,'saving')
  const lifecycle=toastEvents.filter(event=>!event.previewOnly)
  assert.equal(lifecycle[1].phase,'encode')
  assert.equal(lifecycle[2].phase,'complete')
  assert.equal(lifecycle[2].status,'saved')
  assert.ok(toastEvents.some(event=>event.previewOnly&&event.thumbnailUrl?.startsWith('data:image/jpeg')),'The pending popup must receive a real preview before the clip completes')
  assert.ok(toastEvents.every(event=>event.requestId===toastEvents[0].requestId),'All phases must belong to the same popup')
  assert.equal(await evaluate('window.__clipConfirmationSounds.length'),1,'Completing the save must not replay the confirmation sound')
  await evaluate('window.__clipFixture.confirmationSound(false);true')
  assert.equal(await evaluate('document.querySelectorAll("[data-clip-editor] audio").length'),2)
  assert.equal(await evaluate('document.querySelector("[data-clip-mode]").dataset.clipMode'),'preview')
  assert.equal(await evaluate('document.querySelectorAll("[data-clip-track]").length'),0,'Opening a clip must show only its video strip')
  await until('document.querySelector("[data-clip-video-strip]")?.dataset.frames==="8"',12000)
  await evaluate('(()=>{const input=document.querySelector("[data-clip-title]");input.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"Quick preview title");input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));input.blur();return true})()')
  await until('document.querySelector("[data-clip-draft-status]").dataset.clipDraftStatus==="saved"')
  assert.equal(await evaluate('document.querySelector(".clip-editor-heading strong").textContent'),'Quick preview title')
  await capture('clip-quick-preview.png')
  await evaluate('window.__previewPlayer=document.querySelector("[data-clip-stage] video");true')
  await click('[data-trim-handle=end]')
  await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft'})
  await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowLeft',code:'ArrowLeft'})
  const quickEnd=await evaluate('Number(document.querySelector("[data-clip-trim-end]").value)')
  await click('[data-clip-open-editor]')
  assert.equal(await evaluate('document.querySelector("[data-clip-stage] video")===window.__previewPlayer'),true,'Switching modes must preserve the player and its media tracks')
  assert.equal(await evaluate('Number(document.querySelector("[data-clip-trim-end]").value)'),quickEnd)
  assert.equal(await evaluate('document.querySelectorAll("[data-clip-track]").length'),2)
  await click('[data-clip-undo]')
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
  await until('!document.querySelector("[data-clip-stage] video").seeking')
  // Measure the player independently of the synthetic canvas/microphone clocks.
  // Capture and playback together are still exercised by the checks below.
  await evaluate('window.__clipFixture.stop();true')
  const audioContinuity=await require('./clip-audio-continuity.cjs')(window,output)
  if(process.env.ECLIPSE_CLIP_AUDIO==='1'){
    await evaluate('window.__clipFixture.close();window.__clipFixture.stop();true');await require('./clip-audio-continuity.cjs').cleanup(window);window.destroy();console.log(JSON.stringify(audioContinuity,null,2));app.exit(0);return
  }
  assert.equal(await evaluate('window.__clipFixture.start()',true),true)
  const restartedCapture=Date.now()
  await capture('editor-de.png')
  await click('[data-clip-timeline]',.72,.3)
  await until(`document.querySelector('[data-clip-stage] video').currentTime>${first.duration*.6}`)
  const sought=await evaluate('document.querySelector("[data-clip-stage] video").currentTime')
  await wait(350)
  assert.ok(Math.abs((await evaluate('document.querySelector("[data-clip-stage] video").currentTime'))-sought)<.1,'Paused seeking must not jump to the start')
  await click('[data-clip-play]')
  await until('!document.querySelector("[data-clip-stage] video").paused')
  await wait(200)
  const drift=await evaluate('[...document.querySelectorAll("[data-clip-editor] audio")].map(audio=>Math.abs(audio.currentTime-document.querySelector("[data-clip-stage] video").currentTime))')
  assert.ok(drift.every(value=>value<.15),JSON.stringify(drift))
  await click('[data-clip-play]')
  await click('[data-clip-fullscreen]')
  await until('document.fullscreenElement?.matches("[data-clip-stage]")')
  await evaluate('document.exitFullscreen()',true)
  await until('!document.fullscreenElement')
  await evaluate('(()=>{const input=document.querySelector("[data-track-volume=mic]");const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;setter.call(input,"0");input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));return true})()')
  await until('document.querySelector("[data-clip-editor] audio:last-of-type").volume===0')
  await click('[data-clip-export]')
  await until('!document.querySelector("[data-clip-export]").disabled',45000)
  assert.equal(fs.existsSync(path.join(output,'export-1.mp4')),true,'Editor export must create the chosen output')
  await evaluate('window.__clipFixture.close();true')
  await until('!document.querySelector("[data-clip-editor]")')
  await require('./clip-audio-continuity.cjs').cleanup(window)
  await wait(Math.max(4700,7800-(Date.now()-restartedCapture)))
  // The seven-second rotation has now occurred; this clip must span both sessions.
  assert.equal(await evaluate('window.__clipFixture.save()',true),true)
  await until('!!document.querySelector("[data-clip-open-editor]")')
  await require('./clip-playback-ui.cjs')({window,evaluate,until,capture,wait})
  await click('[data-clip-open-editor]')
  await until('document.querySelector("[data-clip-track=mic] .clip-waveform path:last-child")?.getAttribute("d").length>100')
  const second=await evaluate('({...window.__clipFixture.state().active,thumbnailUrl:"[omitted]"})')
  assert.ok(Math.abs(second.duration-5)<.1,JSON.stringify(second));assert.ok(second.micFileName&&second.desktopAudioFileName)
  const timeline=await position('[data-clip-timeline]',.8,.4),destination=await position('[data-clip-timeline]',.35,.4)
  await pointer('mousePressed',timeline,{button:'left',clickCount:1});await pointer('mouseMoved',destination,{button:'left',buttons:1});await pointer('mouseReleased',destination,{button:'left',clickCount:1})
  await wait(200)
  const dragged=await evaluate('document.querySelector("[data-clip-stage] video").currentTime')
  assert.ok(Math.abs(dragged-second.duration*.35)<.2,`drag seek ${dragged}`)
  const handle=await position('[data-trim-handle=start]'),trimTarget=await position('[data-clip-timeline]',.2,.5)
  await pointer('mousePressed',handle,{button:'left',clickCount:1});await pointer('mouseMoved',trimTarget,{button:'left',buttons:1});await pointer('mouseReleased',trimTarget,{button:'left',clickCount:1})
  await until('Number(document.querySelector("[data-clip-trim-start]").value)>.8')
  const draftEditing=await require('./clip-editor-drafts-smoke.cjs')({window,evaluate,until,click,pointer,position,output,clip:second,directory})
  const advancedEditing=await require('./clip-v2-editor-smoke.cjs')({window,evaluate,until,click,clip:second,output})
  await evaluate('window.__clipFixture.language("en");true')
  await until('document.querySelector(".clip-inspector h3")?.textContent==="Clip details"')
  await capture('editor-en.png')
  await evaluate('window.__clipFixture.close();window.__clipFixture.configure({quality:"360p",fps:24,bitrate:"1.5M",format:"webm",qualityPreset:"custom"});true')
  await until('window.__clipFixture.state().status.width===640 && window.__clipFixture.state().status.fps===24')
  await wait(2300)
  assert.equal(await evaluate('window.__clipFixture.save()',true),true)
  await until('!!document.querySelector("[data-clip-open-editor]")')
  await click('[data-clip-open-editor]')
  await until('!!document.querySelector("[data-clip-editor]") && document.querySelector("[data-clip-track=mic] .clip-waveform path:last-child")?.getAttribute("d").length>100')
  const low=await evaluate('({...window.__clipFixture.state().active,thumbnailUrl:"[omitted]"})')
  assert.equal(low.width,640);assert.equal(low.height,360);assert.equal(low.format,'webm');assert.ok(low.averageFps<=24.2)
  await until('document.querySelector("[data-clip-stage] video").readyState>=2 && document.querySelector("[data-clip-stage] video").videoWidth===640')
  await evaluate('window.__clipFixture.close();window.__clipFixture.stop();true')
  await wait(200)
  assert.equal(await evaluate('window.__clipFixture.state().liveTracks'),0,'All synthetic source tracks must stop')
  assert.equal(window.webContents.getBackgroundThrottling(),true,'Stopping recording must restore background throttling')
  fs.copyFileSync(first.filePath,path.join(directory,'clip_legacy.mp4'))
  const metadataPath=path.join(app.getPath('userData'),'clips_metadata.json'),metadata=JSON.parse(fs.readFileSync(metadataPath,'utf8'))
  const fourId='clip_four_audio_tracks'
  fs.copyFileSync(second.filePath,path.join(directory,fourId+'.mp4'))
  fs.copyFileSync(path.join(directory,second.desktopAudioFileName),path.join(directory,fourId+'.game.m4a'))
  fs.copyFileSync(path.join(directory,second.desktopAudioFileName),path.join(directory,fourId+'.discord.m4a'))
  metadata[fourId]={...metadata[second.id],id:fourId,fileName:fourId+'.mp4',gameAudioFileName:fourId+'.game.m4a',discordFileName:fourId+'.discord.m4a',applicationAudio:true,editDraft:undefined,title:'Four independent audio tracks'}
  fs.writeFileSync(metadataPath,JSON.stringify(metadata))
  await evaluate(`window.__clipFixture.open(${JSON.stringify(fourId)})`)
  await until('!!document.querySelector("[data-clip-open-editor]")')
  await click('[data-clip-open-editor]')
  await until('document.querySelectorAll("[data-clip-track]").length===4 && document.querySelectorAll("[data-clip-editor] audio").length===4')
  const audioVolumes=()=>evaluate('Object.fromEntries([...document.querySelectorAll("[data-track-volume]")].map(input=>[input.dataset.trackVolume,Number(input.value)]))')
  assert.deepEqual(await audioVolumes(),{game:0,desktop:1,mic:1,discord:0})
  await click('[data-clip-track=game] button')
  assert.deepEqual(await audioVolumes(),{game:1,desktop:0,mic:1,discord:0})
  await click('[data-clip-track=discord] button')
  assert.deepEqual(await audioVolumes(),{game:1,desktop:0,mic:1,discord:1})
  await click('[data-clip-track=desktop] button')
  assert.deepEqual(await audioVolumes(),{game:0,desktop:1,mic:1,discord:0})
  await capture('editor-four-audio-tracks.png')
  await evaluate('window.__clipFixture.close();true')
  metadata.clip_legacy={id:'clip_legacy',title:'Legacy mixed clip',gameTitle:'Gameplay',duration:30,resolution:'4k',fps:60,bitrate:'50M',fileName:'clip_legacy.mp4',createdAt:Date.now(),thumbnailUrl:''}
  fs.writeFileSync(metadataPath,JSON.stringify(metadata))
  await evaluate('window.__clipFixture.open("clip_legacy")')
  await until('!!document.querySelector("[data-clip-open-editor]")')
  await click('[data-clip-open-editor]')
  await until('document.querySelector(".clip-inspector > .clip-source-note:last-child")?.textContent.includes("older clip")')
  assert.equal(await evaluate('document.querySelectorAll("[data-clip-editor] audio").length'),0,'Legacy mixed clips must not play an invented microphone track')
  assert.equal(await evaluate('document.querySelector("[data-track-volume=mic]").disabled'),true)
  assert.ok(await evaluate('document.querySelector("[data-clip-stage] video").duration<6'),'Legacy fake duration must be replaced with measured media duration')
  await capture('editor-legacy.png')
  await evaluate('window.__clipFixture.close();true')
  const mkvFile=path.join(directory,'clip_legacy_mkv.mkv')
  require('node:child_process').execFileSync(require('ffmpeg-static'),['-nostdin','-hide_banner','-loglevel','error','-y','-i',first.filePath,'-c','copy',mkvFile],{windowsHide:true})
  const withMkv=JSON.parse(fs.readFileSync(metadataPath,'utf8'))
  withMkv.clip_legacy_mkv={...metadata.clip_legacy,id:'clip_legacy_mkv',fileName:'clip_legacy_mkv.mkv',title:'MKV playback check'}
  fs.writeFileSync(metadataPath,JSON.stringify(withMkv))
  await evaluate('window.__clipFixture.open("clip_legacy_mkv")')
  await until('document.querySelector("[data-clip-stage] video")?.readyState>=2 && document.querySelector("[data-clip-stage] video").videoWidth===1280')
  await click('[data-clip-timeline]',.6,.4)
  await until('document.querySelector("[data-clip-stage] video").currentTime>1')
  await evaluate('window.__clipFixture.close();true')
  assert.ok(ranges.some(range=>range.range&&range.status===206),'Native playback must receive real 206 range responses')
  assert.deepEqual(errors,[])
  const result={saveLatency:{pendingVisibleMs,readyMs,noLibraryReload:true},first,second,low,firstCapture,realSize,audioContinuity,draftEditing,advancedEditing,audioDriftSeconds:drift,pausedSeekStable:true,dragSeek:true,trimHandles:true,fullscreen:true,localized:true,legacyMixedAudioHonest:true,mkvAndWebmPlayback:true,liveSettingRestart:true,allSourceTracksStopped:true,backgroundThrottlingRestored:true,notifications:toasts.length,rangeResponses:ranges.length,rendererErrors:errors}
  fs.writeFileSync(path.join(output,'verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2))
  window.destroy();app.exit(0)
}).catch(async error=>{
  console.error(error)
  if(window&&!window.isDestroyed()){
    const state=await window.webContents.executeJavaScript('({text:document.body.innerText,state:window.__clipFixture?.state(),videos:[...document.querySelectorAll("video")].map(video=>({src:video.src,time:video.currentTime,duration:video.duration,ready:video.readyState,error:video.error?.message}))})').catch(()=>null)
    fs.writeFileSync(path.join(output,'failure.json'),JSON.stringify({state,errors},(key,value)=>key==='thumbnailUrl'?'[omitted]':value,2));fs.writeFileSync(path.join(output,'failure.png'),(await window.webContents.capturePage()).toPNG())
  }
  app.exit(1)
})
setTimeout(()=>{console.error('Clip Studio native test timed out');app.exit(1)},120000).unref()
