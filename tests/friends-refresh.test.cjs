const test=require('node:test'),assert=require('node:assert/strict'),load=require('./download-loader.cjs')
function fixture(t){
 const previous=global.window;t.after(()=>{global.window=previous})
 global.window={electronAPI:{account:{initialIdentity:{canonicalUid:'owner',friendCode:'ECL-OWNER'}}}}
 const ids=Array.from({length:65},(_,i)=>'friend-'+i),calls=[],state={settings:{eclipseFriends:[{id:'76561198000000001',username:'Steam',status:'offline'}]},updateSettings:patch=>Object.assign(state.settings,patch)}
 let failed=false,reads=0,ownListener,readOverride,profileOverride
 const snap=(friends,metadata={})=>({exists:()=>true,data:()=>({schemaVersion:2,friends}),metadata})
 const sdk={getFirestore:()=>({}),doc:(_db,collection,id)=>({collection,id}),collection:(_db,name)=>name,where:(field,op,value)=>({field,op,value}),documentId:()=> '__name__',query:(collection,...filters)=>({collection,filters}),
 getDocFromServer:async()=>{reads++;if(failed)throw Error('Network offline');return readOverride?readOverride():snap(ids)},
 getDocs:async query=>{const values=query.filters.find(f=>f.op==='in').value;calls.push(values);return{docs:profileOverride?await profileOverride(values):values.map(id=>({id,data:()=>({username:id,status:'online',lastSeen:{toMillis:()=>Date.now()}})}))}},
 onSnapshot:(target,_options,listener)=>{if(target.id==='owner')ownListener=listener;return()=>{}}}
 const service=load({'firebase/app':{getApps:()=>[],initializeApp:()=>({})},'firebase/auth':{getAuth:()=>({authStateReady:async()=>{},currentUser:{uid:'owner'}})},'firebase/firestore':sdk,'./friendRequests':{friendFromProfile:(data,id)=>({id,...data}),createFriendRequests:()=>({start(){}})},'../store/gameStore':{useGameStore:{getState:()=>state}},'./notificationService':{}})('src/services/firebaseService.ts')
 return{service,state,calls,reads:()=>reads,fail:()=>failed=true,ownSnapshot:(friends,metadata)=>ownListener(snap(friends,metadata)),
  serverReads:fn=>{readOverride=fn},profiles:fn=>{profileOverride=fn},snap}
}
test('friend refresh coalesces concurrent calls, loads every 30-user batch and preserves local Steam contacts',async t=>{
 const f=fixture(t),first=f.service.refreshFriendsPresence(true),second=f.service.refreshFriendsPresence(true)
 assert.equal(first,second);await first
 assert.equal(f.reads(),1);assert.deepEqual(f.calls.map(batch=>batch.length),[30,30,5]);assert.equal(f.state.settings.eclipseFriends.length,66)
 assert.ok(f.state.settings.eclipseFriends.some(friend=>friend.id==='friend-64'))
 await f.service.refreshFriendsPresence();assert.equal(f.reads(),1,'Immediate automatic refresh should reuse the completed result')
})
test('a failed friend reload reports failure and keeps the last usable list',async t=>{
 const f=fixture(t),before=f.state.settings.eclipseFriends;f.fail();t.mock.method(console,'warn',()=>{})
 await assert.rejects(f.service.refreshFriendsPresence(true),/Network offline/);assert.equal(f.state.settings.eclipseFriends,before)
})
test('only confirmed membership can remove friends, and an incomplete profile response preserves known contacts', async t => {
 const f = fixture(t)
 await f.service.refreshFriendsPresence(true)
 const before = f.state.settings.eclipseFriends
 f.ownSnapshot([], { fromCache: true })
 f.ownSnapshot([], { hasPendingWrites: true })
 assert.equal(f.state.settings.eclipseFriends, before)
 f.profiles(async () => [])
 await f.service.refreshFriendsPresence(true)
 assert.equal(f.state.settings.eclipseFriends, before)
 f.ownSnapshot([], { fromCache: false, hasPendingWrites: false })
 assert.deepEqual(f.state.settings.eclipseFriends.map(friend => friend.id), ['76561198000000001'])
})
test('a delayed refresh cannot replace newer friendship membership', async t => {
 const f = fixture(t)
 await f.service.refreshFriendsPresence(true)
 let complete, read
 const reading = new Promise(resolve => { read = resolve })
 f.serverReads(() => new Promise(resolve => { complete = resolve; read() }))
 const refreshed = f.service.refreshFriendsPresence(true)
 await reading
 f.ownSnapshot(['friend-0'])
 complete(f.snap([]))
 await refreshed
 assert.deepEqual(f.state.settings.eclipseFriends.map(friend => friend.id), ['76561198000000001','friend-0'])
})
test('a late profile response cannot resurrect a removed friend', async t => {
 const f = fixture(t)
 await f.service.refreshFriendsPresence(true)
 f.serverReads(() => f.snap(['friend-0']))
 let complete, read
 const reading = new Promise(resolve => { read = resolve })
 f.profiles(() => new Promise(resolve => { complete = resolve; read() }))
 const refreshed = f.service.refreshFriendsPresence(true)
 await reading
 f.ownSnapshot([])
 complete([{ id:'friend-0', data:()=>({ username:'Former friend' }) }])
 await refreshed
 assert.deepEqual(f.state.settings.eclipseFriends.map(friend => friend.id), ['76561198000000001'])
})
